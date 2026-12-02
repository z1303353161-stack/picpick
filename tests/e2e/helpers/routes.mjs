// 端到端测试的路由表：把真实电商地址映射到本地夹具页面，把图片地址映射到生成的测试图片。

export const PAGE_ROUTES = Object.freeze({
  'https://item.jd.com/100000000001.html': 'jd-item.html',
  'https://item.jd.com/100000000002.html': 'jd-empty.html',
  'https://item.jd.com/100000000003.html': 'jd-autoscroll.html',
  'https://item.m.jd.com/product/100000000005.html': 'jd-mobile.html',
  'https://item.taobao.com/item.htm?id=600000000001': 'taobao-item.html',
  'https://mobile.yangkeduo.com/goods.html?goods_id=100000000001': 'pdd-goods.html',
  'https://item.jd.com/help.html': 'non-product.html',
  'https://www.jd.com/': 'non-product.html',
});

// 需要被拦截的地址模式（浏览器级 Fetch 拦截）
export const INTERCEPT_PATTERNS = Object.freeze([
  '*://*.jd.com/*',
  '*://*.360buyimg.com/*',
  '*://jstatic.3.cn/*',
  '*://jvod.300hu.com/*',
  '*://*.taobao.com/*',
  '*://*.alicdn.com/*',
  '*://*.yangkeduo.com/*',
  '*://*.pddpic.com/*',
]);

/**
 * 根据图片文件名决定测试图片的尺寸、格式和文字。
 * 京东夹具中 comment0000001.jpg 故意做成 90×90，用来验证结果页“最小尺寸 100”的默认过滤。
 */
export function imageSpecFor(url) {
  let name = '';
  try {
    name = new URL(url).pathname.split('/').pop();
  } catch (error) {
    return null;
  }
  let m;
  if ((m = name.match(/^abcdef000000000(\d)\.(jpg|png)$/))) {
    return { width: 800, height: 800, format: m[2] === 'png' ? 'png' : 'jpeg', label: `主图 ${m[1]}`, hue: 150 + Number(m[1]) * 14 };
  }
  if ((m = name.match(/^sku000000000000(\d)\.jpg$/))) {
    return { width: 800, height: 800, format: 'jpeg', label: `SKU ${m[1]}`, hue: 20 + Number(m[1]) * 25 };
  }
  if ((m = name.match(/^detail00000000(\d)\.(jpg|png)$/))) {
    return { width: 750, height: 1000, format: m[2] === 'png' ? 'png' : 'jpeg', label: `详情 ${m[1]}`, hue: 180 + Number(m[1]) * 9 };
  }
  if (name === 'scene-1200.jpg') return { width: 1200, height: 800, format: 'webp', label: '使用场景', hue: 30 };
  // 京东移动版夹具：三张主图（已从 s750 / s1265 缩略地址还原）、视频封面、隐藏横幅、普通图片、活动角标
  if (/^(?:da9ac498e410fba2|582435faN7c9dd621|b952ef43a6afd2ba)\.jpg$/.test(name)) {
    return { width: 1265, height: 1265, format: 'jpeg', label: `主图 ${name.slice(0, 4)}`, hue: 160 + Number(name.charCodeAt(0)) % 40 };
  }
  if (name === 'img2.jpg') return { width: 720, height: 416, format: 'jpeg', label: '视频封面', hue: 200 };
  if (name === 'hidden-banner.png') return { width: 800, height: 100, format: 'png', label: '隐藏横幅', hue: 40 };
  if (name === 'preview-100.png') return { width: 400, height: 400, format: 'png', label: '预览图', hue: 90 };
  if (name === 'big-chip.png') return { width: 400, height: 400, format: 'png', label: '角标', hue: 0 };
  if (name === 'brand-story.jpg') return { width: 750, height: 420, format: 'jpeg', label: '品牌故事', hue: 100 };
  if (name === 'poster000000001.jpg') return { width: 800, height: 450, format: 'jpeg', label: '视频封面', hue: 200 };
  if (name === 'comment0000001.jpg') return { width: 90, height: 90, format: 'jpeg', label: '晒单', hue: 330 };
  if (/\.(?:png|jpe?g|gif|webp)$/i.test(name)) return { width: 24, height: 24, format: 'png', label: '', hue: 0 };
  return null;
}
