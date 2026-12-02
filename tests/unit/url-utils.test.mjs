import { describe, expect, it } from 'vitest';
import { loadPure } from '../helpers/load-scripts.mjs';

const { urlUtils: U } = loadPure(['shared/url-utils.js']);

describe('toAbsoluteUrl 地址补全', () => {
  const base = 'https://item.jd.com/100000000001.html';

  it('补全协议相对路径与各种相对路径', () => {
    expect(U.toAbsoluteUrl('//img.alicdn.com/a.jpg', base)).toBe('https://img.alicdn.com/a.jpg');
    expect(U.toAbsoluteUrl('/images/a.jpg', base)).toBe('https://item.jd.com/images/a.jpg');
    expect(U.toAbsoluteUrl('images/a.jpg', base)).toBe('https://item.jd.com/images/a.jpg');
    expect(U.toAbsoluteUrl('./static/a.jpg', 'https://mobile.yangkeduo.com/goods.html?goods_id=1')).toBe(
      'https://mobile.yangkeduo.com/static/a.jpg'
    );
    expect(U.toAbsoluteUrl('../b.png', 'https://a.com/x/y/z.html')).toBe('https://a.com/x/b.png');
  });

  it('去掉 hash、去掉首尾引号与空白', () => {
    expect(U.toAbsoluteUrl('  "https://x.com/a.jpg#frag"  ', base)).toBe('https://x.com/a.jpg');
  });

  it('拒绝无效值与非图片协议', () => {
    for (const bad of ['', '#', 'done', 'javascript:alert(1)', 'about:blank', 'blob:https://a.com/1', null, 123]) {
      expect(U.toAbsoluteUrl(bad, base)).toBeNull();
    }
  });

  it('data URL 只保留位图', () => {
    expect(U.toAbsoluteUrl('data:image/png;base64,AAAA', base)).toBe('data:image/png;base64,AAAA');
    expect(U.toAbsoluteUrl('data:image/svg+xml;base64,AAAA', base)).toBeNull();
    expect(U.toAbsoluteUrl('data:text/html,<b>x</b>', base)).toBeNull();
  });

  it('京东 data-url 中的 jfs 片段映射到图片域名', () => {
    expect(U.toAbsoluteUrl('jfs/t1/1/2/3/a.jpg', base, 'jd')).toBe('https://img14.360buyimg.com/n0/jfs/t1/1/2/3/a.jpg');
    expect(U.toAbsoluteUrl('jfs/t1/1/2/3/a.jpg', base)).toBe('https://item.jd.com/jfs/t1/1/2/3/a.jpg');
  });

  it('looksLikeImageUrl 区分地址与状态值', () => {
    expect(U.looksLikeImageUrl('done')).toBe(false);
    expect(U.looksLikeImageUrl('getimg?id=1')).toBe(false);
    expect(U.looksLikeImageUrl('//a.com/b')).toBe(true);
    expect(U.looksLikeImageUrl('jfs/t1/a.jpg')).toBe(true);
    expect(U.looksLikeImageUrl('images/a.webp')).toBe(true);
  });
});

describe('srcset 解析', () => {
  it('按宽度描述符取最大', () => {
    expect(U.pickLargestFromSrcset('a.jpg 400w, b.jpg 1200w, c.jpg 800w')).toBe('b.jpg');
  });

  it('按像素密度取最大，与书写顺序无关', () => {
    expect(U.pickLargestFromSrcset('a.jpg 1x, b.jpg 2x')).toBe('b.jpg');
    expect(U.pickLargestFromSrcset('a.jpg 3x, b.jpg 1.5x')).toBe('a.jpg');
  });

  it('处理单个地址、空值和多余空白', () => {
    expect(U.pickLargestFromSrcset('single.jpg')).toBe('single.jpg');
    expect(U.pickLargestFromSrcset('')).toBeNull();
    expect(U.pickLargestFromSrcset(null)).toBeNull();
    expect(U.pickLargestFromSrcset('  a.jpg   100w  ,  b.jpg 50w ')).toBe('a.jpg');
  });

  it('地址中自带逗号（data URL）时仍能正确切分', () => {
    const list = U.parseSrcset('data:image/png;base64,AAA= 1x, https://a.com/b.png 2x');
    expect(list).toEqual([
      { url: 'data:image/png;base64,AAA=', w: 0, x: 1 },
      { url: 'https://a.com/b.png', w: 0, x: 2 },
    ]);
  });
});

