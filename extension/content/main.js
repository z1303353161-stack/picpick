/**
 * 内容脚本入口：判断是否为商品详情页 → 显示悬浮按钮 → 点击后提取图片并交给后台打开结果页。
 * 单页应用切换地址时自动显示 / 隐藏按钮；插件更新导致旧脚本失效时给出提示。
 */
(function (root) {
  'use strict';

  const PicPick = root.PicPick;
  // 防止被 manifest 与 scripting.executeScript 重复注入
  if (!PicPick || root.__picpickContentLoaded) return;
  root.__picpickContentLoaded = true;

  const { MSG } = PicPick.constants;
  const { detectProductPage } = PicPick.platform;

  let settings = PicPick.settings.normalize({});
  let busy = false;
  let stopRequested = false;
  let lastUrl = '';
  let watchTimer = null;

  /** 插件被重新加载或卸载后，旧内容脚本的 chrome.runtime 会失效 */
  function isContextValid() {
    try {
      return Boolean(chrome.runtime && chrome.runtime.id);
    } catch (e) {
      return false;
    }
  }

  function isContextError(error) {
    return /context invalidated|Extension context|Receiving end does not exist/i.test(String(error && error.message));
  }

  const widget = PicPick.widget.create({
    onExtract: () => run(),
    onAutoScrollChange: (value) => saveSetting({ autoScroll: value }),
    onMinimizeChange: (value) => saveSetting({ widgetMinimized: value }),
  });

  function saveSetting(patch) {
    settings = { ...settings, ...patch };
    if (!isContextValid()) return;
    PicPick.settings.save(patch).catch(() => {});
  }

  /** 根据当前地址决定按钮是否显示 */
  function evaluatePage() {
    if (!isContextValid()) {
      // 旧实例：停止轮询并移除自己的按钮，由新注入的脚本接管
      clearInterval(watchTimer);
      widget.unmount();
      return;
    }
    if (location.href === lastUrl && widget.isMounted() === Boolean(detectProductPage(lastUrl))) return;
    lastUrl = location.href;
    if (detectProductPage(lastUrl)) widget.mount();
    else widget.unmount();
  }

  /** 执行一次提取；loading 状态下再次点击会请求停止自动滚动 */
  async function run() {
    if (busy) {
      stopRequested = true;
      return;
    }
    const platform = detectProductPage(location.href);
    if (!platform) return;
    if (!isContextValid()) {
      widget.setState('error', '插件已更新，请刷新页面');
      return;
    }

    busy = true;
    stopRequested = false;
    try {
      widget.setState('loading', '正在提取…');
      const options = { platformId: platform.id, baseUrl: document.baseURI };
      let result = PicPick.extractor.extractImages(document, options);

      if (settings.autoScroll) {
        await PicPick.autoScroll.run({
          onProgress: (ratio) => {
            if (!stopRequested) widget.setState('loading', `滚动加载 ${Math.round(ratio * 100)}%`);
          },
          shouldStop: () => stopRequested,
        });
        widget.setState('loading', '正在提取…');
        result = PicPick.extractor.mergeResults(result, PicPick.extractor.extractImages(document, options));
      }

      const payload = {
        title: PicPick.extractor.getProductTitle(document, platform.id),
        pageUrl: location.href,
        platform: platform.id,
        platformName: platform.name,
        images: result.images,
        stats: result.stats,
        autoScrolled: settings.autoScroll,
      };
      const response = await chrome.runtime.sendMessage({ type: MSG.OPEN_GALLERY, payload });
      if (!response || !response.ok) throw new Error((response && response.error) || '结果页打开失败');

      const count = result.images.length;
      widget.setState('success', count ? `已找到 ${count} 张` : '未找到图片', { resetAfter: 2600 });
    } catch (error) {
      if (isContextError(error) || !isContextValid()) {
        widget.setState('error', '插件已更新，请刷新页面');
      } else {
        widget.setState('error', '提取失败，点击重试', { resetAfter: 4000 });
      }
    } finally {
      busy = false;
    }
  }

  /* ---------------- 与后台通信 ---------------- */

  chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
    if (!message || message.target) return false;
    if (message.type === MSG.PING) {
      sendResponse({ ok: true, isProductPage: Boolean(detectProductPage(location.href)) });
      return false;
    }
    if (message.type === MSG.TRIGGER) {
      const isProduct = Boolean(detectProductPage(location.href));
      if (isProduct) {
        widget.mount();
        run();
      }
      sendResponse({ ok: true, isProductPage: isProduct });
      return false;
    }
    return false;
  });

  /* ---------------- 初始化 ---------------- */

  function applySettings(next) {
    settings = next;
    widget.setMinimized(next.widgetMinimized);
    widget.setAutoScroll(next.autoScroll);
  }

  applySettings(settings);
  PicPick.settings
    .load()
    .then(applySettings)
    .catch(() => {});
  PicPick.settings.onChange(applySettings);

  evaluatePage();
  // 单页应用（如拼多多商家后台）切换路由不会刷新页面，定时对比地址
  watchTimer = setInterval(evaluatePage, 1000);
  root.addEventListener('popstate', evaluatePage);
  root.addEventListener('hashchange', evaluatePage);
})(typeof globalThis !== 'undefined' ? globalThis : self);
