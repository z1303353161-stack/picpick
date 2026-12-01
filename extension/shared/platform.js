/**
 * 平台识别：判断 URL 是否为受支持的商品详情页，并提供标题选择器与标题清洗。
 * 纯函数，不访问 DOM，可在内容脚本、后台和单元测试中复用。
 */
(function (root) {
  'use strict';

  const PicPick = (root.PicPick = root.PicPick || {});

  const PLATFORMS = Object.freeze({
    taobao: Object.freeze({ id: 'taobao', name: '淘宝' }),
    tmall: Object.freeze({ id: 'tmall', name: '天猫' }),
    jd: Object.freeze({ id: 'jd', name: '京东' }),
    pdd: Object.freeze({ id: 'pdd', name: '拼多多' }),
  });

  // 内容脚本的匹配范围（与 manifest.json 保持一致）。范围比“详情页”略宽，
  // 是为了单页应用在站内切换到详情页时脚本已就位；是否显示按钮由 detectProductPage 决定。
  const CONTENT_MATCHES = Object.freeze([
    '*://item.taobao.com/*',
    '*://detail.tmall.com/*',
    '*://chaoshi.detail.tmall.com/*',
    '*://item.jd.com/*',
    '*://item.m.jd.com/*',
    '*://mobile.yangkeduo.com/*',
    '*://mobile.pinduoduo.com/*',
    '*://mms.pinduoduo.com/*',
  ]);

  // 商品标题在各平台页面中的常见位置（按优先级排列）
  const TITLE_SELECTORS = Object.freeze({
    taobao: [
      '[class*="ItemTitle--mainTitle"]',
      '[class*="mainTitle--"]',
      '.tb-main-title',
      '.tb-detail-hd h1',
      '#J_Title h3',
      'h1',
    ],
    tmall: ['[class*="ItemTitle--mainTitle"]', '[class*="mainTitle--"]', '.tb-detail-hd h1', '.tb-main-title', 'h1'],
    jd: ['.sku-name', '#itemName', '.itemInfo-wrap .sku-name', '[class*="sku-title"]', '.product-intro .name', 'h1'],
    pdd: [
      'input[name="goods_name"]',
      '[class*="goods-name"]',
      '[class*="goodsName"]',
      '[class*="goods-title"]',
      'h1',
    ],
  });

  function parseUrl(url) {
    try {
      return new URL(url);
    } catch (e) {
      return null;
    }
  }

  // 拼多多商家后台（mms）是单页应用，商品详情 / 编辑页的地址形态较多，
  // 只要位于 goods 路由下并带有商品标识即视为详情页
  function isMmsGoodsPage(u) {
    const text = `${u.pathname}${u.search}${u.hash}`.toLowerCase();
    if (!/\/goods/.test(text)) return false;
    return /goods_(detail|add|edit)|[?&#]goods_?id=|[?&]id=\d/.test(text);
  }

  /**
   * 判断是否是受支持的商品详情页。
   * @returns {{id: string, name: string} | null}
   */
  function detectProductPage(url) {
    const u = parseUrl(url);
    if (!u || (u.protocol !== 'https:' && u.protocol !== 'http:')) return null;
    const host = u.hostname.toLowerCase();
    const path = u.pathname;

    if (host === 'item.taobao.com' && /^\/item\.htm$/i.test(path)) return PLATFORMS.taobao;
    if ((host === 'detail.tmall.com' || host === 'chaoshi.detail.tmall.com') && /^\/item\.htm$/i.test(path)) {
      return PLATFORMS.tmall;
    }
    if (host === 'item.jd.com' && /^\/\d+\.html$/i.test(path)) return PLATFORMS.jd;
    if (host === 'item.m.jd.com' && /^\/product\/\d+\.html$/i.test(path)) return PLATFORMS.jd;
    if ((host === 'mobile.yangkeduo.com' || host === 'mobile.pinduoduo.com') && /^\/goods\d*\.html$/i.test(path)) {
      return PLATFORMS.pdd;
    }
    if (host === 'mms.pinduoduo.com' && isMmsGoodsPage(u)) return PLATFORMS.pdd;
    return null;
  }

  function isProductPage(url) {
    return detectProductPage(url) !== null;
  }

  // 各平台在 <title> 中附加的站点后缀与营销词
  const TITLE_NOISE = [
    /【[^】]*(?:行情|报价|价格|评测|图片|品牌|摘要)[^】]*】/g,
    /[-_|\s]*(?:手机)?淘宝网?\s*$/i,
    /[-_|\s]*(?:tmall\.com\s*)?天猫(?:超市)?(?:\s*tmall\.com)?\s*$/i,
    /[-_|\s]*京东(?:商城|JD\.COM)?\s*$/i,
    /[-_|\s]*拼多多(?:商城)?\s*$/i,
  ];

  /** 清洗商品标题：去掉站点后缀、营销括号与多余空白 */
  function cleanTitle(title) {
    let text = String(title || '')
      .replace(/\s+/g, ' ') // \s 已包含不换行空格与全角空格
      .trim();
    let previous;
    do {
      previous = text;
      for (const pattern of TITLE_NOISE) text = text.replace(pattern, '').trim();
    } while (text !== previous);
    return text.replace(/^[-_|·\s]+|[-_|·\s]+$/g, '');
  }

  PicPick.platform = Object.freeze({
    PLATFORMS,
    CONTENT_MATCHES,
    TITLE_SELECTORS,
    detectProductPage,
    isProductPage,
    cleanTitle,
  });
})(typeof globalThis !== 'undefined' ? globalThis : self);
