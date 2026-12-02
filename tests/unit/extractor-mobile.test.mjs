import { describe, expect, it } from 'vitest';
import { createWindow, loadFixtureWindow, readFixture } from '../helpers/load-scripts.mjs';

const { urlUtils: U } = createWindow('<!doctype html><body></body>', 'https://item.m.jd.com/product/1.html').PicPick;

describe('站点素材规则（按平台模块化配置）', () => {
  it.each([
    // 京东：前端静态资源域名与图片服务的素材目录
    ['https://storage.360buyimg.com/unionfe/mkt/prod/yinliu/img/joy.png', 'ui-asset'],
    ['https://storage.360buyimg.com/jxfe/ppms/c/202411/19/5e3e0db9.png', 'ui-asset'],
    ['https://static.360buyimg.com/item/assets/picon/zhongbiao.png', 'ui-asset'],
    ['https://misc.360buyimg.com/lib/img/e/logo-201305-b.png', 'ui-asset'],
    ['https://jstatic.3.cn/static/info_v1.ba8dc436.png?__inline', 'ui-asset'],
    ['https://m.360buyimg.com/rank/jfs/t1/220210/4/8105/a.png', 'ui-asset'],
    ['https://img30.360buyimg.com/popshop/jfs/t1/4619/12/a.jpg', 'ui-asset'],
    ['https://img12.360buyimg.com/img/jfs/t1/145538/37/a.png', 'ui-asset'],
    ['https://img13.360buyimg.com/jdphoto/s300x225_jfs/t1/a.png', 'ui-asset'],
    ['https://img12.360buyimg.com/cms/jfs/t1/3879/4/a.png', 'ui-asset'],
    ['https://m.360buyimg.com/babel/jfs/t1/116316/15/a.png', 'ui-asset'],
    ['https://m.360buyimg.com/lme/jfs/t1/171083/32/a.png', 'ui-asset'],
    ['https://wq.360buyimg.com/fd/h5/vedio/images/icon_0a.png', 'ui-asset'],
    // 淘宝 / 天猫：tfs / tps 设计素材与 -tps-宽-高 命名
    ['https://img.alicdn.com/tfs/TB1QZN5CYj1gK0jSZFu-24-24.png', 'ui-asset'],
    ['https://img.alicdn.com/imgextra/i1/O1CN01x-2-tps-48-48.png', 'ui-asset'],
    ['https://g.alicdn.com/s.gif', 'ui-asset'],
    // 拼多多：前端素材域名
    ['https://funimg.pddpic.com/mobile_piggy/icon_guarantee.png', 'ui-asset'],
  ])('%s → %s', (url, reason) => {
    expect(U.junkReason(url)).toBe(reason);
  });

  it('商品图目录不受素材规则影响', () => {
    for (const url of [
      'https://m.360buyimg.com/mobilecms/jfs/t1/228330/2/37905/152172/67b7dff8F14695e2b/da9ac498e410fba2.jpg',
      'https://img14.360buyimg.com/n0/jfs/t1/100001/1/1001/200000/abcdef0000000001.jpg',
      'https://img30.360buyimg.com/sku/jfs/t1/100003/3/3003/400000/detail000000001.jpg',
      'https://img14.360buyimg.com/imgzone/jfs/t1/100003/3/a.jpg',
      'https://img.pddpic.com/mms-material-img/2024-05-01/sku-cream-01.jpeg',
    ]) {
      expect(U.junkReason(url)).toBe('');
      expect(U.isProductImageUrl(url)).toBe(true);
    }
  });

  it('isProductImageUrl 只认已知商品图目录', () => {
    expect(U.isProductImageUrl('https://img12.360buyimg.com/img/jfs/t1/1/a.png')).toBe(false);
    expect(U.isProductImageUrl('https://a.com/x.jpg')).toBe(false);
    expect(U.isProductImageUrl('not a url')).toBe(false);
  });
});

