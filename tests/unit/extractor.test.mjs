import { describe, expect, it } from 'vitest';
import { createWindow, loadFixtureWindow } from '../helpers/load-scripts.mjs';

function extract(fixture, url) {
  const win = loadFixtureWindow(fixture, url);
  const { PicPick } = win;
  const platform = PicPick.platform.detectProductPage(url);
  const result = PicPick.extractor.extractImages(win.document, { platformId: platform.id });
  return { win, PicPick, platform, result, urls: result.images.map((img) => img.url) };
}

describe('京东夹具 jd-item.html', () => {
  const { PicPick, platform, result, urls, win } = extract('jd-item.html', 'https://item.jd.com/100000000001.html');
  const jfs = (path) => `https://img14.360buyimg.com/n0/jfs/t1/100001/1/1001/200000/${path}`;
  const detail = (name) => `https://img30.360buyimg.com/sku/jfs/t1/100003/3/3003/400000/${name}`;

  it('按页面顺序提取全部商品图，并把缩略图还原为原图', () => {
    expect(urls).toEqual([
      jfs('abcdef0000000001.jpg'),
      jfs('abcdef0000000002.jpg'),
      'https://img10.360buyimg.com/n0/jfs/t1/100001/1/1001/200000/abcdef0000000003.jpg',
      'https://img12.360buyimg.com/n0/jfs/t1/100001/1/1001/200000/abcdef0000000004.png',
      'https://img13.360buyimg.com/n0/jfs/t1/100001/1/1001/200000/abcdef0000000005.jpg',
      'https://img10.360buyimg.com/n0/jfs/t1/100002/2/2002/300000/sku0000000000001.jpg',
      'https://img10.360buyimg.com/n0/jfs/t1/100002/2/2002/300000/sku0000000000002.jpg',
      detail('detail000000001.jpg'),
      detail('detail000000002.jpg'),
      detail('detail000000003.jpg'),
      detail('detail000000004.jpg'),
      detail('detail000000005.jpg'),
      detail('detail000000006.png'),
      detail('detail000000007.jpg'),
      detail('detail000000008.jpg'),
      detail('detail000000009.jpg'),
      'https://item.jd.com/images/brand-story.jpg',
      'https://img30.360buyimg.com/sku/jfs/t1/100004/4/4004/500000/scene-1200.jpg',
      'https://img30.360buyimg.com/sku/jfs/t1/100005/5/5005/600000/poster000000001.jpg',
      'https://img30.360buyimg.com/shaidan/jfs/t1/100006/6/6006/700000/comment0000001.jpg',
    ]);
  });

  it('过滤 logo、图标、SVG、雪碧图、占位图、1×1 统计像素和头像', () => {
    // junk 按“被过滤的不同图片”计数：blank.gif 出现了 3 次，只算 1 张
    expect(result.stats.junk).toBe(8);
    const joined = urls.join('\n');
    for (const fragment of ['logo-201305', 'arrow-down.svg', 'cart-icon', 'newicon', 'blank.gif', 'log.gif', 'avatar', 'data:image/gif']) {
      expect(joined).not.toContain(fragment);
    }
  });

  it('重复图片只保留一份并合并来源', () => {
    expect(result.stats.duplicates).toBe(10);
    const main = result.images[0];
    expect(main.sources).toEqual(expect.arrayContaining(['og:image', 'img-src', 'lazy:data-origin', 'lazy:data-url']));
    // 移动端图文详情中换了域名和目录的 detail000000001 被识别为重复
    expect(result.images.filter((img) => img.url.includes('detail000000001')).length).toBe(1);
  });

  it('srcset 只取最大候选，懒加载属性、背景图（行内与样式表）都被识别', () => {
    expect(urls.some((u) => u.includes('scene-400') || u.includes('scene-800'))).toBe(false);
    const byName = (name) => result.images.find((img) => img.url.includes(name));
    expect(byName('scene-1200').sources).toEqual(['srcset']);
    expect(byName('detail000000002').sources).toEqual(['lazy:data-lazyload']);
    expect(byName('detail000000008').sources).toEqual(['lazy:data-lazy-img']);
    expect(byName('detail000000006').sources).toEqual(['background']);
    expect(byName('detail000000007').sources).toEqual(['background']);
    expect(byName('poster000000001').sources).toEqual(['video-poster']);
  });

  it('记录格式与“已还原”标记', () => {
    expect(result.images[3].format).toBe('png');
    expect(result.images[0].restored).toBe(true);
    expect(result.images.find((img) => img.url.endsWith('brand-story.jpg')).restored).toBe(false);
    expect(result.stats.restored).toBe(10);
  });

  it('读取并清洗商品标题', () => {
    expect(platform.id).toBe('jd');
    expect(PicPick.extractor.getProductTitle(win.document, 'jd')).toBe('声屿 无线降噪蓝牙耳机 Pro 2 星空灰');
  });
});

