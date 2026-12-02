// 单元测试辅助：加载插件的 classic script。
// - loadPure：在当前 Node 环境中执行纯逻辑脚本，但传入独立的 globalThis 对象，每次调用互不影响；
// - loadFixtureWindow：用 jsdom 按真实商品页 URL 打开夹具 HTML，再像内容脚本那样依次注入插件脚本。
import { readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { JSDOM } from 'jsdom';

export const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..');

export function readExtensionFile(relPath) {
  return readFileSync(join(ROOT, 'extension', relPath), 'utf8');
}

export function readFixture(name) {
  return readFileSync(join(ROOT, 'tests/fixtures', name), 'utf8');
}

/**
 * 执行插件脚本并返回其 PicPick 命名空间。
 * 脚本内部用 `typeof globalThis !== 'undefined' ? globalThis : self` 取根对象，
 * 这里把 globalThis 作为同名参数传入，脚本就会把模块挂到这个独立对象上。
 */
export function loadPure(files) {
  const root = {};
  for (const file of files) {
    // eslint-disable-next-line no-new-func
    new Function('globalThis', 'self', readExtensionFile(file))(root, root);
  }
  return root.PicPick;
}

export const CONTENT_SCRIPTS = [
  'shared/constants.js',
  'shared/url-utils.js',
  'shared/platform.js',
  'content/extractor.js',
];

/** 在 jsdom 中以指定 URL 打开 HTML，并按顺序执行插件脚本，返回 window */
export function createWindow(html, url, scripts = CONTENT_SCRIPTS) {
  const dom = new JSDOM(html, { url, runScripts: 'outside-only', pretendToBeVisual: true });
  for (const file of scripts) dom.window.eval(readExtensionFile(file));
  return dom.window;
}

export function loadFixtureWindow(fixtureName, url, scripts = CONTENT_SCRIPTS) {
  return createWindow(readFixture(fixtureName), url, scripts);
}
