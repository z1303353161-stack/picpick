/**
 * 结果页入口：读取提取结果 → 渲染网格 → 处理筛选、排序、选择、预览、复制。
 * 状态逻辑在 gallery-model.js（可单测），这里只负责 DOM 与事件。
 */
(function () {
  'use strict';

  const PicPick = globalThis.PicPick;
  const { STORAGE, DEFAULT_SETTINGS } = PicPick.constants;
  const M = PicPick.galleryModel;
  const $ = (id) => document.getElementById(id);

  const ICON_CHECK =
    '<svg class="card-check-mark" viewBox="0 0 24 24" aria-hidden="true"><polyline points="6.5,12.5 10.2,16 17.5,8.5" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/></svg>';
  const ICON_COPY =
    '<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><rect x="8" y="8" width="12" height="12" rx="2.5" fill="none" stroke="currentColor" stroke-width="1.8"/><path d="M16 5.5A1.5 1.5 0 0 0 14.5 4h-9A1.5 1.5 0 0 0 4 5.5v9A1.5 1.5 0 0 0 5.5 16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg>';

  const state = {
    record: null,
    items: [],
    visible: [],
    filters: { formats: new Set(M.FORMATS), minSize: DEFAULT_SETTINGS.minSize },
    sort: DEFAULT_SETTINGS.sort,
    settings: { ...DEFAULT_SETTINGS },
  };
  const cards = new Map(); // item.id → { li, input, size }
  let lastOrderKey = '';
  let updateScheduled = false;
  let toastTimer = null;

  const lightbox = PicPick.lightbox.create({
    describe: describeItem,
    onToggleSelect: (item) => setSelected(item, !item.selected),
    onCopy: (item) => copyText(item.url, '已复制图片链接'),
  });

  const downloader = PicPick.downloadPanel.create({
    onBusyChange: (busy) => {
      $('btn-download').dataset.busy = String(busy);
      updateCounts();
    },
    toast: (message) => showToast(message),
    // 重试只针对失败项，沿用原来的文件名（序号不变），ZIP 模式下另存为“…_补充.zip”
    buildRetryJob: (job, failures) => ({
      items: failures.map(({ index, url, fileName }) => ({ index, url, fileName })),
      options: {
        ...job.options,
        zip: job.options.zip && failures.length > 1,
        zipName: PicPick.filename.buildZipName(state.record && state.record.title, '补充'),
      },
    }),
  });

  /* ---------------- 工具函数 ---------------- */

  function describeItem(item) {
    const parts = [];
    parts.push(item.status === 'loaded' ? `${item.width} × ${item.height} 像素` : item.status === 'error' ? '加载失败' : '尺寸读取中');
    parts.push(M.FORMAT_LABELS[item.format]);
    if (item.restored) parts.push('已从缩略图还原为原图');
    return parts;
  }

  function sizeText(item) {
    if (item.status === 'loaded') return `${item.width} × ${item.height}`;
    return item.status === 'error' ? '无法预览' : '读取尺寸…';
  }

  function showToast(message) {
    const toast = $('toast');
    toast.textContent = message;
    toast.classList.add('is-visible');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => toast.classList.remove('is-visible'), 2200);
  }

  async function copyText(text, successMessage) {
    try {
      await navigator.clipboard.writeText(text);
    } catch (error) {
      // 剪贴板 API 不可用（例如页面失去焦点）时退回传统方式
      const area = document.createElement('textarea');
      area.value = text;
      area.setAttribute('readonly', '');
      area.style.position = 'fixed';
      area.style.opacity = '0';
      document.body.appendChild(area);
      area.select();
      const ok = document.execCommand('copy');
      area.remove();
      if (!ok) {
        showToast('复制失败，请检查浏览器的剪贴板权限');
        return;
      }
    }
    showToast(successMessage);
  }

  function prettyUrl(url) {
    try {
      const u = new URL(url);
      return `${u.hostname}${u.pathname}`;
    } catch (error) {
      return url;
    }
  }

  function saveSettings(patch) {
    state.settings = { ...state.settings, ...patch };
    PicPick.settings.save(patch).catch(() => {});
  }

  /** 回到商品页：优先切换到已打开的标签页，没有则新开 */
  async function goBackToProduct() {
    const pageUrl = state.record && state.record.pageUrl;
    if (!pageUrl) return;
    try {
      const [tab] = await chrome.tabs.query({ url: pageUrl.split('#')[0] });
      if (tab) {
        await chrome.tabs.update(tab.id, { active: true });
        await chrome.windows.update(tab.windowId, { focused: true });
        return;
      }
    } catch (error) {
      // 地址无法用于查询时直接新开标签页
    }
    chrome.tabs.create({ url: pageUrl });
  }

  async function closeThisTab() {
    const tab = await chrome.tabs.getCurrent();
    if (tab) chrome.tabs.remove(tab.id);
  }

  /* ---------------- 数据读取 ---------------- */

  async function loadRecord() {
    const id = new URLSearchParams(location.search).get('id');
    if (!id) return null;
    const key = STORAGE.RESULT_PREFIX + id;
    try {
      const data = await chrome.storage.session.get(key);
      return data[key] || null;
    } catch (error) {
      return null;
    }
  }

  /* ---------------- 渲染 ---------------- */

  function renderHeader(record) {
    const title = record.title || '未命名商品';
    document.title = `${title} - 拾图`;
    $('product-title').textContent = title;
    $('platform-chip').textContent = record.platformName || '商品页';
    const link = $('product-link');
    link.href = record.pageUrl;
    link.textContent = prettyUrl(record.pageUrl);
    link.title = record.pageUrl;

    const stats = record.stats || {};
    const parts = [`共提取 ${record.images.length} 张图片`];
    if (stats.junk) parts.push(`已自动过滤 ${stats.junk} 张图标和占位图`);
    if (stats.restored) parts.push(`${stats.restored} 张缩略图已还原为原图`);
    let text = parts.join('，');
    text += record.autoScrolled ? '。本次已自动滚动加载整页。' : '。';
    $('product-stats').textContent = text;
  }

  function renderFormatChips() {
    const list = $('format-list');
    const counts = M.countFormats(state.items);
    list.replaceChildren();
    for (const format of M.FORMATS) {
      if (!counts[format]) continue;
      const chip = document.createElement('button');
      chip.type = 'button';
      chip.className = 'format-chip';
      chip.dataset.format = format;
      chip.setAttribute('aria-pressed', String(state.filters.formats.has(format)));
      chip.innerHTML = `<span></span><span class="count"></span>`;
      chip.firstChild.textContent = M.FORMAT_LABELS[format];
      chip.lastChild.textContent = counts[format];
      chip.addEventListener('click', () => {
        if (state.filters.formats.has(format)) state.filters.formats.delete(format);
        else state.filters.formats.add(format);
        chip.setAttribute('aria-pressed', String(state.filters.formats.has(format)));
        update();
      });
      list.appendChild(chip);
    }
    if (!list.children.length) {
      const none = document.createElement('p');
      none.className = 'filter-hint';
      none.textContent = '暂无图片';
      list.appendChild(none);
    }
  }

  function createCard(item) {
    const li = document.createElement('li');
    li.className = 'card';
    li.dataset.id = String(item.id);
    li.dataset.status = item.status;

    const check = document.createElement('label');
    check.className = 'card-check';
    check.title = '选择这张图片';
    const input = document.createElement('input');
    input.type = 'checkbox';
    input.checked = item.selected;
    input.setAttribute('aria-label', `选择第 ${item.order + 1} 张图片`);
    input.addEventListener('change', () => setSelected(item, input.checked));
    check.append(input);
    check.insertAdjacentHTML('beforeend', ICON_CHECK);

    const format = document.createElement('span');
    format.className = 'card-format';
    format.textContent = M.FORMAT_LABELS[item.format];

    const media = document.createElement('button');
    media.type = 'button';
    media.className = 'card-media';
    media.setAttribute('aria-label', `预览第 ${item.order + 1} 张图片`);
    const img = document.createElement('img');
    img.alt = '';
    img.decoding = 'async';
    img.referrerPolicy = 'no-referrer'; // 不带来源页，避免部分 CDN 的防盗链拦截
    img.addEventListener('load', () => {
      M.markLoaded(item, img.naturalWidth, img.naturalHeight);
      refreshCard(item);
      scheduleUpdate();
    });
    img.addEventListener('error', () => {
      M.markFailed(item);
      refreshCard(item);
      scheduleUpdate();
    });
    img.src = item.url;
    media.append(img);
    media.addEventListener('click', () => {
      const position = state.visible.indexOf(item);
      lightbox.open(state.visible, Math.max(0, position));
    });

    const foot = document.createElement('div');
    foot.className = 'card-foot';
    const size = document.createElement('span');
    size.className = 'card-size';
    size.textContent = sizeText(item);
    const copy = document.createElement('button');
    copy.type = 'button';
    copy.className = 'card-copy';
    copy.title = '复制图片链接';
    copy.setAttribute('aria-label', `复制第 ${item.order + 1} 张图片的链接`);
    copy.innerHTML = ICON_COPY;
    copy.addEventListener('click', () => copyText(item.url, '已复制图片链接'));
    foot.append(size, copy);

    li.append(check, format, media, foot);
    cards.set(item.id, { li, input, size });
    refreshCard(item);
    return li;
  }

  function refreshCard(item) {
    const card = cards.get(item.id);
    if (!card) return;
    card.li.dataset.status = item.status;
    card.li.classList.toggle('is-selected', item.selected);
    card.input.checked = item.selected;
    card.size.textContent = sizeText(item);
  }

  function renderCards() {
    const grid = $('grid');
    const fragment = document.createDocumentFragment();
    for (const item of state.items) fragment.appendChild(createCard(item));
    grid.replaceChildren(fragment);
  }

  /* ---------------- 状态更新 ---------------- */

  function setSelected(item, selected) {
    item.selected = selected;
    refreshCard(item);
    updateCounts();
  }

  // 大量图片几乎同时加载完成时，合并到下一帧统一刷新
  function scheduleUpdate() {
    if (updateScheduled) return;
    updateScheduled = true;
    requestAnimationFrame(() => {
      updateScheduled = false;
      update();
    });
  }

  function update() {
    state.visible = M.visibleItems(state.items, state.filters, state.sort);
    const visibleIds = new Set(state.visible.map((item) => item.id));
    for (const item of state.items) cards.get(item.id).li.hidden = !visibleIds.has(item.id);

    // 只有顺序变化时才移动节点（移动不会让图片重新加载）
    const orderKey = state.visible.map((item) => item.id).join(',');
    if (orderKey !== lastOrderKey) {
      const grid = $('grid');
      const fragment = document.createDocumentFragment();
      for (const item of state.visible) fragment.appendChild(cards.get(item.id).li);
      grid.appendChild(fragment);
      lastOrderKey = orderKey;
    }
    updateCounts();
    updateEmptyState();
    if (lightbox.isOpen()) lightbox.refresh();
  }

  function updateCounts() {
    const summary = M.summarize(state.items, state.filters, state.visible);
    $('selection-count').innerHTML = `已选 <strong>${summary.selected}</strong> / ${summary.visible} 张`;
    const btnDownload = $('btn-download');
    btnDownload.textContent = summary.selected ? `下载选中 ${summary.selected} 张` : '下载选中';
    btnDownload.disabled = summary.selected === 0 || btnDownload.dataset.busy === 'true';
    $('btn-copy-all').disabled = summary.visible === 0;
    for (const id of ['btn-select-all', 'btn-invert']) $(id).disabled = summary.visible === 0;
    $('btn-clear').disabled = summary.selected === 0;

    const hint = $('min-size-hint');
    hint.textContent = summary.hiddenBySize
      ? `宽和高都不小于该值的图片才会显示，已隐藏 ${summary.hiddenBySize} 张小图`
      : '宽和高都不小于该值的图片才会显示';
  }

  function setEmpty(title, text, actions) {
    $('empty-title').textContent = title;
    $('empty-text').textContent = text;
    const box = $('empty-actions');
    box.replaceChildren(
      ...actions.map(({ label, onClick, primary }) => {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = `btn ${primary ? 'btn-primary' : 'btn-ghost'}`;
        btn.textContent = label;
        btn.addEventListener('click', onClick);
        return btn;
      })
    );
    $('empty').hidden = false;
  }

  function updateEmptyState() {
    if (!state.items.length) {
      setEmpty(
        '这个页面没有找到商品图片',
        '可能页面还没加载完，或者图片要滚动到对应位置才会出现。回到商品页，在「获取图片」按钮的「⋯」菜单里打开「自动滚动加载」，再提取一次。',
        [{ label: '回到商品页', onClick: goBackToProduct, primary: true }]
      );
      return;
    }
    if (!state.visible.length) {
      const summary = M.summarize(state.items, state.filters, state.visible);
      const reasons = [];
      if (summary.hiddenBySize) reasons.push(`${summary.hiddenBySize} 张小于最小尺寸`);
      if (summary.hiddenByFormat) reasons.push(`${summary.hiddenByFormat} 张不在所选格式中`);
      setEmpty(
        '当前筛选条件下没有图片',
        `共 ${summary.total} 张图片被隐藏${reasons.length ? `：${reasons.join('，')}` : ''}。调低最小尺寸或勾选更多格式即可看到它们。`,
        [{ label: '显示全部图片', onClick: resetFilters, primary: true }]
      );
      return;
    }
    $('empty').hidden = true;
  }

  function renderExpired() {
    $('product-title').textContent = '提取结果已失效';
    $('product-stats').textContent = '';
    $('product-link').hidden = true;
    $('filters').hidden = true;
    document.querySelector('.toolbar').hidden = true;
    setEmpty(
      '提取结果已失效',
      '提取结果只保存在本次浏览器会话中，重启浏览器或重新加载插件后会被清除。回到商品页，点击右下角的「获取图片」重新提取即可。',
      [{ label: '关闭此页', onClick: closeThisTab, primary: false }]
    );
  }

  function resetFilters() {
    state.filters.formats = new Set(M.FORMATS);
    state.filters.minSize = 0;
    $('min-size').value = '0';
    $('min-size-value').textContent = '0 px';
    saveSettings({ minSize: 0 });
    renderFormatChips();
    update();
  }

  /* ---------------- 下载 ---------------- */

  /** 按当前显示顺序给已选图片编号：商品图_001.png、商品图_002.png … */
  function startDownload() {
    const selected = M.selectedVisible(state.visible);
    if (!selected.length || downloader.isRunning() || !state.record) return;
    const total = selected.length;
    const { filename } = PicPick;
    downloader.start({
      items: selected.map((item, i) => ({
        index: item.id,
        url: item.url,
        fileName: filename.buildFileName(i + 1, total),
      })),
      options: {
        folder: state.settings.useFolder ? filename.buildFolderName(state.record.title) : '',
        zip: state.settings.zip && total > 1,
        zipName: filename.buildZipName(state.record.title),
      },
    });
  }

  /* ---------------- 控件 ---------------- */

  function applySettingsToControls(settings) {
    state.filters.minSize = settings.minSize;
    state.sort = settings.sort;
    const range = $('min-size');
    range.value = String(Math.min(Number(range.max), settings.minSize));
    $('min-size-value').textContent = `${settings.minSize} px`;
    for (const radio of document.querySelectorAll('input[name="sort"]')) radio.checked = radio.value === settings.sort;
    $('opt-folder').checked = settings.useFolder;
    $('opt-zip').checked = settings.zip;
  }

  function bindControls() {
    $('btn-select-all').addEventListener('click', () => {
      M.selectAll(state.visible);
      state.visible.forEach(refreshCard);
      updateCounts();
    });
    $('btn-invert').addEventListener('click', () => {
      M.invertSelection(state.visible);
      state.visible.forEach(refreshCard);
      updateCounts();
    });
    $('btn-clear').addEventListener('click', () => {
      M.clearSelection(state.items);
      state.items.forEach(refreshCard);
      updateCounts();
    });
    $('btn-copy-all').addEventListener('click', () => {
      const urls = state.visible.map((item) => item.url);
      if (urls.length) copyText(urls.join('\n'), `已复制 ${urls.length} 条图片链接`);
    });
    $('btn-download').addEventListener('click', startDownload);

    const range = $('min-size');
    range.addEventListener('input', () => {
      state.filters.minSize = Number(range.value);
      $('min-size-value').textContent = `${range.value} px`;
      update();
    });
    range.addEventListener('change', () => saveSettings({ minSize: Number(range.value) }));

    for (const radio of document.querySelectorAll('input[name="sort"]')) {
      radio.addEventListener('change', () => {
        if (!radio.checked) return;
        state.sort = radio.value;
        saveSettings({ sort: radio.value });
        update();
      });
    }
    $('opt-folder').addEventListener('change', (event) => saveSettings({ useFolder: event.target.checked }));
    $('filters-toggle').addEventListener('click', () => {
      const open = $('filters').classList.toggle('is-open');
      $('filters-toggle').setAttribute('aria-expanded', String(open));
    });
    $('opt-zip').addEventListener('change', (event) => saveSettings({ zip: event.target.checked }));
  }

  /* ---------------- 启动 ---------------- */

  async function init() {
    bindControls();
    const [record, settings] = await Promise.all([loadRecord(), PicPick.settings.load()]);
    state.settings = settings;
    applySettingsToControls(settings);
    if (!record) {
      renderExpired();
      return;
    }
    state.record = record;
    state.items = M.createItems(record.images);
    renderHeader(record);
    renderFormatChips();
    renderCards();
    update();
  }

  init();
})();
