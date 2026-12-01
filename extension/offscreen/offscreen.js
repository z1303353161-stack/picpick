/**
 * offscreen 文档：图片转换与打包。
 * 为什么放在这里：
 *   1. 扩展源对 host_permissions 内的域名发起 fetch 不受 CORS 限制；
 *   2. 用 fetch 得到 Blob，再 createImageBitmap 解码画到 OffscreenCanvas，画布不会被跨域“污染”，可以导出 PNG；
 *   3. service worker 不能调用 URL.createObjectURL，而下载需要一个 URL —— offscreen 文档可以创建 Blob URL。
 */
(function () {
  'use strict';

  const PicPick = globalThis.PicPick;
  const { OFFSCREEN, FETCH_TIMEOUT_MS } = PicPick.constants;
  const { isPng, readPngSize, sniffType } = PicPick.imageUtils;

  const jobs = new Map(); // ZIP 任务：jobId → [{ name, bytes }]
  const blobUrls = new Set();

  /** 抓取图片字节，超时会中止请求 */
  async function fetchBytes(url) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
    try {
      // 不发送 Referer：电商 CDN 普遍允许空来源，带上扩展来源反而可能被防盗链拦截
      const response = await fetch(url, {
        signal: controller.signal,
        referrerPolicy: 'no-referrer',
        credentials: 'omit',
        cache: 'force-cache',
      });
      if (!response.ok) throw new Error(`图片服务器返回 ${response.status}，链接可能已失效`);
      const blob = await response.blob();
      return { bytes: new Uint8Array(await blob.arrayBuffer()), type: blob.type };
    } catch (error) {
      if (error.name === 'AbortError') throw new Error('获取图片超时，请检查网络后重试');
      if (error instanceof TypeError) throw new Error('网络错误，无法获取图片');
      throw error;
    } finally {
      clearTimeout(timer);
    }
  }

  /** 把任意位图格式转换为 PNG；本来就是 PNG 的直接返回原始字节（无损、更快） */
  async function toPng(url) {
    const { bytes, type } = await fetchBytes(url);
    if (isPng(bytes)) {
      const size = readPngSize(bytes) || { width: 0, height: 0 };
      return { bytes, width: size.width, height: size.height, converted: false };
    }
    const kind = sniffType(bytes);
    if (kind === 'html' || /^text\//.test(type)) throw new Error('链接返回的是网页而不是图片，可能已失效');

    let bitmap;
    try {
      bitmap = await createImageBitmap(new Blob([bytes], { type: type || 'application/octet-stream' }));
    } catch (error) {
      throw new Error('图片解码失败，浏览器不支持该格式');
    }
    try {
      const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
      const ctx = canvas.getContext('2d');
      ctx.drawImage(bitmap, 0, 0);
      const png = await canvas.convertToBlob({ type: 'image/png' });
      return {
        bytes: new Uint8Array(await png.arrayBuffer()),
        width: canvas.width,
        height: canvas.height,
        converted: true,
      };
    } catch (error) {
      throw new Error('图片尺寸过大，无法转换为 PNG');
    } finally {
      bitmap.close();
    }
  }

  function createBlobUrl(parts, type) {
    const url = URL.createObjectURL(new Blob(parts, { type }));
    blobUrls.add(url);
    return url;
  }

  const handlers = {
    // 转换单张图片：ZIP 模式下暂存字节，否则直接返回 Blob URL 供后台下载
    async [OFFSCREEN.CONVERT](msg) {
      const result = await toPng(msg.url);
      const info = { ok: true, width: result.width, height: result.height, bytes: result.bytes.length, converted: result.converted };
      if (msg.jobId) {
        if (!jobs.has(msg.jobId)) jobs.set(msg.jobId, []);
        jobs.get(msg.jobId).push({ name: msg.name, bytes: result.bytes });
        return info;
      }
      // Blob 必须标注 image/png，否则 Chrome 会按 MIME 类型改写下载文件的扩展名
      return { ...info, blobUrl: createBlobUrl([result.bytes], 'image/png') };
    },

    // 把暂存的 PNG 按文件名排序后组装成 ZIP（并发转换的完成顺序不固定）
    async [OFFSCREEN.BUILD_ZIP](msg) {
      const files = (jobs.get(msg.jobId) || []).slice().sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
      jobs.delete(msg.jobId);
      if (!files.length) throw new Error('没有可打包的图片');
      const parts = PicPick.zip.createZipParts(files.map((f) => ({ name: f.name, data: f.bytes })));
      const blobUrl = createBlobUrl(parts, 'application/zip');
      return { ok: true, blobUrl, count: files.length, bytes: parts.reduce((sum, p) => sum + p.length, 0) };
    },

    async [OFFSCREEN.REVOKE](msg) {
      if (blobUrls.delete(msg.blobUrl)) URL.revokeObjectURL(msg.blobUrl);
      return { ok: true };
    },

    async [OFFSCREEN.DROP_JOB](msg) {
      jobs.delete(msg.jobId);
      return { ok: true };
    },
  };

  chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
    if (!message || message.target !== OFFSCREEN.TARGET) return false;
    const handler = handlers[message.type];
    if (!handler) return false;
    handler(message).then(sendResponse, (error) =>
      sendResponse({ ok: false, error: (error && error.message) || '图片处理失败' })
    );
    return true; // 异步响应
  });
})();