describe('淘宝夹具 taobao-item.html', () => {
  const url = 'https://item.taobao.com/item.htm?id=600000000001';
  const { PicPick, result, urls, win } = extract('taobao-item.html', url);
  const img = (shard, name) => `https://img.alicdn.com/imgextra/${shard}/2200000000001/${name}`;

  it('提取主图、SKU 图、picture、懒加载详情图与背景图，并还原 alicdn 原图', () => {
    expect(urls).toEqual([
      img('i1', 'O1CN01Main0001_!!2200000000001.jpg'),
      img('i2', 'O1CN01Main0002_!!2200000000001.jpg'),
      img('i3', 'O1CN01Main0003_!!2200000000001.png'),
      img('i4', 'O1CN01Main0004_!!2200000000001.jpg'),
      'https://gw.alicdn.com/bao/uploaded/i4/2200000000001/O1CN01Sku0001_!!2200000000001.jpg',
      'https://gw.alicdn.com/bao/uploaded/i4/2200000000001/O1CN01Sku0002_!!2200000000001.jpg',
      img('i2', 'O1CN01Pic0001_!!2200000000001.jpg'),
      img('i2', 'O1CN01Desc0001_!!2200000000001.jpg'),
      img('i2', 'O1CN01Desc0002_!!2200000000001.png'),
      img('i3', 'O1CN01Desc0003_!!2200000000001.jpg'),
      img('i4', 'O1CN01Desc0004_!!2200000000001.jpg'),
      img('i1', 'O1CN01Desc0005_!!2200000000001.gif'),
      img('i1', 'O1CN01Banner01_!!2200000000001.jpg'),
      img('i1', 'O1CN01Banner02_!!2200000000001.jpg'),
    ]);
  });

  it('过滤店铺 logo、界面小图标、SVG、s.gif、占位图与 loading 图', () => {
    expect(result.stats.junk).toBe(6);
    expect(result.stats.duplicates).toBe(4);
  });

  it('http 地址统一为 https，主图标题来自页面元素', () => {
    expect(urls.every((u) => u.startsWith('https://'))).toBe(true);
    expect(PicPick.extractor.getProductTitle(win.document, 'taobao')).toBe('2024 夏季新款 重磅纯棉宽松短袖T恤 男女同款');
  });
});

describe('拼多多夹具 pdd-goods.html', () => {
  const url = 'https://mobile.yangkeduo.com/goods.html?goods_id=100000000001';
  const { PicPick, result, urls, win } = extract('pdd-goods.html', url);

  it('提取轮播背景图、SKU 图、懒加载详情图、srcset 最大图与相对路径图片', () => {
    expect(urls).toEqual([
      'https://t00img.yangkeduo.com/goods/images/2024-05-01/aaaa1111-banner-01.jpeg',
      'https://t16img.yangkeduo.com/goods/images/2024-05-01/aaaa1111-banner-02.jpeg',
      'https://img.pddpic.com/mms-material-img/2024-05-01/sku-cream-01.jpeg',
      'https://img.pddpic.com/mms-material-img/2024-05-01/sku-green-02.jpeg',
      'https://img.pddpic.com/garner-api/goods/images/2024-05-01/detail-01.jpeg',
      'https://img.pddpic.com/garner-api/goods/images/2024-05-01/detail-02.jpeg',
      'https://commimg.pddpic.com/oms_img_ng/2024-05-01/scene-2x.jpeg',
      'https://mobile.yangkeduo.com/static/images/service-guarantee.jpg',
    ]);
    expect(result.stats).toMatchObject({ junk: 3, duplicates: 2 });
  });

  it('标题去掉站点后缀', () => {
    expect(PicPick.extractor.getProductTitle(win.document, 'pdd')).toBe('山野 手工陶瓷咖啡杯 380ml 礼盒装');
  });
});

