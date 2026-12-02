// 插件端到端测试：headless Chrome + 浏览器级请求拦截。
// 真实电商地址被映射到 tests/fixtures 中的夹具页面，图片地址被映射到 Canvas 生成的测试图片，
// 全程不访问外网；下载目录通过临时用户目录的 Preferences 指定，测试结束后清理。
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { readPngInfo, isPng } from '../../scripts/lib/png.mjs';
import { readZip } from '../helpers/zip-reader.mjs';
import {
  createImageFactory,
  fixtureHtml,
  getServiceWorker,
  hasChrome,
  launchWithExtension,
  routeRequests,
  sleep,
  waitFor,
} from './helpers/browser.mjs';
import { INTERCEPT_PATTERNS, PAGE_ROUTES, imageSpecFor } from './helpers/routes.mjs';

const JD_URL = 'https://item.jd.com/100000000001.html';
const JD_MOBILE_URL = 'https://item.m.jd.com/product/100000000005.html';
const IPHONE_UA =
  'Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.5 Mobile/15E148 Safari/604.1';
const JD_TITLE = '声屿 无线降噪蓝牙耳机 Pro 2 星空灰';

/* ---------------- 页面操作小工具 ---------------- */

// 悬浮按钮位于 Shadow DOM 中，统一通过 evaluate 访问
const widgetInfo = (page) =>
  page.evaluate(() => {
    const host = document.querySelector('#picpick-root');
    if (!host) return null;
    const root = host.shadowRoot;
    const wrap = root.querySelector('.pp');
    const rect = host.getBoundingClientRect();
    const style = getComputedStyle(host);
    return {
      text: root.querySelector('.pp-text').textContent,
      state: wrap.dataset.state,
      minimized: wrap.dataset.minimized,
      position: style.position,
      right: style.right,
      bottom: style.bottom,
      rect: { left: rect.left, right: rect.right, bottom: rect.bottom, width: rect.width },
      viewport: { width: innerWidth, height: innerHeight },
    };
  });

const clickWidget = (page, selector) =>
  page.evaluate((sel) => document.querySelector('#picpick-root').shadowRoot.querySelector(sel).click(), selector);

const text = (page, selector) => page.$eval(selector, (el) => el.textContent.trim());

async function waitForWidget(page) {
  await page.waitForSelector('#picpick-root', { timeout: 15000 });
  return widgetInfo(page);
}