describe('restoreOriginalUrl 缩略图还原', () => {
  it('淘宝 / 天猫 alicdn 后缀', () => {
    const origin = 'https://img.alicdn.com/imgextra/i1/2200/O1CN01x_!!2200.jpg';
    expect(U.restoreOriginalUrl(`${origin}_50x50.jpg`)).toBe(origin);
    expect(U.restoreOriginalUrl(`${origin}_q50.jpg_.webp`)).toBe(origin);
    expect(U.restoreOriginalUrl(`${origin}_460x460q90.jpg?foo=bar`)).toBe(origin);
    expect(U.restoreOriginalUrl(origin)).toBe(origin);
    expect(U.restoreOriginalUrl('https://img.alicdn.com/imgextra/i2/O1CN01y_!!0.png_.webp')).toBe(
      'https://img.alicdn.com/imgextra/i2/O1CN01y_!!0.png'
    );
    expect(U.restoreOriginalUrl('http://gw.alicdn.com/bao/uploaded/i4/TB1x.jpg_80x80.jpg')).toBe(
      'https://gw.alicdn.com/bao/uploaded/i4/TB1x.jpg'
    );
  });

  it('京东 360buyimg 尺寸目录与前后缀', () => {
    expect(U.restoreOriginalUrl('https://img14.360buyimg.com/n5/s54x54_jfs/t1/a/b.jpg')).toBe(
      'https://img14.360buyimg.com/n0/jfs/t1/a/b.jpg'
    );
    expect(U.restoreOriginalUrl('https://img14.360buyimg.com/n1/s450x450_jfs/t1/a/b.jpg')).toBe(
      'https://img14.360buyimg.com/n0/jfs/t1/a/b.jpg'
    );
    expect(U.restoreOriginalUrl('https://img30.360buyimg.com/sku/jfs/t1/x.jpg.avif')).toBe(
      'https://img30.360buyimg.com/sku/jfs/t1/x.jpg'
    );
    expect(U.restoreOriginalUrl('https://img30.360buyimg.com/sku/jfs/t1/x.jpg!q70.dpg.webp')).toBe(
      'https://img30.360buyimg.com/sku/jfs/t1/x.jpg'
    );
    expect(U.restoreOriginalUrl('https://m.360buyimg.com/mobilecms/s750x750_jfs/t1/x.jpg!q80.dpg.webp')).toBe(
      'https://m.360buyimg.com/mobilecms/jfs/t1/x.jpg'
    );
    expect(U.restoreOriginalUrl('https://img10.360buyimg.com/pop/jfs/t1/x.png!cc_100x100.png')).toBe(
      'https://img10.360buyimg.com/pop/jfs/t1/x.png'
    );
    expect(U.restoreOriginalUrl('http://img14.360buyimg.com/n0/jfs/a.jpg')).toBe('https://img14.360buyimg.com/n0/jfs/a.jpg');
  });

  it('拼多多去掉实时处理参数', () => {
    expect(U.restoreOriginalUrl('https://img.pddpic.com/mms/a.jpeg?imageView2/2/w/300/q/70/format/webp')).toBe(
      'https://img.pddpic.com/mms/a.jpeg'
    );
    expect(U.restoreOriginalUrl('https://t00img.yangkeduo.com/goods/images/a.jpeg?imageMogr2/thumbnail/400x')).toBe(
      'https://t00img.yangkeduo.com/goods/images/a.jpeg'
    );
    // 页面所在域名（非图片子域）的地址不做处理
    expect(U.restoreOriginalUrl('https://mobile.yangkeduo.com/static/a.jpg?v=1')).toBe(
      'https://mobile.yangkeduo.com/static/a.jpg?v=1'
    );
  });

  it('其他站点只去掉常见云存储处理参数，保留其余参数', () => {
    expect(U.restoreOriginalUrl('https://cdn.example.com/a.jpg?x-oss-process=image/resize,w_100&v=2')).toBe(
      'https://cdn.example.com/a.jpg?v=2'
    );
    expect(U.restoreOriginalUrl('https://cdn.example.com/a.jpg?imageView2/1/w/100')).toBe('https://cdn.example.com/a.jpg');
    expect(U.restoreOriginalUrl('data:image/png;base64,AAAA')).toBe('data:image/png;base64,AAAA');
  });
});

describe('dedupeKey 去重', () => {
  it('alicdn 不同子域、分片与目录下的同一文件视为同一张', () => {
    expect(U.dedupeKey('https://img.alicdn.com/imgextra/i1/2200/O1CN01abc_!!2200.jpg')).toBe(
      U.dedupeKey('https://gw.alicdn.com/bao/uploaded/i4/2200/O1CN01abc_!!2200.jpg')
    );
  });

  it('京东不同图片服务器与处理入口下的同一 jfs 文件视为同一张', () => {
    expect(U.dedupeKey('https://img10.360buyimg.com/n0/jfs/t1/a.jpg')).toBe(
      U.dedupeKey('https://img14.360buyimg.com/imgzone/jfs/t1/a.jpg')
    );
  });

  it('拼多多分片域名归一，协议不影响结果', () => {
    expect(U.dedupeKey('https://t00img.yangkeduo.com/goods/a.jpeg')).toBe(
      U.dedupeKey('https://t16img.yangkeduo.com/goods/a.jpeg')
    );
    expect(U.dedupeKey('http://example.com/a.jpg')).toBe(U.dedupeKey('https://example.com/a.jpg'));
  });

  it('不同图片得到不同 key', () => {
    expect(U.dedupeKey('https://example.com/a.jpg')).not.toBe(U.dedupeKey('https://example.com/b.jpg'));
    expect(U.dedupeKey('data:image/png;base64,AAAA')).toBe(U.dedupeKey('data:image/png;base64,AAAA'));
    expect(U.dedupeKey('data:image/png;base64,AAAA')).not.toBe(U.dedupeKey('data:image/png;base64,BBBB'));
  });
});

