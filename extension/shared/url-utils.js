/**
 * URL 工具：补全绝对地址、解析 srcset、缩略图还原原图、去重 key、格式推断、
 * 站点素材 / 商品图规则、脚本中的商品图地址。
 * 全部是纯函数（只依赖标准 URL 对象），内容脚本、结果页与单元测试共用。
 */
(function (root) {
  'use strict';

  const PicPick = (root.PicPick = root.PicPick || {});

  const IMAGE_EXT = 'jpe?g|jfif|png|gif|webp|avif|bmp|heic';
  const IMAGE_EXT_IN_PATH = new RegExp(`\\.(?:${IMAGE_EXT})(?:$|[?#_!])`, 'i');

  /* ---------------- 主机判断 ---------------- */

  const endsWith = (host, suffix) => host === suffix || host.endsWith(`.${suffix}`);
  const isAlicdnHost = (host) => endsWith(host, 'alicdn.com');
  const isJdImageHost = (host) => endsWith(host, '360buyimg.com');
  // 拼多多图片域名：pddpic.com 全部，以及 yangkeduo / pinduoduo 下带 img、pic、image 字样的子域
  const isPddImageHost = (host) =>
    endsWith(host, 'pddpic.com') ||
    ((endsWith(host, 'yangkeduo.com') || endsWith(host, 'pinduoduo.com')) && /img|pic|image/.test(host));
  const isKnownCdn = (host) => isAlicdnHost(host) || isJdImageHost(host) || isPddImageHost(host);

  /* ---------------- 平台规则表（新增规则只需改这里） ---------------- */

  /**
   * 站点素材规则：命中即视为界面图片（图标、标签、背景、logo、活动横幅等），不是商品图。
   * - hosts：整个域名都是前端静态资源；
   * - hostSuffix + path：某个图片服务下专门存放设计素材的目录或文件名。
   */
  const SITE_ASSET_RULES = Object.freeze([
    // 淘宝 / 天猫：前端资源与 iconfont 域名；tfs / tps 目录、文件名带“-tps-宽-高”的都是设计素材
    { platform: 'taobao', hosts: ['g.alicdn.com', 'at.alicdn.com', 'assets.alicdn.com'] },
    { platform: 'taobao', hostSuffix: 'alicdn.com', path: /^\/(?:tfs|tps)\//i },
    { platform: 'taobao', hostSuffix: 'alicdn.com', path: /-tps-\d+-\d+\.[a-z]+$/i },
    // 京东：前端静态资源域名
    {
      platform: 'jd',
      hosts: ['misc.360buyimg.com', 'static.360buyimg.com', 'storage.360buyimg.com', 'wq.360buyimg.com', 'jstatic.3.cn'],
    },
    // 京东图片服务按“业务目录”区分用途：img 通用素材、jdphoto 设计稿、babel 活动页、rank 排行榜、
    // cc 营销标签、cms 页面装修、popshop 店铺 logo 与装修、lme / ling / wq / imagetools 各前端团队素材；
    // 商品图在 n0~n12、mobilecms、sku、imgzone 等目录，不受影响
    {
      platform: 'jd',
      hostSuffix: '360buyimg.com',
      path: /^\/(?:img|jdphoto|babel|rank|cc|cms|popshop|lme|ling|wq|imagetools)\//i,
    },
    // 拼多多：前端资源域名
    { platform: 'pdd', hosts: ['funimg.pddpic.com', 'static.pddpic.com'] },
  ]);

  /**
   * 已知的商品图目录：这些地址即使在页面上显示得很小（缩略图列表、商家后台的预览）也是商品图，
   * 不按“显示尺寸很小”判定为图标。
   */
  const PRODUCT_PATH_RULES = Object.freeze([
    { platform: 'jd', hostSuffix: '360buyimg.com', path: /^\/(?:n\d+|mobilecms|sku|imgzone|popWareDetail|vc)\//i },
    { platform: 'pdd', hostSuffix: 'pddpic.com', path: /^\/(?:mms-material-img|garner-api|gaudit-image)\//i },
    { platform: 'pdd', hostSuffix: 'yangkeduo.com', path: /^\/(?:goods|images)\//i },
  ]);

  /**
   * 内联脚本 / JSON 数据中的商品图地址（按平台）。
   * 京东移动版会把主图写在页面数据里（如 _firstImg、分享配置），形如 //m.360buyimg.com/mobilecms/s750x750_jfs/...；
   * 只匹配商品图专用的 n0~n12 与 mobilecms 目录，避免把脚本里的界面素材带进结果。
   */
  const SCRIPT_IMAGE_RULES = Object.freeze({
    jd: [
      /(?:https?:)?\/\/(?:img\d*|m)\.360buyimg\.com\/(?:n\d+|mobilecms)\/(?:s\d+x\d+_)?jfs\/[^"'\s<>()\\,]+?\.(?:jpe?g|png|webp|gif)(?:![^"'\s<>()\\,]*)?/gi,
    ],
  });

  function matchRule(rule, host, path) {
    if (rule.hosts) return rule.hosts.includes(host);
    return endsWith(host, rule.hostSuffix) && rule.path.test(path);
  }

  /** 是否位于已知的商品图目录 */
  function isProductImageUrl(url) {
    let u;
    try {
      u = new URL(url);
    } catch (e) {
      return false;
    }
    const host = u.hostname.toLowerCase();
    return PRODUCT_PATH_RULES.some((rule) => matchRule(rule, host, u.pathname));
  }

  /** 该平台是否有脚本数据规则（没有时内容脚本无需读取脚本文本） */
  function hasScriptRules(platformId) {
    return Boolean(SCRIPT_IMAGE_RULES[platformId]);
  }

  /** 从脚本文本中找出商品图地址（先把 JSON 中转义的 \/ 还原成 /） */
  function findScriptImageUrls(text, platformId) {
    const rules = SCRIPT_IMAGE_RULES[platformId];
    if (!rules || !text) return [];
    const source = String(text).replace(/\\\//g, '/');
    const found = new Set();
    for (const re of rules) {
      for (const m of source.matchAll(re)) found.add(m[0]);
    }
    return [...found];
  }

  /* ---------------- 地址补全 ---------------- */

  /** 判断属性值“看起来像图片地址”，避免把 data-lazy-img="done" 之类的状态值当成 URL */
  function looksLikeImageUrl(value) {
    const v = String(value || '').trim();
    if (!v) return false;
    if (/^data:image\//i.test(v)) return true;
    if (/^(https?:)?\/\//i.test(v)) return true;
    if (/^\.{0,2}\//.test(v)) return true;
    if (/^jfs\//i.test(v)) return true;
    return IMAGE_EXT_IN_PATH.test(v);
  }

  /**
   * 把页面中出现的图片地址补全为绝对 URL；无效值返回 null。
   * @param {string} value 属性值，可能是相对路径、协议相对路径、data URL
   * @param {string} baseUrl 页面地址（document.baseURI）
   * @param {string} [platformId] 平台 id，用于处理京东 "jfs/..." 这类特殊片段
   */
  function toAbsoluteUrl(value, baseUrl, platformId) {
    if (typeof value !== 'string') return null;
    let v = value.trim().replace(/^['"]+|['"]+$/g, '');
    if (!v || v === '#' || !looksLikeImageUrl(v)) return null;
    if (/^data:/i.test(v)) {
      // 只保留位图 data URL；SVG 一律视为图标
      return /^data:image\/(?!svg)/i.test(v) ? v : null;
    }
    // 京东缩略图列表里的 data-url 只存了 "jfs/t1/..." 片段，需要拼上图片域名
    if (platformId === 'jd' && /^\/?jfs\//i.test(v)) {
      v = `https://img14.360buyimg.com/n0/${v.replace(/^\//, '')}`;
    }
    try {
      const u = new URL(v, baseUrl);
      if (u.protocol !== 'http:' && u.protocol !== 'https:') return null;
      u.hash = '';
      return u.href;
    } catch (e) {
      return null;
    }
  }

  /* ---------------- srcset ---------------- */

  /** 按 HTML 规范的思路解析 srcset，返回 [{ url, w, x }] */
  function parseSrcset(input) {
    const s = String(input || '');
    const out = [];
    let i = 0;
    while (i < s.length) {
      while (i < s.length && /[\s,]/.test(s[i])) i++;
      if (i >= s.length) break;
      let start = i;
      while (i < s.length && !/\s/.test(s[i])) i++;
      let url = s.slice(start, i);
      let descriptor = '';
      if (/,$/.test(url)) {
        url = url.replace(/,+$/, '');
      } else {
        // 描述符一直读到不在括号内的逗号
        let depth = 0;
        start = i;
        while (i < s.length) {
          const c = s[i];
          if (c === '(') depth++;
          else if (c === ')') depth = Math.max(0, depth - 1);
          else if (c === ',' && depth === 0) break;
          i++;
        }
        descriptor = s.slice(start, i).trim();
        i++;
      }
      if (!url) continue;
      let w = 0;
      let x = 0;
      for (const d of descriptor.split(/\s+/)) {
        if (/^\d+w$/i.test(d)) w = parseInt(d, 10);
        else if (/^\d*\.?\d+x$/i.test(d)) x = parseFloat(d);
      }
      out.push({ url, w, x: x || (w ? 0 : 1) });
    }
    return out;
  }

  /** 取 srcset 中最大的候选：优先比较宽度描述符，其次比较像素密度 */
  function pickLargestFromSrcset(input) {
    const list = parseSrcset(input);
    if (!list.length) return null;
    const hasWidth = list.some((c) => c.w > 0);
    let best = list[0];
    for (const c of list) {
      if (hasWidth ? c.w >= best.w : c.x >= best.x) best = c;
    }
    return best.url;
  }

  /* ---------------- 缩略图还原 ---------------- */

  // 淘宝 / 天猫：xxx.jpg_400x400q90.jpg_.webp、xxx.jpg_50x50.jpg、xxx.png_.webp → 截断到第一个图片扩展名
  function restoreAlicdn(u) {
    const m = u.pathname.match(new RegExp(`^(.*?\\.(?:${IMAGE_EXT}))(?:_.*|\\.(?:webp|avif))$`, 'i'));
    if (m) u.pathname = m[1];
    if (new RegExp(`\\.(?:${IMAGE_EXT})$`, 'i').test(u.pathname)) u.search = '';
  }

  // 京东：/n5/ 等尺寸目录 → /n0/；去掉 s54x54_ 前缀；去掉 !q70、.avif、.webp、.dpg 等追加后缀
  function restoreJd(u) {
    let p = u.pathname;
    p = p.replace(/^\/n\d+\//i, '/n0/');
    p = p.replace(/\/s\d+x\d+_(jfs|g\d+)\//gi, '/$1/');
    p = p.replace(/(\.(?:jpe?g|png|gif|webp|bmp))(?:!.*|\.(?:avif|webp|dpg))+$/i, '$1');
    u.pathname = p;
    if (/[?&]?(?:imageView|x-oss-process)/i.test(u.search)) u.search = '';
  }

  // 拼多多：?imageView2/2/w/300/q/70/format/webp、?imageMogr2/... 都是实时处理参数，去掉即为原图
  function restorePdd(u) {
    u.search = '';
  }

  // 其他站点常见的云存储图片处理参数
  function stripProcessingQuery(u) {
    if (/^\?(?:imageView2|imageMogr2|imageslim)/i.test(u.search)) {
      u.search = '';
      return;
    }
    if (u.searchParams.has('x-oss-process')) u.searchParams.delete('x-oss-process');
  }

  /** 把常见 CDN 的缩略图地址还原为原图地址；无法识别时原样返回 */
  function restoreOriginalUrl(url) {
    if (!url || /^data:/i.test(url)) return url;
    let u;
    try {
      u = new URL(url);
    } catch (e) {
      return url;
    }
    const host = u.hostname.toLowerCase();
    if (isAlicdnHost(host)) restoreAlicdn(u);
    else if (isJdImageHost(host)) restoreJd(u);
    else if (isPddImageHost(host)) restorePdd(u);
    else stripProcessingQuery(u);
    // 这些 CDN 均支持 https，统一协议也便于去重
    if (isKnownCdn(host) && u.protocol === 'http:') u.protocol = 'https:';
    return u.href;
  }

  /* ---------------- 去重 key ---------------- */

  // 简单字符串哈希（FNV-1a），用于给 data URL 生成短 key
  function hashString(str) {
    let h = 0x811c9dc5;
    for (let i = 0; i < str.length; i++) {
      h ^= str.charCodeAt(i);
      h = Math.imul(h, 0x01000193);
    }
    return (h >>> 0).toString(16);
  }

  /**
   * 生成去重 key：忽略协议与 hash；同一图片在不同 CDN 子域、不同分片目录下视为同一张。
   * 应在 restoreOriginalUrl 之后调用。
   */
  function dedupeKey(url) {
    if (/^data:/i.test(url)) return `data:${hashString(url)}:${url.length}`;
    let u;
    try {
      u = new URL(url);
    } catch (e) {
      return String(url);
    }
    const host = u.hostname.toLowerCase();
    const path = u.pathname;
    if (isAlicdnHost(host)) {
      // O1CN… / TB… 文件名全局唯一，i1~i4 分片与 imgextra / bao/uploaded 目录只是访问入口不同
      const name = path.split('/').pop();
      if (/^(?:O1CN|TB)[\w-]+/.test(name)) return `alicdn:${name}`;
      return `alicdn:${path}`;
    }
    if (isJdImageHost(host)) {
      // jfs 路径是京东存储中的文件标识，/n0/、/imgzone/、/sku/ 等前缀只是不同的处理入口
      const idx = path.toLowerCase().indexOf('/jfs/');
      if (idx >= 0) return `jd:${path.slice(idx)}`;
      return `jd:${path}`;
    }
    const normalizedHost = host.replace(/^t\d+img\./, 'timg.').replace(/^www\./, '');
    return `${normalizedHost}${path}${u.search}`;
  }

  /* ---------------- 格式与垃圾图识别 ---------------- */

  /** 根据 URL 推断图片格式：jpg / png / webp / gif / avif / bmp / other */
  function inferFormat(url) {
    const s = String(url || '');
    const dataMatch = s.match(/^data:image\/([a-z0-9.+-]+)/i);
    let ext = '';
    if (dataMatch) {
      ext = dataMatch[1].toLowerCase();
    } else {
      try {
        const name = new URL(s).pathname.split('/').pop() || '';
        const m = name.match(/\.([a-z0-9]+)$/i);
        ext = m ? m[1].toLowerCase() : '';
      } catch (e) {
        ext = '';
      }
    }
    if (ext === 'jpeg' || ext === 'jpg' || ext === 'jfif' || ext === 'pjpeg') return 'jpg';
    if (['png', 'webp', 'gif', 'avif', 'bmp'].includes(ext)) return ext;
    return 'other';
  }

  /** 从文件名里读取真实尺寸提示，例如淘宝界面素材 TB1xxx-24-24.png */
  function sizeHintFromUrl(url) {
    try {
      const name = new URL(url).pathname.split('/').pop() || '';
      const m = name.match(/-(\d{1,4})-(\d{1,4})\.(?:png|jpe?g|gif|webp)$/i);
      if (m) return { width: parseInt(m[1], 10), height: parseInt(m[2], 10) };
    } catch (e) {
      return null;
    }
    return null;
  }

  // 路径片段中出现这些词基本可以确定是占位图或界面图标（必须被分隔符包围，避免误伤随机文件名）
  const PLACEHOLDER_RE =
    /(?:^|[/_.-])(?:blank|spacer|pixel|transparent|placeholder|place-holder|loading|loader|lazyload|lazy-load|default-?img|default-?pic|grey|gray|1x1)(?=[/_.-]|$)/i;
  const ICON_RE =
    /(?:^|[/_.-])(?:icons?|ico|iconfont|logos?|sprites?|favicon|badges?|emoji|emoticons?|avatars?|arrows?|btn|buttons?)(?=[/_.\-\d]|$)/i;

  /**
   * 判断是否是图标、logo、占位图、站点素材等“非商品图”（只看地址）。
   * @returns {string} 原因（svg / inline / icon / placeholder / ui-asset），空字符串表示不是垃圾图
   */
  function junkReason(url) {
    const s = String(url || '');
    if (/^data:/i.test(s)) {
      // 这些电商平台的商品图都放在 CDN 上，内联 data: 图片只用于占位、遮罩、骨架屏和小图标
      return /^data:image\/svg/i.test(s) ? 'svg' : 'inline';
    }
    let u;
    try {
      u = new URL(s);
    } catch (e) {
      return 'invalid';
    }
    const host = u.hostname.toLowerCase();
    let path = u.pathname.toLowerCase();
    try {
      path = decodeURIComponent(path);
    } catch (e) {
      // 非法的百分号编码保持原样即可
    }
    if (/\.svg$/.test(path)) return 'svg';
    if (/\.ico$/.test(path)) return 'icon';
    if (SITE_ASSET_RULES.some((rule) => matchRule(rule, host, path))) return 'ui-asset';
    if (/^avatars?\d*\./.test(host)) return 'icon'; // 用户头像域名
    if (/(?:^|\/)s\.gif$/.test(path)) return 'placeholder';
    if (PLACEHOLDER_RE.test(path)) return 'placeholder';
    if (ICON_RE.test(path)) return 'icon';
    return '';
  }

  PicPick.urlUtils = Object.freeze({
    looksLikeImageUrl,
    toAbsoluteUrl,
    parseSrcset,
    pickLargestFromSrcset,
    restoreOriginalUrl,
    dedupeKey,
    inferFormat,
    sizeHintFromUrl,
    junkReason,
    isKnownCdn,
    isProductImageUrl,
    hasScriptRules,
    findScriptImageUrls,
    hashString,
    SITE_ASSET_RULES,
    PRODUCT_PATH_RULES,
  });
})(typeof globalThis !== 'undefined' ? globalThis : self);
