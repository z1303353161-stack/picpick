/**
 * 拾图 PicPick —— 全局常量。
 * 所有脚本（内容脚本、结果页、service worker、offscreen 文档）都会先加载本文件。
 * 采用 IIFE + 命名空间的写法，是因为 MV3 内容脚本不支持 ES Module。
 */
(function (root) {
  'use strict';

  const PicPick = (root.PicPick = root.PicPick || {});

  PicPick.constants = Object.freeze({
    VERSION: '1.0.0',

    // 内容脚本 ⇄ 后台 的一次性消息
    MSG: Object.freeze({
      OPEN_GALLERY: 'PICPICK_OPEN_GALLERY', // 内容脚本把提取结果交给后台
      TRIGGER: 'PICPICK_TRIGGER', // 后台要求内容脚本开始提取（点击工具栏图标）
      PING: 'PICPICK_PING', // 探测内容脚本是否已注入
    }),

    // 结果页 ⇄ 后台 的下载长连接
    PORT_DOWNLOAD: 'picpick-download',
    DL: Object.freeze({
      START: 'START',
      CANCEL: 'CANCEL',
      STARTED: 'STARTED',
      ITEM_DONE: 'ITEM_DONE',
      ITEM_FAILED: 'ITEM_FAILED',
      PHASE: 'PHASE',
      DONE: 'DONE',
    }),

    // 后台 → offscreen 文档 的消息（带 target 字段，其他页面会忽略）
    OFFSCREEN: Object.freeze({
      TARGET: 'offscreen',
      URL: 'offscreen/offscreen.html',
      CONVERT: 'CONVERT',
      BUILD_ZIP: 'BUILD_ZIP',
      REVOKE: 'REVOKE',
      DROP_JOB: 'DROP_JOB',
    }),

    STORAGE: Object.freeze({
      SETTINGS: 'picpickSettings', // chrome.storage.local
      RESULT_PREFIX: 'picpickResult:', // chrome.storage.session
      MAX_RESULTS: 30, // session 中最多保留的提取结果数量
    }),

    DEFAULT_SETTINGS: Object.freeze({
      widgetMinimized: false, // 悬浮按钮是否最小化
      autoScroll: false, // 提取前是否自动滚动触发懒加载
      minSize: 100, // 结果页最小尺寸阈值（宽、高都需 ≥ 该值）
      sort: 'page', // page | size-desc | size-asc
      useFolder: true, // 下载到以商品标题命名的子文件夹
      zip: false, // 多张时打包为 ZIP
    }),

    SORT_OPTIONS: Object.freeze(['page', 'size-desc', 'size-asc']),
    MIN_SIZE_LIMIT: 2000,

    // 注入顺序必须与 manifest.json 中 content_scripts.js 一致
    CONTENT_SCRIPT_FILES: Object.freeze([
      'shared/constants.js',
      'shared/url-utils.js',
      'shared/platform.js',
      'shared/settings.js',
      'content/extractor.js',
      'content/auto-scroll.js',
      'content/widget.js',
      'content/main.js',
    ]),

    // 内容脚本只在“真实尺寸已知”时用这个硬阈值剔除小图标，最终阈值由结果页决定
    ICON_MAX_SIZE: 32,
    // 页面上显示的宽和高都不超过该值（且大于 0）的图片按图标处理，即使原图很大（如 2x/3x 素材）
    ICON_DISPLAY_MAX: 64,

    DOWNLOAD_CONCURRENCY: 3,
    FETCH_TIMEOUT_MS: 30000,
    DOWNLOAD_TIMEOUT_MS: 120000,
  });
})(typeof globalThis !== 'undefined' ? globalThis : self);