describe('从内联脚本 / JSON 数据中补充商品图', () => {
  it('识别京东移动版数据里的主图（含缩略尺寸后缀）', () => {
    const text = `
      window.pageData = { _firstImg: "//m.360buyimg.com/mobilecms/s750x750_jfs/t1/228330/2/37905/152172/67b7dff8F14695e2b/da9ac498e410fba2.jpg!q80.dpg.webp" };
      share: { image: 'https:\\/\\/m.360buyimg.com\\/mobilecms\\/s1265x1265_jfs\\/t1\\/124611\\/7\\/14734\\/182164\\/5f8668bcEbb6c2128\\/b952ef43a6afd2ba.jpg' };
      logo: '//img12.360buyimg.com/img/jfs/t1/145538/37/a.png', bg: '//storage.360buyimg.com/unionfe/a.png';
    `;
    expect(U.findScriptImageUrls(text, 'jd')).toEqual([
      '//m.360buyimg.com/mobilecms/s750x750_jfs/t1/228330/2/37905/152172/67b7dff8F14695e2b/da9ac498e410fba2.jpg!q80.dpg.webp',
      // JSON 里转义的 \/ 先还原成 /，https:// 前缀原样保留，后续统一补全为绝对地址
      'https://m.360buyimg.com/mobilecms/s1265x1265_jfs/t1/124611/7/14734/182164/5f8668bcEbb6c2128/b952ef43a6afd2ba.jpg',
    ]);
  });

  it('其他平台没有脚本规则；空文本返回空数组', () => {
    expect(U.hasScriptRules('jd')).toBe(true);
    expect(U.hasScriptRules('taobao')).toBe(false);
    expect(U.findScriptImageUrls('//img.alicdn.com/x.jpg', 'taobao')).toEqual([]);
    expect(U.findScriptImageUrls('', 'jd')).toEqual([]);
    expect(U.findScriptImageUrls(null, 'jd')).toEqual([]);
  });
});

describe('京东移动版夹具 jd-mobile.html', () => {
  const url = 'https://item.m.jd.com/product/100000000005.html';
  const win = loadFixtureWindow('jd-mobile.html', url);
  const { PicPick } = win;
  const result = PicPick.extractor.extractImages(win.document, { platformId: 'jd' });
  const urls = result.images.map((img) => img.url);
  const main = (path) => `https://m.360buyimg.com/mobilecms/jfs/${path}`;
  const MAIN = {
    m1: main('t1/228330/2/37905/152172/67b7dff8F14695e2b/da9ac498e410fba2.jpg'),
    m2: main('t3310/143/1379472768/437459/d9d8bd99/582435faN7c9dd621.jpg'),
    m3: main('t1/124611/7/14734/182164/5f8668bcEbb6c2128/b952ef43a6afd2ba.jpg'),
  };

  it('提取三张主图与视频封面，主图按 jfs 路径合并不同尺寸版本', () => {
    expect(urls).toEqual([
      MAIN.m1,
      MAIN.m2,
      MAIN.m3,
      'https://jvod.300hu.com/img/2020/39649793/1/img2.jpg',
      'https://img10.360buyimg.com/unknownzone/big-chip.png', // jsdom 没有布局，显示尺寸规则在浏览器端验证
      'https://img10.360buyimg.com/unknownzone/hidden-banner.png',
      'https://img10.360buyimg.com/unknownzone/preview-100.png',
    ]);
    expect(result.images.slice(0, 3).every((img) => img.restored)).toBe(true);
    expect(result.images[0].sources).toEqual(
      expect.arrayContaining(['img-src', 'background', 'lazy:back_src', 'script'])
    );
    expect(result.images[2].sources).toEqual(expect.arrayContaining(['lazy:back_src', 'script']));
  });

  it('不混入站点素材：弹层、自营标签、排行榜、店铺 logo、播放按钮、骨架屏、加载小图', () => {
    const joined = urls.join('\n');
    for (const fragment of [
      'storage.360buyimg.com',
      'jstatic.3.cn',
      '/rank/',
      'popshop',
      '/img/jfs',
      'jdphoto',
      'data:image',
    ]) {
      expect(joined).not.toContain(fragment);
    }
    expect(result.stats).toMatchObject({ junk: 11, duplicates: 6, restored: 3 });
  });

  it('标题与平台识别', () => {
    expect(PicPick.platform.detectProductPage(url)).toMatchObject({ id: 'jd' });
    expect(PicPick.extractor.getProductTitle(win.document, 'jd')).toBe('深入理解计算机系统（原书第3版）');
  });
});

