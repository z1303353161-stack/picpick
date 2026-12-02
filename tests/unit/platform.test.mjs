import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { ROOT, loadPure } from '../helpers/load-scripts.mjs';

const P = loadPure(['shared/constants.js', 'shared/platform.js', 'shared/settings.js']);
const { detectProductPage, isProductPage, cleanTitle, CONTENT_MATCHES } = P.platform;
const manifest = JSON.parse(readFileSync(join(ROOT, 'extension/manifest.json'), 'utf8'));

describe('detectProductPage 详情页识别', () => {
  it.each([
    ['https://item.taobao.com/item.htm?id=600000000001', 'taobao'],
    ['http://item.taobao.com/item.htm?spm=a1z10&id=1', 'taobao'],
    ['https://detail.tmall.com/item.htm?id=1', 'tmall'],
    ['https://chaoshi.detail.tmall.com/item.htm?id=1', 'tmall'],
    ['https://item.jd.com/100000000001.html', 'jd'],
    ['https://item.jd.com/100000000001.html#crumb-wrap', 'jd'],
    ['https://item.m.jd.com/product/100000000001.html', 'jd'],
    ['https://mobile.yangkeduo.com/goods.html?goods_id=1', 'pdd'],
    ['https://mobile.yangkeduo.com/goods2.html?goods_id=1', 'pdd'],
    ['https://mobile.pinduoduo.com/goods1.html?goods_id=1', 'pdd'],
    ['https://mms.pinduoduo.com/goods/goods_detail?goods_id=1', 'pdd'],
    ['https://mms.pinduoduo.com/goods/goods_add/index?id=12345', 'pdd'],
  ])('%s → %s', (url, id) => {
    expect(detectProductPage(url)).toMatchObject({ id });
  });

  it.each([
    'https://www.taobao.com/',
    'https://s.taobao.com/search?q=耳机',
    'https://www.tmall.com/',
    'https://www.jd.com/',
    'https://item.jd.com/help.html',
    'https://search.jd.com/Search?keyword=1',
    'https://mobile.yangkeduo.com/',
    'https://mobile.yangkeduo.com/search_result.html?search_key=1',
    'https://mms.pinduoduo.com/home',
    'https://mms.pinduoduo.com/goods/goods_list',
    'https://www.baidu.com/item.htm',
    'chrome://extensions',
    'not a url',
  ])('%s 不是详情页', (url) => {
    expect(detectProductPage(url)).toBeNull();
    expect(isProductPage(url)).toBe(false);
  });

  it('返回中文平台名', () => {
    expect(detectProductPage('https://item.jd.com/1.html').name).toBe('京东');
    expect(detectProductPage('https://detail.tmall.com/item.htm?id=1').name).toBe('天猫');
  });
});

describe('cleanTitle 标题清洗', () => {
  it.each([
    ['声屿 降噪耳机 Pro 2【行情 报价 价格 评测】-京东', '声屿 降噪耳机 Pro 2'],
    ['纯棉宽松短袖T恤-淘宝网', '纯棉宽松短袖T恤'],
    ['纯棉宽松短袖T恤-tmall.com天猫', '纯棉宽松短袖T恤'],
    ['【百亿补贴】山野 手工陶瓷咖啡杯 - 拼多多', '【百亿补贴】山野 手工陶瓷咖啡杯'],
    ['  多余   空白\n换行  ', '多余 空白 换行'],
    ['', ''],
    [null, ''],
  ])('%s → %s', (input, output) => {
    expect(cleanTitle(input)).toBe(output);
  });
});

describe('与 manifest.json 保持一致', () => {
  const contentScript = manifest.content_scripts[0];

  it('内容脚本匹配范围一致', () => {
    expect([...CONTENT_MATCHES]).toEqual(contentScript.matches);
  });

  it('补注入的脚本清单与 manifest 注入顺序一致', () => {
    expect([...P.constants.CONTENT_SCRIPT_FILES]).toEqual(contentScript.js);
  });

  it('申请了需求要求的权限与 host 权限', () => {
    expect(manifest.manifest_version).toBe(3);
    expect(manifest.permissions).toEqual(expect.arrayContaining(['activeTab', 'scripting', 'downloads', 'storage']));
    for (const domain of ['taobao.com', 'tmall.com', 'alicdn.com', 'jd.com', '360buyimg.com', 'pinduoduo.com', 'yangkeduo.com', 'pddpic.com']) {
      expect(manifest.host_permissions).toContain(`*://*.${domain}/*`);
    }
  });

  it('所有内容脚本匹配的页面都在 host 权限范围内', () => {
    const hosts = manifest.host_permissions.map((p) => p.replace('*://*.', '').replace('/*', ''));
    for (const match of contentScript.matches) {
      const host = match.replace('*://', '').replace('/*', '');
      expect(hosts.some((h) => host === h || host.endsWith(`.${h}`))).toBe(true);
    }
  });
});

describe('settings.normalize 偏好设置', () => {
  const { normalize } = P.settings;
  const defaults = { ...P.constants.DEFAULT_SETTINGS };

  it('缺失项补默认值', () => {
    expect(normalize(undefined)).toEqual(defaults);
    expect(normalize({})).toEqual(defaults);
    expect(defaults.minSize).toBe(100);
  });

  it('最小尺寸取整并限制在 0~2000', () => {
    expect(normalize({ minSize: -5 }).minSize).toBe(0);
    expect(normalize({ minSize: 99999 }).minSize).toBe(2000);
    expect(normalize({ minSize: '150' }).minSize).toBe(150);
    expect(normalize({ minSize: 120.6 }).minSize).toBe(121);
    expect(normalize({ minSize: 'abc' }).minSize).toBe(100);
  });

  it('只接受布尔值与合法排序', () => {
    expect(normalize({ zip: 'yes', autoScroll: 1 })).toMatchObject({ zip: false, autoScroll: false });
    expect(normalize({ zip: true, widgetMinimized: true })).toMatchObject({ zip: true, widgetMinimized: true });
    expect(normalize({ sort: 'size-desc' }).sort).toBe('size-desc');
    expect(normalize({ sort: 'random' }).sort).toBe('page');
  });

  it('没有 chrome.storage 时 load / save 仍返回合法设置', async () => {
    expect(await P.settings.load()).toEqual(defaults);
    expect(await P.settings.save({ minSize: 300 })).toEqual({ ...defaults, minSize: 300 });
  });
});