describe('inferFormat 格式推断', () => {
  it.each([
    ['https://a.com/x.jpg', 'jpg'],
    ['https://a.com/x.JPEG', 'jpg'],
    ['https://a.com/x.jfif', 'jpg'],
    ['https://a.com/x.png?v=1', 'png'],
    ['https://a.com/x.webp', 'webp'],
    ['https://a.com/x.gif', 'gif'],
    ['https://a.com/x.avif', 'avif'],
    ['https://a.com/x.bmp', 'bmp'],
    ['https://a.com/x.heic', 'other'],
    ['https://a.com/getimg', 'other'],
    ['data:image/webp;base64,AAAA', 'webp'],
  ])('%s → %s', (url, format) => {
    expect(U.inferFormat(url)).toBe(format);
  });
});

describe('junkReason 图标、logo、占位图识别', () => {
  it.each([
    ['https://a.com/static/icons/arrow.svg', 'svg'],
    ['data:image/svg+xml;base64,AAAA', 'svg'],
    ['https://a.com/favicon.ico', 'icon'],
    ['https://g.alicdn.com/s.gif', 'ui-asset'],
    ['https://misc.360buyimg.com/lib/img/e/blank.gif', 'ui-asset'],
    ['https://img.alicdn.com/imgextra/i1/placeholder.png', 'placeholder'],
    ['https://a.com/images/loading.gif', 'placeholder'],
    ['https://a.com/1x1.gif', 'placeholder'],
    ['https://a.com/img/icon_cart.png', 'icon'],
    ['https://a.com/logo.png', 'icon'],
    ['https://a.com/sprites/a.png', 'icon'],
    ['https://storage.360buyimg.com/i.imageUpload/avatar_01.png', 'ui-asset'],
    ['https://a.com/user/avatar_01.png', 'icon'],
    ['data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7', 'inline'],
    // 站点素材：京东前端静态资源域名与图片服务的素材目录
    ['https://storage.360buyimg.com/unionfe/mkt/prod/yinliu/img/joy.png', 'ui-asset'],
    ['https://storage.360buyimg.com/jxfe/ppms/c/2024/a.png', 'ui-asset'],
    ['https://jstatic.3.cn/static/info_v1.png?__inline', 'ui-asset'],
    ['https://m.360buyimg.com/rank/jfs/t1/206038/6/a.png/', 'ui-asset'],
    ['https://img30.360buyimg.com/popshop/jfs/t1/4619/12/a.jpg', 'ui-asset'],
    ['https://img12.360buyimg.com/img/jfs/t1/1/a.png', 'ui-asset'],
    ['https://img30.360buyimg.com/jdphoto/s300x225_jfs/t1/1/a.png', 'ui-asset'],
    ['https://m.360buyimg.com/babel/jfs/t1/1/a.png', 'ui-asset'],
    // 淘宝的 tfs / tps 设计素材与文件名里的 -tps- 尺寸约定
    ['https://img.alicdn.com/tfs/TB1QZN5CYj1gK0jSZFu-24-24.png', 'ui-asset'],
    ['https://img.alicdn.com/imgextra/i1/O1CN01x-2-tps-48-48.png', 'ui-asset'],
    ['https://funimg.pddpic.com/mobile_piggy/icon_guarantee.png', 'ui-asset'],
  ])('%s → %s', (url, reason) => {
    expect(U.junkReason(url)).toBe(reason);
  });

  it('正常商品图不被误判（随机文件名里出现 logo 等字母也不算）', () => {
    for (const url of [
      'https://img.alicdn.com/imgextra/i1/2200/O1CN01Logo1xyz_!!2200.jpg',
      'https://img14.360buyimg.com/n0/jfs/t1/100001/1/1001/200000/abcdef0000000001.jpg',
      'https://m.360buyimg.com/mobilecms/jfs/t1/228330/2/37905/152172/67b7dff8F14695e2b/da9ac498e410fba2.jpg',
      'https://img.pddpic.com/mms-material-img/2024-05-01/sku-cream-01.jpeg',
      'https://jvod.300hu.com/vod/product/0/aa8f9/jfs.mp4.jpg',
    ]) {
      expect(U.junkReason(url)).toBe('');
    }
    // 电商平台的商品图都在 CDN 上，data: 内联图片一律视为占位 / 遮罩，不论大小
    expect(U.junkReason(`data:image/jpeg;base64,${'A'.repeat(3000)}`)).toBe('inline');
  });

  it('从界面素材文件名中读取尺寸提示', () => {
    expect(U.sizeHintFromUrl('https://img.alicdn.com/tfs/TB1QZN-24-24.png')).toEqual({ width: 24, height: 24 });
    expect(U.sizeHintFromUrl('https://img.alicdn.com/imgextra/a.jpg')).toBeNull();
  });
});
