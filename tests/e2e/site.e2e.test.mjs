// 官网检查：headless Chrome 在 1440 / 768 / 375（另加 320）宽度截图并断言无横向滚动；
// 同时用本地静态服务器模拟 GitHub Pages 的子路径部署，确认所有资源都是相对路径、没有 404。
import { createReadStream, existsSync, mkdirSync, readFileSync, statSync } from 'node:fs';
import { createServer } from 'node:http';
import { extname, join, normalize } from 'node:path';
import { pathToFileURL } from 'node:url';
import puppeteer from 'puppeteer-core';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { readZip } from '../helpers/zip-reader.mjs';
import { CHROME_PATH, ROOT, hasChrome, sleep } from './helpers/browser.mjs';

const DOCS = join(ROOT, 'docs');
const SCREENSHOT_DIR = join(ROOT, 'tests/screenshots');
const SUBPATH = '/day3-picpick/';
const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.zip': 'application/zip',
};

/** 极简静态服务器：只在 /day3-picpick/ 子路径下提供 docs/，模拟 https://<用户名>.github.io/day3-picpick/ */
function startSubpathServer() {
  const server = createServer((req, res) => {
    const pathname = decodeURIComponent(new URL(req.url, 'http://localhost').pathname);
    if (!pathname.startsWith(SUBPATH)) {
      res.writeHead(404).end('not found');
      return;
    }
    let file = normalize(join(DOCS, pathname.slice(SUBPATH.length)));
    if (!file.startsWith(DOCS)) {
      res.writeHead(403).end();
      return;
    }
    if (existsSync(file) && statSync(file).isDirectory()) file = join(file, 'index.html');
    if (!existsSync(file)) {
      res.writeHead(404).end('not found');
      return;
    }
    res.writeHead(200, { 'Content-Type': TYPES[extname(file)] || 'application/octet-stream' });
    createReadStream(file).pipe(res);
  });
  return new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve(server)));
}

/** 逐屏滚动到底部，触发所有“进入视口淡入”，再回到顶部（避免吸顶元素出现在截图中间） */
async function revealAll(page) {
  const height = await page.evaluate(() => document.documentElement.scrollHeight);
  const step = await page.evaluate(() => Math.round(innerHeight * 0.6));
  for (let y = 0; y <= height; y += step) {
    await page.evaluate((top) => window.scrollTo(0, top), y);
    await sleep(80);
  }
  await sleep(800);
  await page.evaluate(() => window.scrollTo(0, 0));
  await sleep(300);
}

const overflow = (page) =>
  page.evaluate(() => ({ scrollWidth: document.documentElement.scrollWidth, innerWidth: window.innerWidth }));