describe.skipIf(!hasChrome())('拾图插件端到端（headless Chrome）', () => {
  let ctx;
  let images;
  let gallery;
  const failingImages = new Set(); // 名单内的图片返回 503，用于验证失败清单与重试

  /** 点击悬浮按钮并等待结果页打开、图片加载完成 */
  async function extractAndOpenGallery(page) {
    const target = ctx.browser.waitForTarget(
      (t) => t.type() === 'page' && t.url().startsWith(`chrome-extension://${ctx.extensionId}/gallery/gallery.html?id=`),
      { timeout: 20000 }
    );
    await clickWidget(page, '.pp-main');
    const galleryPage = await (await target).asPage();
    await galleryPage.setViewport({ width: 1366, height: 900 });
    await galleryPage.waitForFunction(() => document.querySelector('.product-title').textContent !== '正在读取提取结果…');
    await waitFor(() => galleryPage.evaluate(() => !document.querySelector('.card[data-status="loading"]')), {
      message: '结果页图片没有加载完成',
    });
    return galleryPage;
  }

  async function waitDownloadDone(page) {
    await waitFor(() => page.evaluate(() => document.getElementById('dl-panel').dataset.state === 'done'), {
      timeout: 60000,
      message: '下载没有完成',
    });
    // 等待 Chrome 把临时文件重命名为最终文件名
    await sleep(300);
    return {
      title: await text(page, '#dl-title'),
      status: await text(page, '#dl-status'),
    };
  }

  beforeAll(async () => {
    ctx = await launchWithExtension();
    images = await createImageFactory(ctx.browser);
    await routeRequests(ctx.browser, INTERCEPT_PATTERNS, async (url) => {
      if (PAGE_ROUTES[url]) return fixtureHtml(PAGE_ROUTES[url]);
      const name = url.split('?')[0].split('/').pop();
      if (failingImages.has(name)) return { status: 503, contentType: 'text/plain', body: Buffer.from('unavailable') };
      const spec = imageSpecFor(url);
      return spec ? images.make(spec) : null;
    });
  });

  afterAll(async () => {
    await ctx?.cleanup();
  });

  it('非详情页不显示按钮（站点首页、京东帮助页）', async () => {
    const page = await ctx.browser.newPage();
    for (const url of ['https://www.jd.com/', 'https://item.jd.com/help.html']) {
      await page.goto(url);
      await sleep(1500);
      expect(await page.$('#picpick-root'), url).toBeNull();
    }
    await page.close();
  });

  it('京东详情页右下角出现「获取图片」悬浮按钮', async () => {
    const page = await ctx.browser.newPage();
    await page.setViewport({ width: 1280, height: 800 });
    await page.goto(JD_URL);
    const info = await waitForWidget(page);
    expect(info).toMatchObject({ text: '获取图片', state: 'idle', minimized: 'false', position: 'fixed', right: '20px', bottom: '88px' });
    expect(info.rect.left).toBeGreaterThan(info.viewport.width / 2);
    expect(info.rect.right).toBeLessThanOrEqual(info.viewport.width);
    expect(info.rect.bottom).toBeLessThanOrEqual(info.viewport.height);
    await page.close();
  });

  it('淘宝、拼多多详情页同样注入按钮', async () => {
    const page = await ctx.browser.newPage();
    for (const url of ['https://item.taobao.com/item.htm?id=600000000001', 'https://mobile.yangkeduo.com/goods.html?goods_id=100000000001']) {
      await page.goto(url);
      expect((await waitForWidget(page)).text, url).toBe('获取图片');
    }
    await page.close();
  });

  it('最小化后刷新页面仍保持最小化，展开后恢复', async () => {
    const page = await ctx.browser.newPage();
    await page.goto(JD_URL);
    await waitForWidget(page);
    await clickWidget(page, '.pp-more');
    await clickWidget(page, '.pp-minimize');
    expect((await widgetInfo(page)).minimized).toBe('true');
    await sleep(300); // 等待偏好写入 chrome.storage.local
    await page.reload();
    await waitForWidget(page);
    await waitFor(async () => (await widgetInfo(page)).minimized === 'true', { message: '刷新后没有保持最小化' });
    await clickWidget(page, '.pp-mini');
    await sleep(300);
    await page.reload();
    await waitForWidget(page);
    await sleep(500);
    expect((await widgetInfo(page)).minimized).toBe('false');
    await page.close();
  });

  it('点击后在新标签页打开结果页：标题、来源、默认全选、过滤小图', async () => {
    const page = await ctx.browser.newPage();
    await page.goto(JD_URL);
    await waitForWidget(page);
    gallery = await extractAndOpenGallery(page);

    expect(await text(gallery, '#product-title')).toBe(JD_TITLE);
    expect(await text(gallery, '#platform-chip')).toBe('京东');
    expect(await gallery.$eval('#product-link', (a) => a.href)).toBe(JD_URL);
    expect(await gallery.$$eval('.card', (els) => els.length)).toBe(20);
    // 90×90 的晒单图被默认的 100×100 阈值隐藏
    expect(await gallery.$$eval('.card:not([hidden])', (els) => els.length)).toBe(19);
    expect(await text(gallery, '#selection-count')).toBe('已选 19 / 19 张');
    expect(await text(gallery, '#btn-download')).toBe('下载选中 19 张');
    expect(await text(gallery, '#min-size-hint')).toContain('已隐藏 1 张小图');
    expect((await widgetInfo(page)).text).toBe('已找到 20 张');
    await page.close();
  });

  it('结果页的格式筛选、最小尺寸、尺寸排序与全选 / 反选 / 清空', async () => {
    const visibleCount = () => gallery.$$eval('.card:not([hidden])', (els) => els.length);
    const setRange = (value) =>
      gallery.evaluate((v) => {
        const input = document.getElementById('min-size');
        input.value = String(v);
        input.dispatchEvent(new Event('input', { bubbles: true }));
        input.dispatchEvent(new Event('change', { bubbles: true }));
      }, value);

    await gallery.click('.format-chip[data-format="png"]');
    expect(await visibleCount()).toBe(17);
    await gallery.click('.format-chip[data-format="png"]');
    expect(await visibleCount()).toBe(19);

    await setRange(0);
    expect(await visibleCount()).toBe(20);
    await setRange(100);
    expect(await visibleCount()).toBe(19);

    await gallery.click('input[name="sort"][value="size-desc"]');
    expect(await gallery.$eval('.card:not([hidden]) .card-size', (el) => el.textContent)).toBe('1200 × 800');
    await gallery.click('input[name="sort"][value="page"]');
    expect(await gallery.$eval('.card:not([hidden]) .card-format', (el) => el.textContent)).toBe('JPG');

    await gallery.click('#btn-clear');
    expect(await text(gallery, '#selection-count')).toBe('已选 0 / 19 张');
    expect(await gallery.$eval('#btn-download', (b) => b.disabled)).toBe(true);
    await gallery.click('#btn-select-all');
    expect(await text(gallery, '#selection-count')).toBe('已选 19 / 19 张');
    await gallery.click('#btn-invert');
    expect(await text(gallery, '#selection-count')).toBe('已选 0 / 19 张');
    await gallery.click('.card:not([hidden]) .card-check input');
    expect(await text(gallery, '#selection-count')).toBe('已选 1 / 19 张');
    await gallery.click('#btn-select-all');
  });

  it('灯箱预览：左右切换与 Esc 关闭', async () => {
    await gallery.click('.card:not([hidden]) .card-media');
    await gallery.waitForSelector('#lightbox:not([hidden])');
    expect(await text(gallery, '#lb-counter')).toBe('1 / 19');
    expect(await text(gallery, '#lb-url')).toBe('https://img14.360buyimg.com/n0/jfs/t1/100001/1/1001/200000/abcdef0000000001.jpg');
    await gallery.keyboard.press('ArrowRight');
    expect(await text(gallery, '#lb-counter')).toBe('2 / 19');
    await gallery.keyboard.press('ArrowLeft');
    await gallery.keyboard.press('ArrowLeft');
    expect(await text(gallery, '#lb-counter')).toBe('19 / 19');
    await gallery.click('#lb-next');
    expect(await text(gallery, '#lb-counter')).toBe('1 / 19');
    await gallery.keyboard.press('Escape');
    expect(await gallery.$eval('#lightbox', (el) => el.hidden)).toBe(true);
  });

  it('复制全部链接与单张链接', async () => {
    const origin = `chrome-extension://${ctx.extensionId}`;
    await ctx.browser.defaultBrowserContext().overridePermissions(origin, ['clipboard-read', 'clipboard-write', 'clipboard-sanitized-write']);
    await gallery.bringToFront();
    await gallery.click('#btn-copy-all');
    await gallery.waitForFunction(() => document.getElementById('toast').textContent === '已复制 19 条图片链接');
    const all = await gallery.evaluate(() => navigator.clipboard.readText());
    expect(all.split('\n')).toHaveLength(19);
    expect(all.split('\n')[0]).toBe('https://img14.360buyimg.com/n0/jfs/t1/100001/1/1001/200000/abcdef0000000001.jpg');

    await gallery.click('.card:not([hidden]) .card-copy');
    await gallery.waitForFunction(() => document.getElementById('toast').textContent === '已复制图片链接');
    expect(await gallery.evaluate(() => navigator.clipboard.readText())).toBe(all.split('\n')[0]);
  });

  it('下载选中：统一转为 PNG，保存到以商品标题命名的文件夹，商品图_001.png 起编号', async () => {
    await gallery.click('#btn-download');
    const result = await waitDownloadDone(gallery);
    expect(result.title).toBe('下载完成');
    expect(result.status).toBe(`已保存 19 张 PNG 到「${JD_TITLE}」文件夹。`);

    const folder = join(ctx.downloadDir, JD_TITLE);
    const names = readdirSync(folder).sort();
    expect(names).toEqual(Array.from({ length: 19 }, (_, i) => `商品图_${String(i + 1).padStart(3, '0')}.png`));
    for (const name of names) expect(isPng(readFileSync(join(folder, name))), name).toBe(true);

    // JPEG 主图 → PNG；WEBP 场景图 → PNG；原本是 PNG 的图片原样保存（字节完全一致）
    expect(readPngInfo(readFileSync(join(folder, '商品图_001.png')))).toMatchObject({ width: 800, height: 800 });
    expect(readPngInfo(readFileSync(join(folder, '商品图_018.png')))).toMatchObject({ width: 1200, height: 800 });
    expect(readPngInfo(readFileSync(join(folder, '商品图_013.png')))).toMatchObject({ width: 750, height: 1000 });
    const originalPng = await images.make(imageSpecFor('https://img12.360buyimg.com/n0/jfs/t1/abcdef0000000004.png'));
    expect(readFileSync(join(folder, '商品图_004.png')).equals(originalPng.body)).toBe(true);
  });

  it('失败的图片列入清单，修复后可一键重试', async () => {
    await gallery.click('#dl-close'); // 先收起上一次的下载面板，避免遮挡卡片
    await gallery.click('#opt-folder'); // 关闭子文件夹，直接保存到下载目录根部
    await gallery.click('#btn-clear');
    const checks = await gallery.$$('.card:not([hidden]) .card-check input');
    for (const index of [7, 8, 9]) await checks[index].click(); // 详情 1、2、3
    expect(await text(gallery, '#selection-count')).toBe('已选 3 / 19 张');

    failingImages.add('detail000000002.jpg');
    await gallery.click('#btn-download');
    const first = await waitDownloadDone(gallery);
    expect(first.title).toBe('部分图片下载失败');
    expect(first.status).toContain('成功 2 张，失败 1 张');
    const failures = await gallery.$$eval('#dl-failures li', (lis) => lis.map((li) => li.textContent));
    expect(failures).toHaveLength(1);
    expect(failures[0]).toContain('商品图_002.png');
    expect(failures[0]).toContain('503');
    expect(existsSync(join(ctx.downloadDir, '商品图_001.png'))).toBe(true);
    expect(existsSync(join(ctx.downloadDir, '商品图_003.png'))).toBe(true);
    expect(existsSync(join(ctx.downloadDir, '商品图_002.png'))).toBe(false);

    failingImages.clear();
    await gallery.click('#dl-retry');
    const retry = await waitDownloadDone(gallery);
    expect(retry.title).toBe('下载完成');
    expect(readPngInfo(readFileSync(join(ctx.downloadDir, '商品图_002.png')))).toMatchObject({ width: 750, height: 1000 });
  });

  it('打包为 ZIP：一个以商品标题命名的压缩包，内含文件夹与全部 PNG', async () => {
    await gallery.click('#dl-close');
    await gallery.click('#opt-folder');
    await gallery.click('#opt-zip');
    await gallery.click('#btn-select-all');
    await gallery.click('#btn-download');
    const result = await waitDownloadDone(gallery);
    expect(result.title).toBe('下载完成');
    expect(result.status).toBe(`已保存「${JD_TITLE}.zip」，共 19 张 PNG。`);

    const entries = readZip(readFileSync(join(ctx.downloadDir, `${JD_TITLE}.zip`)));
    expect(entries.map((e) => e.name)).toEqual(
      Array.from({ length: 19 }, (_, i) => `${JD_TITLE}/商品图_${String(i + 1).padStart(3, '0')}.png`)
    );
    expect(entries.every((e) => e.method === 0 && (e.flags & 0x0800) !== 0)).toBe(true);
    expect(entries.every((e) => isPng(e.data))).toBe(true);
    expect(readPngInfo(entries[17].data)).toMatchObject({ width: 1200, height: 800 });

    // 任务全部结束后 offscreen 文档被关闭，不常驻后台
    const worker = await getServiceWorker(ctx.browser, ctx.extensionId);
    await waitFor(
      () => worker.evaluate(async () => (await chrome.runtime.getContexts({ contextTypes: ['OFFSCREEN_DOCUMENT'] })).length === 0),
      { message: 'offscreen 文档没有在任务结束后关闭' }
    );
    // 恢复默认设置，避免影响后续用例
    await gallery.click('#opt-zip');
    await gallery.close();
  });

  it('没有商品图时结果页显示空状态；结果失效时给出提示', async () => {
    const page = await ctx.browser.newPage();
    await page.goto('https://item.jd.com/100000000002.html');
    await waitForWidget(page);
    const emptyGallery = await extractAndOpenGallery(page);
    expect(await emptyGallery.$eval('#empty', (el) => el.hidden)).toBe(false);
    expect(await text(emptyGallery, '#empty-title')).toBe('这个页面没有找到商品图片');
    expect(await text(emptyGallery, '#empty-actions')).toBe('回到商品页');
    expect((await widgetInfo(page)).text).toBe('未找到图片');
    await emptyGallery.goto(`chrome-extension://${ctx.extensionId}/gallery/gallery.html?id=missing`);
    await emptyGallery.waitForFunction(() => document.getElementById('empty-title').textContent === '提取结果已失效');
    expect(await emptyGallery.$eval('.toolbar', (el) => el.hidden)).toBe(true);
    await emptyGallery.close();
    await page.close();
  });

  it('京东移动版：按显示尺寸过滤站点素材，从页面数据补充主图，同一 jfs 的不同尺寸合并', async () => {
    const page = await ctx.browser.newPage();
    await page.setUserAgent(IPHONE_UA);
    await page.setViewport({ width: 430, height: 820, isMobile: true, hasTouch: true, deviceScaleFactor: 2 });
    await page.goto(JD_MOBILE_URL);
    await waitForWidget(page);
    const mobileGallery = await extractAndOpenGallery(page);
    await mobileGallery.setViewport({ width: 430, height: 820 });

    const urls = await mobileGallery.$$eval('.card .card-media img', (imgs) => imgs.map((img) => img.src));
    expect(urls).toEqual(
      expect.arrayContaining([
        'https://m.360buyimg.com/mobilecms/jfs/t1/228330/2/37905/152172/67b7dff8F14695e2b/da9ac498e410fba2.jpg',
        'https://m.360buyimg.com/mobilecms/jfs/t3310/143/1379472768/437459/d9d8bd99/582435faN7c9dd621.jpg',
        'https://m.360buyimg.com/mobilecms/jfs/t1/124611/7/14734/182164/5f8668bcEbb6c2128/b952ef43a6afd2ba.jpg',
        'https://jvod.300hu.com/img/2020/39649793/1/img2.jpg',
      ])
    );
    // 站点素材一张都不能出现：弹层、自营标签、排行榜、店铺 logo、播放按钮、骨架屏、页面图标
    const joined = urls.join('\n');
    for (const fragment of ['storage.360buyimg.com', 'jstatic.3.cn', '/rank/', 'popshop', '/img/jfs', 'jdphoto', 'data:image']) {
      expect(joined).not.toContain(fragment);
    }
    // 页面数据中的主图（s750 / s1265 与 n4 版本）被合并为一张；显示 32×32 的通用素材按图标过滤
    expect(urls).toHaveLength(6);
    expect(joined).not.toContain('unknownzone/big-chip.png');

    expect(await mobileGallery.$$eval('.card:not([hidden])', (els) => els.length)).toBe(6);
    expect(await mobileGallery.$eval('.card:not([hidden]) .card-size', (el) => el.textContent)).toBe('1265 × 1265');

    // 提取结果：3 张主图 + 视频封面 + 隐藏横幅 + 普通图片；主图来源包含 back_src 与页面脚本数据
    const worker = await getServiceWorker(ctx.browser, ctx.extensionId);
    const record = await worker.evaluate(async (pageUrl) => {
      const all = await chrome.storage.session.get(null);
      return Object.values(all).find((v) => v && v.pageUrl === pageUrl) || null;
    }, JD_MOBILE_URL);
    expect(record.images).toHaveLength(6);
    expect(record.images.slice(0, 3).every((img) => img.restored)).toBe(true);
    expect(record.images[0].sources).toEqual(expect.arrayContaining(['img-src', 'background', 'lazy:back_src', 'script']));
    expect(record.stats.junk).toBeGreaterThanOrEqual(10);
    expect(record.title).toBe('深入理解计算机系统（原书第3版）');

    // 把最小尺寸调到 0 也不会多出被过滤的素材
    const setRange = (value) =>
      mobileGallery.evaluate((v) => {
        const input = document.getElementById('min-size');
        input.value = String(v);
        input.dispatchEvent(new Event('input', { bubbles: true }));
        input.dispatchEvent(new Event('change', { bubbles: true }));
      }, value);
    await setRange(0);
    expect(await mobileGallery.$$eval('.card', (els) => els.length)).toBe(6);
    expect(await mobileGallery.$$eval('.card:not([hidden])', (els) => els.length)).toBe(6);
    await setRange(100);
    await mobileGallery.close();
    await page.close();
  });

  it('开启自动滚动后能找到滚动才加载的详情图，并恢复滚动位置', async () => {
    const page = await ctx.browser.newPage();
    await page.setViewport({ width: 1280, height: 800 });
    await page.goto('https://item.jd.com/100000000003.html');
    await waitForWidget(page);

    const before = await extractAndOpenGallery(page);
    expect(await before.$$eval('.card', (els) => els.length)).toBe(1);
    await before.close();

    await clickWidget(page, '.pp-more');
    await clickWidget(page, '.pp-switch');
    await clickWidget(page, '.pp-more');
    const after = await extractAndOpenGallery(page);
    const urls = await after.$$eval('.card .card-media img', (imgs) => imgs.map((img) => img.src));
    expect(urls).toHaveLength(3);
    expect(urls[1]).toContain('detail000000001.jpg');
    expect(await text(after, '#product-stats')).toContain('本次已自动滚动加载整页');
    expect(await page.evaluate(() => window.scrollY)).toBe(0);
    await after.close();
    await page.close();
  });
});
