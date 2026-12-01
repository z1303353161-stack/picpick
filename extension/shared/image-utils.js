/**
 * 图片字节工具：识别文件签名、读取 PNG 尺寸、格式化文件大小。
 */
(function (root) {
  'use strict';

  const PicPick = (root.PicPick = root.PicPick || {});

  const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];

  function startsWith(bytes, signature, offset = 0) {
    if (!bytes || bytes.length < offset + signature.length) return false;
    return signature.every((b, i) => bytes[offset + i] === b);
  }

  function isPng(bytes) {
    return startsWith(bytes, PNG_SIGNATURE);
  }

  /** 读取 PNG 宽高（IHDR 紧跟在 8 字节签名之后） */
  function readPngSize(bytes) {
    if (!isPng(bytes) || bytes.length < 24) return null;
    const ihdr = String.fromCharCode(bytes[12], bytes[13], bytes[14], bytes[15]);
    if (ihdr !== 'IHDR') return null;
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    return { width: view.getUint32(16), height: view.getUint32(20) };
  }

  /** 通过文件头判断真实类型（服务器返回的 Content-Type 不一定可靠） */
  function sniffType(bytes) {
    if (isPng(bytes)) return 'png';
    if (startsWith(bytes, [0xff, 0xd8, 0xff])) return 'jpeg';
    if (startsWith(bytes, [0x47, 0x49, 0x46, 0x38])) return 'gif';
    if (startsWith(bytes, [0x52, 0x49, 0x46, 0x46]) && startsWith(bytes, [0x57, 0x45, 0x42, 0x50], 8)) return 'webp';
    if (startsWith(bytes, [0x66, 0x74, 0x79, 0x70], 4)) return 'avif';
    if (startsWith(bytes, [0x42, 0x4d])) return 'bmp';
    // 以 "<" 开头通常是失效链接返回的 HTML 错误页
    if (bytes && bytes.length && (bytes[0] === 0x3c || (bytes[0] === 0xef && bytes[3] === 0x3c))) return 'html';
    return 'unknown';
  }

  function formatBytes(n) {
    if (!Number.isFinite(n) || n < 0) return '';
    if (n < 1024) return `${n} B`;
    if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
    return `${(n / 1024 / 1024).toFixed(1)} MB`;
  }

  PicPick.imageUtils = Object.freeze({ isPng, readPngSize, sniffType, formatBytes });
})(typeof globalThis !== 'undefined' ? globalThis : self);