describe('processCandidates 按显示尺寸识别图标', () => {
  const win = createWindow('<!doctype html><body></body>', 'https://item.jd.com/1.html');
  const { processCandidates } = win.PicPick.extractor;
  const cand = (url, extra = {}) => ({
    url,
    source: 'img-src',
    width: 0,
    height: 0,
    sizeKnown: false,
    attrTiny: false,
    displayWidth: 0,
    displayHeight: 0,
    ...extra,
  });

  it('显示尺寸很小的图片按图标过滤，即使原图很大', () => {
    // 40×40 显示的 800×800 通用素材：真实尺寸大到超过尺寸阈值，但仍应按图标过滤
    const { images } = processCandidates([cand('https://img10.360buyimg.com/unknownzone/chip.png', {
      width: 800,
      height: 800,
      sizeKnown: true,
      displayWidth: 40,
      displayHeight: 40,
    })]);
    expect(images).toHaveLength(0);
  });

  it('阈值边界：宽高都不超过 64 才视为图标，任一方向更大就保留', () => {
    const url = 'https://img10.360buyimg.com/unknownzone/x.png';
    expect(processCandidates([cand(url, { displayWidth: 64, displayHeight: 64 })]).images).toHaveLength(0);
    expect(processCandidates([cand(url, { displayWidth: 65, displayHeight: 65 })]).images).toHaveLength(1);
    expect(processCandidates([cand(url, { displayWidth: 200, displayHeight: 20 })]).images).toHaveLength(1);
  });

  it('隐藏元素（0×0）不按显示尺寸过滤', () => {
    const url = 'https://img10.360buyimg.com/unknownzone/hidden.png';
    expect(processCandidates([cand(url)]).images).toHaveLength(1);
    // 同一张图在别处以正常尺寸显示过，也就不会被判定为图标
    const merged = processCandidates([
      cand(url, { source: 'lazy:data-src', displayWidth: 30, displayHeight: 30 }),
      cand(url, { displayWidth: 300, displayHeight: 300 }),
    ]);
    expect(merged.images).toHaveLength(1);
    expect(merged.images[0].sources).toEqual(['lazy:data-src', 'img-src']);
  });

  it('已知商品图目录不按显示尺寸过滤（缩略图列表、商家后台预览）', () => {
    const urls = [
      'https://img14.360buyimg.com/n5/jfs/t1/a.jpg',
      'https://img10.360buyimg.com/mobilecms/jfs/t1/b.jpg',
      'https://img.pddpic.com/mms-material-img/2024-05-01/c.jpeg',
    ];
    for (const url of urls) {
      expect(processCandidates([cand(url, { displayWidth: 24, displayHeight: 24 })]).images).toHaveLength(1);
    }
  });

  it('缩略图被还原为原图后，不再按缩略图的显示尺寸过滤', () => {
    const { images } = processCandidates([
      cand('https://img14.360buyimg.com/n5/s54x54_jfs/t1/a.jpg', { displayWidth: 40, displayHeight: 40 }),
    ]);
    expect(images).toHaveLength(1);
    expect(images[0]).toMatchObject({ restored: true, url: 'https://img14.360buyimg.com/n0/jfs/t1/a.jpg' });
  });
});

describe('夹具文件完整性', () => {
  it('jd-mobile.html 包含脚本数据与多尺寸主图地址', () => {
    const html = readFixture('jd-mobile.html');
    expect(html).toContain('back_src');
    expect(html).toContain('mobilecms/s1265x1265_jfs');
    expect(html).toContain('storage.360buyimg.com/jxfe');
    expect(html).toContain('jstatic.3.cn');
  });
});