describe('processCandidates 过滤与合并规则', () => {
  const win = createWindow('<!doctype html><body></body>', 'https://item.jd.com/1.html');
  const { processCandidates, mergeResults, parseCssUrls } = win.PicPick.extractor;
  const cand = (url, extra = {}) => ({ url, source: 'img-src', width: 0, height: 0, sizeKnown: false, attrTiny: false, ...extra });

  it('真实尺寸已知的小图标与 1 像素图被过滤', () => {
    const { images, stats } = processCandidates([
      cand('https://a.com/p/a.jpg', { width: 20, height: 20, sizeKnown: true }),
      cand('https://a.com/p/b.jpg', { width: 800, height: 1, sizeKnown: true }),
      cand('https://a.com/p/c.jpg', { width: 640, height: 640, sizeKnown: true }),
    ]);
    expect(images.map((i) => i.url)).toEqual(['https://a.com/p/c.jpg']);
    expect(images[0]).toMatchObject({ width: 640, height: 640 });
    expect(stats.junk).toBe(2);
  });

  it('缩略图被还原后不再按缩略图尺寸过滤，尺寸留给结果页判断', () => {
    const { images } = processCandidates([
      cand('https://img14.360buyimg.com/n5/s54x54_jfs/t1/a.jpg', { width: 27, height: 27, sizeKnown: true }),
    ]);
    expect(images).toHaveLength(1);
    expect(images[0]).toMatchObject({ url: 'https://img14.360buyimg.com/n0/jfs/t1/a.jpg', width: 0, height: 0, restored: true });
  });

  it('width/height 属性为 0 或 1 的统计像素被过滤', () => {
    expect(processCandidates([cand('https://a.com/p/track.jpg', { attrTiny: true })]).images).toHaveLength(0);
  });

  it('重复项合并来源并保留更大的已知尺寸', () => {
    const { images } = processCandidates([
      cand('https://a.com/p/x.jpg', { width: 300, height: 300, sizeKnown: true }),
      cand('http://a.com/p/x.jpg', { source: 'srcset', width: 900, height: 900, sizeKnown: true }),
    ]);
    expect(images).toHaveLength(1);
    expect(images[0]).toMatchObject({ width: 900, height: 900, sources: ['img-src', 'srcset'] });
  });

  it('mergeResults 合并自动滚动前后两次扫描，保持首次顺序', () => {
    const first = processCandidates([cand('https://a.com/p/1.jpg'), cand('https://a.com/p/2.jpg')]);
    const second = processCandidates([cand('https://a.com/p/2.jpg'), cand('https://a.com/p/3.jpg'), cand('https://a.com/p/1.jpg')]);
    const merged = mergeResults(first, second);
    expect(merged.images.map((i) => i.url)).toEqual(['https://a.com/p/1.jpg', 'https://a.com/p/2.jpg', 'https://a.com/p/3.jpg']);
    expect(merged.images.map((i) => i.order)).toEqual([0, 1, 2]);
  });

  it('parseCssUrls 解析多层背景', () => {
    expect(parseCssUrls(`url("a.png"), linear-gradient(red, blue), url('b.jpg'), url(c.webp)`)).toEqual(['a.png', 'b.jpg', 'c.webp']);
    expect(parseCssUrls('none')).toEqual([]);
  });
});

describe('collectCandidates DOM 扫描细节', () => {
  it('跳过拾图自己的悬浮按钮，扫描同源 iframe', () => {
    const win = createWindow(
      `<!doctype html><body>
        <div id="picpick-root" style="background-image:url(https://a.com/p/widget.png)"></div>
        <img src="https://a.com/p/page.jpg">
      </body>`,
      'https://item.taobao.com/item.htm?id=1'
    );
    const frame = win.document.createElement('iframe');
    win.document.body.appendChild(frame);
    frame.contentDocument.body.innerHTML = '<img src="/desc/inner.jpg"><img data-src="//img.alicdn.com/imgextra/i1/O1CN01Frame_!!1.jpg_q50.jpg">';
    const { images } = win.PicPick.extractor.extractImages(win.document, { platformId: 'taobao' });
    expect(images.map((i) => i.url)).toEqual([
      'https://a.com/p/page.jpg',
      'https://item.taobao.com/desc/inner.jpg',
      'https://img.alicdn.com/imgextra/i1/O1CN01Frame_!!1.jpg',
    ]);
  });

  it('src 本身是 srcset 中的小图时不重复收集', () => {
    const win = createWindow(
      '<img src="https://a.com/p/s.jpg" srcset="https://a.com/p/s.jpg 1x, https://a.com/p/l.jpg 2x"><img src="https://a.com/p/other.jpg" srcset="https://a.com/p/o2.jpg 2x">',
      'https://item.jd.com/1.html'
    );
    const urls = win.PicPick.extractor.extractImages(win.document, { platformId: 'jd' }).images.map((i) => i.url);
    expect(urls).toEqual(['https://a.com/p/l.jpg', 'https://a.com/p/other.jpg', 'https://a.com/p/o2.jpg']);
  });

  it('标题回退顺序：平台选择器 → og:title → document.title', () => {
    const win = createWindow(
      '<!doctype html><html><head><title>备用标题-淘宝网</title><meta property="og:title" content="分享标题"></head><body></body></html>',
      'https://item.taobao.com/item.htm?id=1'
    );
    const { getProductTitle } = win.PicPick.extractor;
    expect(getProductTitle(win.document, 'taobao')).toBe('分享标题');
    win.document.querySelector('meta').remove();
    expect(getProductTitle(win.document, 'taobao')).toBe('备用标题');
  });
});