describe.skipIf(!hasChrome())('官网 docs/（headless Chrome）', () => {
  let browser;
  let server;
  const fileUrl = pathToFileURL(join(DOCS, 'index.html')).href;

  beforeAll(async () => {
    mkdirSync(SCREENSHOT_DIR, { recursive: true });
    browser = await puppeteer.launch({ executablePath: CHROME_PATH, headless: true, args: ['--no-first-run'] });
    server = await startSubpathServer();
  });

  afterAll(async () => {
    await browser?.close();
    await new Promise((resolve) => (server ? server.close(resolve) : resolve()));
  });

  it.each([
    [1440, 900],
    [768, 1024],
    [375, 812],
    [320, 640],
  ])('%ipx 宽度无横向滚动并截图', async (width, height) => {
    const page = await browser.newPage();
    await page.setViewport({ width, height });
    await page.goto(fileUrl, { waitUntil: 'load' });
    await sleep(1800); // 等 Hero 示意图的入场动画播完
    await revealAll(page);
    const { scrollWidth, innerWidth } = await overflow(page);
    expect(scrollWidth, `${width}px 出现横向滚动`).toBeLessThanOrEqual(innerWidth);
    const hidden = await page.$$eval('.reveal:not(.is-visible)', (els) => els.length);
    expect(hidden).toBe(0);
    await page.screenshot({ path: join(SCREENSHOT_DIR, `site-${width}.png`), fullPage: true });
    await page.close();
  });

  it('手机宽度下汉堡菜单可展开、不溢出，点击链接后收起并跳转', async () => {
    const page = await browser.newPage();
    await page.setViewport({ width: 375, height: 812 });
    await page.goto(fileUrl);
    expect(await page.$eval('#nav-menu', (el) => getComputedStyle(el).display)).toBe('none');
    await page.click('.nav-toggle');
    expect(await page.$eval('.nav-toggle', (el) => el.getAttribute('aria-expanded'))).toBe('true');
    expect(await page.$eval('#nav-menu', (el) => getComputedStyle(el).display)).toBe('flex');
    const { scrollWidth, innerWidth } = await overflow(page);
    expect(scrollWidth).toBeLessThanOrEqual(innerWidth);
    await page.click('#nav-menu a[href="#install"]');
    expect(await page.$eval('.nav-toggle', (el) => el.getAttribute('aria-expanded'))).toBe('false');
    await page.waitForFunction(() => location.hash === '#install');
    await page.close();
  });

  it('滚动时导航高亮当前区块', async () => {
    const page = await browser.newPage();
    await page.setViewport({ width: 1440, height: 900 });
    await page.emulateMediaFeatures([{ name: 'prefers-reduced-motion', value: 'reduce' }]);
    await page.goto(fileUrl);
    const active = () => page.$$eval('.nav-link.is-active', (els) => els.map((el) => el.textContent));
    expect(await active()).toEqual([]);
    for (const [id, label] of [
      ['features', '核心功能'],
      ['intro', '产品介绍'],
      ['install', '安装步骤'],
    ]) {
      await page.evaluate((target) => document.getElementById(target).scrollIntoView(), id);
      await page.waitForFunction((text) => document.querySelector('.nav-link.is-active')?.textContent === text, {}, label);
    }
    await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
    await page.waitForFunction(() => document.querySelector('.nav-link.is-active')?.textContent === '下载插件');
    await page.close();
  });

  it('偏好减少动效时内容直接可见、示意图不播放动画', async () => {
    const page = await browser.newPage();
    await page.emulateMediaFeatures([{ name: 'prefers-reduced-motion', value: 'reduce' }]);
    await page.goto(fileUrl);
    expect(await page.$$eval('.reveal:not(.is-visible)', (els) => els.length)).toBe(0);
    expect(await page.$eval('.sheet-grid li', (el) => getComputedStyle(el).animationName)).toBe('none');
    await page.close();
  });

  it('GitHub Pages 子路径下全部资源加载成功，且都使用相对路径', async () => {
    const page = await browser.newPage();
    const failed = [];
    page.on('response', (res) => {
      if (res.status() >= 400) failed.push(`${res.status()} ${res.url()}`);
    });
    page.on('requestfailed', (req) => failed.push(`失败 ${req.url()}`));
    const base = `http://127.0.0.1:${server.address().port}${SUBPATH}`;
    await page.goto(base, { waitUntil: 'networkidle0' });
    expect(failed).toEqual([]);
    expect(await page.$eval('link[rel="stylesheet"]', (l) => l.sheet.cssRules.length)).toBeGreaterThan(50);
    expect(await page.evaluate(() => document.documentElement.classList.contains('js'))).toBe(true);

    const refs = await page.$$eval('[href], [src]', (els) =>
      els
        // 页脚指向 GitHub 仓库的外链只是导航链接，不会加载任何外部资源
        .filter((el) => !(el.tagName === 'A' && /^https:\/\/github\.com\//.test(el.getAttribute('href') || '')))
        .map((el) => el.getAttribute('href') || el.getAttribute('src'))
        .filter(Boolean)
    );
    const absolute = refs.filter((ref) => /^(?:[a-z]+:)?\/\//i.test(ref) || ref.startsWith('/'));
    expect(absolute).toEqual([]);
    const css = readFileSync(join(DOCS, 'assets/css/style.css'), 'utf8');
    expect(css.match(/url\((?!["']?data:)/g)).toBeNull();
    await page.close();
  });

  it('「下载插件」按钮直接下载 download/picpick-extension.zip，压缩包可用', async () => {
    const page = await browser.newPage();
    const base = `http://127.0.0.1:${server.address().port}${SUBPATH}`;
    await page.goto(base);
    const links = await page.$$eval('a[download]', (els) => els.map((a) => ({ href: a.getAttribute('href'), text: a.textContent.trim() })));
    expect(links).toContainEqual({ href: 'download/picpick-extension.zip', text: '下载插件' });
    const res = await fetch(new URL('download/picpick-extension.zip', base));
    expect(res.status).toBe(200);
    const entries = readZip(Buffer.from(await res.arrayBuffer()));
    const manifest = entries.find((e) => e.name === 'picpick-extension/manifest.json');
    expect(JSON.parse(manifest.data.toString('utf8')).manifest_version).toBe(3);
    const meta = await page.$eval('.cta-meta', (el) => el.textContent);
    expect(meta).toMatch(/^版本 \d+\.\d+\.\d+，压缩包约 \d+ KB$/);
    await page.close();
  });
});
