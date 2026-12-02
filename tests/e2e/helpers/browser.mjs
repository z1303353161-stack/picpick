// 端到端测试辅助：启动带插件的 headless Chrome、浏览器级请求拦截、用 Canvas 生成测试图片。
import puppeteer from 'puppeteer-core';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../../..');
export const EXTENSION_DIR = join(ROOT, 'extension');
export const FIXTURES_DIR = join(ROOT, 'tests/fixtures');

export const CHROME_PATH =
  process.env.CHROME_PATH || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';

export function hasChrome() {
  return existsSync(CHROME_PATH);
}

/**
 * 启动 headless Chrome 并安装插件。
 * Chrome 137+ 品牌版不再支持 --load-extension，因此使用 pipe 连接 + enableExtensions，
 * 再通过 CDP 的 Extensions.loadUnpacked（browser.installExtension）安装。
 * 默认下载目录通过临时用户目录里的 Preferences 指定。
 */
export async function launchWithExtension({ withExtension = true } = {}) {
  const userDataDir = mkdtempSync(join(tmpdir(), 'picpick-e2e-profile-'));
  const downloadDir = mkdtempSync(join(tmpdir(), 'picpick-e2e-downloads-'));
  mkdirSync(join(userDataDir, 'Default'), { recursive: true });
  writeFileSync(
    join(userDataDir, 'Default', 'Preferences'),
    JSON.stringify({
      download: { default_directory: downloadDir, prompt_for_download: false, directory_upgrade: true },
      savefile: { default_directory: downloadDir },
    })
  );

  const browser = await puppeteer.launch({
    executablePath: CHROME_PATH,
    headless: true,
    pipe: true,
    enableExtensions: withExtension,
    userDataDir,
    args: ['--no-first-run', '--no-default-browser-check', '--disable-features=Translate'],
  });

  let extensionId = null;
  if (withExtension) extensionId = await browser.installExtension(EXTENSION_DIR);

  async function cleanup() {
    await browser.close().catch(() => {});
    rmSync(userDataDir, { recursive: true, force: true });
    rmSync(downloadDir, { recursive: true, force: true });
  }

  return { browser, extensionId, userDataDir, downloadDir, cleanup };
}

/**
 * 在浏览器级 CDP 会话上启用 Fetch 拦截：页面、扩展页面、offscreen 文档的请求都会经过这里。
 * handler(url) 返回 { status, contentType, body: Buffer } 或 null（返回 404）。
 */
export async function routeRequests(browser, patterns, handler) {
  const session = await browser.target().createCDPSession();
  const seen = [];
  session.on('Fetch.requestPaused', async (event) => {
    const url = event.request.url;
    seen.push(url);
    let res = null;
    try {
      res = await handler(url);
    } catch (error) {
      res = { status: 500, contentType: 'text/plain', body: Buffer.from(String(error)) };
    }
    const response = res || { status: 404, contentType: 'text/plain', body: Buffer.from('not found') };
    await session
      .send('Fetch.fulfillRequest', {
        requestId: event.requestId,
        responseCode: response.status || 200,
        responseHeaders: [
          { name: 'Content-Type', value: response.contentType },
          { name: 'Access-Control-Allow-Origin', value: '*' },
          { name: 'Cache-Control', value: 'no-store' },
        ],
        body: Buffer.from(response.body).toString('base64'),
      })
      .catch(() => {});
  });
  await session.send('Fetch.enable', { patterns: patterns.map((urlPattern) => ({ urlPattern })) });
  return { session, seen };
}

export function fixtureHtml(name) {
  return { status: 200, contentType: 'text/html; charset=utf-8', body: readFileSync(join(FIXTURES_DIR, name)) };
}

/**
 * 测试图片工厂：在一个空白页里用 Canvas 绘制带编号的图片，导出 JPEG / PNG / WEBP。
 * 生成结果按参数缓存，同一张图多次请求内容一致。
 */
export async function createImageFactory(browser) {
  const page = await browser.newPage();
  await page.goto('about:blank');
  const cache = new Map();
  async function make({ width, height, format = 'jpeg', label = '', hue = 170 }) {
    const key = JSON.stringify({ width, height, format, label, hue });
    if (cache.has(key)) return cache.get(key);
    const dataUrl = await page.evaluate(
      ({ width, height, format, label, hue }) => {
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        const grad = ctx.createLinearGradient(0, 0, width, height);
        grad.addColorStop(0, `hsl(${hue}, 55%, 88%)`);
        grad.addColorStop(1, `hsl(${(hue + 40) % 360}, 60%, 62%)`);
        ctx.fillStyle = grad;
        ctx.fillRect(0, 0, width, height);
        ctx.fillStyle = 'rgba(255,255,255,0.55)';
        ctx.beginPath();
        ctx.arc(width * 0.68, height * 0.36, Math.min(width, height) * 0.18, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = `hsl(${hue}, 45%, 22%)`;
        ctx.font = `600 ${Math.max(10, Math.round(Math.min(width, height) / 9))}px sans-serif`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(label, width / 2, height * 0.72);
        return canvas.toDataURL(`image/${format}`, 0.9);
      },
      { width, height, format, label, hue }
    );
    const body = Buffer.from(dataUrl.split(',')[1], 'base64');
    const result = { status: 200, contentType: `image/${format}`, body };
    cache.set(key, result);
    return result;
  }
  return { make, close: () => page.close() };
}

/** 读取扩展 service worker 的 Worker 句柄 */
export async function getServiceWorker(browser, extensionId) {
  const target = await browser.waitForTarget(
    (t) => t.type() === 'service_worker' && t.url().startsWith(`chrome-extension://${extensionId}/`),
    { timeout: 15000 }
  );
  return target.worker();
}

export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** 轮询直到条件成立 */
export async function waitFor(check, { timeout = 15000, interval = 200, message = '等待超时' } = {}) {
  const start = Date.now();
  while (Date.now() - start < timeout) {
    const value = await check();
    if (value) return value;
    await sleep(interval);
  }
  throw new Error(message);
}
