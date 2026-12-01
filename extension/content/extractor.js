/**
 * 图片提取器：扫描 DOM 收集候选图片 → 过滤图标 / 占位图 → 还原原图 → 去重。
 * 所有函数都接收 document 参数而不是直接使用全局 document，便于在 jsdom 中用夹具页面单测。
 */
(function (root) {
  'use strict';

  const PicPick = (root.PicPick = root.PicPick || {});
  const U = PicPick.urlUtils;
  const { ICON_MAX_SIZE } = PicPick.constants;

  // <img> 上常见的懒加载属性（各平台、各懒加载库的写法）
  const LAZY_ATTRS = [
    'data-src',
    'data-lazy-src',
    'data-lazyload',
    'data-lazyload-src',
    'data-original',
    'data-original-src',
    'data-ks-lazyload',
    'data-ks-lazyload-custom',
    'data-lazy',
    'data-lazy-img',
    'data-url',
    'data-img',
    'data-origin',
    'data-actualsrc',
    'data-echo',
    'data-image',
    'data-big',
    'data-zoom-image',
    'data-large',
    'original',
    'lazy-src',
  ];
  const LAZY_SRCSET_ATTRS = ['data-srcset', 'data-lazy-srcset'];
  // 用于背景图懒加载的属性（作用在任意元素上）
  const LAZY_BG_ATTRS = ['data-bg', 'data-background', 'data-background-image', 'data-bg-src'];

  const WIDGET_HOST_ID = 'picpick-root';

  /** 从 CSS background-image 值中取出所有 url(...) */
  function parseCssUrls(value) {
    const out = [];
    const re = /url\(\s*(['"]?)(.*?)\1\s*\)/gi;
    let m;
    while ((m = re.exec(String(value || '')))) {
      if (m[2]) out.push(m[2]);
    }
    return out;
  }

  const IMAGE_HREF_RE = /\.(?:jpe?g|png|webp|gif|avif|bmp)(?:$|[?#_!])/i;
  const LAZY_BG_SELECTOR = LAZY_BG_ATTRS.map((a) => `[${a}]`).join(',');

  /**
   * 第一步：按 DOM 顺序遍历一次所有元素，收集候选图片。
   * 返回 [{ url, source, width, height, sizeKnown, attrTiny }]，url 已补全为绝对地址，尚未过滤与还原。
   * 按 DOM 顺序收集，结果页的默认排序就和商品页上看到的顺序一致（轮播主图在前，详情图在后）。
   */
  function collectCandidates(doc, options = {}) {
    const platformId = options.platformId || '';
    const out = [];
    const visitedDocs = new Set();

    function scan(d, depth) {
      if (!d || !d.documentElement || visitedDocs.has(d)) return;
      visitedDocs.add(d);
      const base = d.baseURI || options.baseUrl || '';
      const view = d.defaultView;
      const abs = (value) => U.toAbsoluteUrl(value, base, platformId);
      const add = (value, source, extra) => {
        const url = abs(value);
        if (url) out.push({ url, source, width: 0, height: 0, sizeKnown: false, attrTiny: false, ...extra });
      };

      // <img>：src、srcset（取最大）、各类懒加载属性
      function handleImg(img) {
        const attrW = parseInt(img.getAttribute('width'), 10);
        const attrH = parseInt(img.getAttribute('height'), 10);
        // width/height 属性写成 0 或 1 的通常是统计像素或占位图
        const attrTiny = (attrW === 0 || attrW === 1) && (attrH === 0 || attrH === 1);
        // 只有已加载、且候选地址正是当前显示的地址时，naturalWidth 才代表这张图的真实尺寸
        const current = img.complete && img.naturalWidth > 0 ? abs(img.currentSrc || img.src) : null;
        const sizeFor = (url) =>
          url && url === current ? { width: img.naturalWidth, height: img.naturalHeight, sizeKnown: true } : {};

        const srcValue = img.getAttribute('src');
        const srcsetValue = img.getAttribute('srcset');
        const srcAbs = abs(srcValue);
        // src 本身就是 srcset 中的某个小尺寸版本时，只保留 srcset 里最大的那张
        const srcInSrcset = Boolean(srcAbs) && U.parseSrcset(srcsetValue).some((c) => abs(c.url) === srcAbs);
        if (srcAbs && !srcInSrcset) add(srcValue, 'img-src', { attrTiny, ...sizeFor(srcAbs) });
        const largest = U.pickLargestFromSrcset(srcsetValue);
        if (largest) add(largest, 'srcset', { attrTiny, ...sizeFor(abs(largest)) });
        for (const attr of LAZY_ATTRS) {
          const v = img.getAttribute(attr);
          if (v) add(v, `lazy:${attr}`, { attrTiny });
        }
        for (const attr of LAZY_SRCSET_ATTRS) {
          const v = U.pickLargestFromSrcset(img.getAttribute(attr));
          if (v) add(v, `lazy:${attr}`, { attrTiny });
        }
      }

      // CSS background-image：行内样式优先，其次计算样式（覆盖样式表里写的背景图）
      function handleBackground(el) {
        const inline = el.getAttribute('style');
        let value = inline && /background/i.test(inline) ? el.style.backgroundImage : '';
        if (!value && view && view.getComputedStyle) {
          try {
            value = view.getComputedStyle(el).backgroundImage;
          } catch (e) {
            value = '';
          }
        }
        if (value && value !== 'none') parseCssUrls(value).forEach((u) => add(u, 'background'));
      }

      for (const el of d.documentElement.querySelectorAll('*')) {
        if (el.id === WIDGET_HOST_ID) continue;
        const tag = el.tagName;
        if (tag === 'IMG') {
          handleImg(el);
        } else if (tag === 'SOURCE' && el.parentElement && el.parentElement.tagName === 'PICTURE') {
          add(U.pickLargestFromSrcset(el.getAttribute('srcset')), 'picture-source');
          add(U.pickLargestFromSrcset(el.getAttribute('data-srcset')), 'picture-source');
        } else if (tag === 'VIDEO' && el.hasAttribute('poster')) {
          add(el.getAttribute('poster'), 'video-poster');
        } else if (tag === 'META') {
          const prop = el.getAttribute('property') || el.getAttribute('name');
          if (prop === 'og:image') add(el.getAttribute('content'), 'og:image');
        } else if (tag === 'LINK' && el.getAttribute('rel') === 'image_src') {
          add(el.getAttribute('href'), 'link-image');
        } else if (tag === 'A' && IMAGE_HREF_RE.test(el.getAttribute('href') || '')) {
          // 老式商品页常把原图放在 <a href> 上
          add(el.getAttribute('href'), 'link');
        } else if (tag === 'IFRAME' && depth < 2) {
          // 同源 iframe 可以直接读取；跨域 iframe 访问会抛异常，跳过
          let childDoc = null;
          try {
            childDoc = el.contentDocument;
          } catch (e) {
            childDoc = null;
          }
          if (childDoc) scan(childDoc, depth + 1);
        }

        if (el.matches(LAZY_BG_SELECTOR)) {
          for (const attr of LAZY_BG_ATTRS) {
            const v = el.getAttribute(attr);
            if (!v) continue;
            const urls = parseCssUrls(v);
            (urls.length ? urls : [v]).forEach((u) => add(u, `lazy:${attr}`));
          }
        }
        // <head> 中的元素不会渲染背景，跳过计算样式
        if (d.body && d.body.contains(el)) handleBackground(el);
      }
    }

    scan(doc, 0);
    return out;
  }

  /**
   * 第二步：过滤、还原、去重。纯函数，输入候选数组，输出图片列表与统计。
   * 尺寸只在“确实已知且地址没有被还原”时参与过滤；缩略图还原后真实尺寸未知，交给结果页判断。
   */
  function processCandidates(candidates, options = {}) {
    const iconMax = options.iconMaxSize || ICON_MAX_SIZE;
    const stats = { candidates: candidates.length, junk: 0, duplicates: 0, restored: 0 };
    const byKey = new Map();
    const images = [];

    for (const c of candidates) {
      const reason = U.junkReason(c.url);
      if (reason || c.attrTiny) {
        stats.junk++;
        continue;
      }
      const restoredUrl = U.restoreOriginalUrl(c.url);
      const wasRestored = restoredUrl !== c.url;
      if (!wasRestored) {
        const hint = U.sizeHintFromUrl(c.url);
        const known = c.sizeKnown ? { width: c.width, height: c.height } : hint;
        if (known && (known.width <= 1 || known.height <= 1 || Math.max(known.width, known.height) <= iconMax)) {
          stats.junk++;
          continue;
        }
      }

      const key = U.dedupeKey(restoredUrl);
      const existing = byKey.get(key);
      if (existing) {
        stats.duplicates++;
        if (!existing.sources.includes(c.source)) existing.sources.push(c.source);
        if (!wasRestored && c.sizeKnown && c.width * c.height > existing.width * existing.height) {
          existing.width = c.width;
          existing.height = c.height;
        }
        continue;
      }
      if (wasRestored) stats.restored++;
      const item = {
        url: restoredUrl,
        rawUrl: c.url,
        key,
        format: U.inferFormat(restoredUrl),
        width: !wasRestored && c.sizeKnown ? c.width : 0,
        height: !wasRestored && c.sizeKnown ? c.height : 0,
        sources: [c.source],
        restored: wasRestored,
        order: images.length,
      };
      byKey.set(key, item);
      images.push(item);
    }
    return { images, stats };
  }

  /** 一次完整提取：收集 + 处理 */
  function extractImages(doc, options = {}) {
    return processCandidates(collectCandidates(doc, options), options);
  }

  /** 合并两次扫描结果（自动滚动前后），保持首次出现的顺序 */
  function mergeResults(first, second) {
    const byKey = new Map(first.images.map((img) => [img.key, img]));
    const images = first.images.map((img) => ({ ...img, sources: [...img.sources] }));
    for (const img of second.images) {
      if (!byKey.has(img.key)) {
        byKey.set(img.key, img);
        images.push({ ...img, order: images.length });
      }
    }
    return {
      images,
      stats: {
        candidates: Math.max(first.stats.candidates, second.stats.candidates),
        junk: Math.max(first.stats.junk, second.stats.junk),
        duplicates: Math.max(first.stats.duplicates, second.stats.duplicates),
        restored: images.filter((img) => img.restored).length,
      },
    };
  }

  /** 读取商品标题：平台专用选择器 → og:title → document.title */
  function getProductTitle(doc, platformId) {
    const { TITLE_SELECTORS, cleanTitle } = PicPick.platform;
    for (const selector of TITLE_SELECTORS[platformId] || ['h1']) {
      let el = null;
      try {
        el = doc.querySelector(selector);
      } catch (e) {
        el = null;
      }
      if (!el) continue;
      const text = cleanTitle(el.tagName === 'INPUT' ? el.value : el.textContent);
      if (text.length >= 2) return text.slice(0, 120);
    }
    const og = doc.querySelector('meta[property="og:title"]');
    const fromOg = cleanTitle(og && og.getAttribute('content'));
    if (fromOg.length >= 2) return fromOg.slice(0, 120);
    return cleanTitle(doc.title).slice(0, 120);
  }

  PicPick.extractor = Object.freeze({
    LAZY_ATTRS,
    parseCssUrls,
    collectCandidates,
    processCandidates,
    extractImages,
    mergeResults,
    getProductTitle,
  });
})(typeof globalThis !== 'undefined' ? globalThis : self);
