/**
 * 文件名工具：清洗商品标题作为文件夹名 / ZIP 名，生成补零序号的图片文件名。
 * 规则对齐 Chrome downloads API 的校验：不允许引号、波浪号、星号、斜杠、冒号、尖括号、问号、竖线与控制 / 格式字符，
 * 首尾不能是空白或点，不能是 Windows 保留名，否则 chrome.downloads.download 会报 Invalid filename。
 */
(function (root) {
  'use strict';

  const PicPick = (root.PicPick = root.PicPick || {});

  const FILE_PREFIX = '商品图';
  const FALLBACK_NAME = '拾图商品图';
  const MAX_SEGMENT_LENGTH = 60; // 按字符计，中文约 180 字节，远低于文件系统 255 字节限制

  // 非法字符：Chrome 判定为不安全的 ASCII 符号、控制字符（Cc）、格式字符（Cf，如零宽字符）、非字符
  const ILLEGAL_RE = /["~*/:<>?\\|]|\p{Cc}|\p{Cf}|[\uFDD0-\uFDEF\uFFFE\uFFFF]/gu;
  const WINDOWS_RESERVED_RE = /^(con|prn|aux|nul|com[1-9]|lpt[1-9])$/i;

  /** 清洗单个路径片段（文件夹名或不含扩展名的文件名） */
  function sanitizeSegment(input, fallback = FALLBACK_NAME, maxLength = MAX_SEGMENT_LENGTH) {
    let s = String(input == null ? '' : input).normalize('NFC');
    s = s.replace(ILLEGAL_RE, ' ').replace(/\s+/g, ' ');
    s = s.replace(/^[\s.]+|[\s.]+$/g, '');
    const chars = Array.from(s); // 按码点截断，避免把汉字或表情截成半个
    if (chars.length > maxLength) s = chars.slice(0, maxLength).join('').replace(/[\s.]+$/g, '');
    if (!s) return fallback;
    if (WINDOWS_RESERVED_RE.test(s.split('.')[0])) s = `_${s}`;
    return s;
  }

  /** 以商品标题命名的子文件夹 */
  function buildFolderName(title) {
    return sanitizeSegment(title, FALLBACK_NAME);
  }

  /** 序号位数：至少 3 位，超过 999 张时自动增加 */
  function padWidth(total) {
    return Math.max(3, String(Math.max(1, total)).length);
  }

  /** 商品图_001.png */
  function buildFileName(index, total) {
    return `${FILE_PREFIX}_${String(index).padStart(padWidth(total), '0')}.png`;
  }

  /** ZIP 文件名：商品标题.zip，可附加后缀（如重试时的“补充”） */
  function buildZipName(title, suffix) {
    const base = sanitizeSegment(title, FALLBACK_NAME);
    const extra = suffix ? `_${sanitizeSegment(suffix, '')}` : '';
    return `${base}${extra}.zip`;
  }

  /** 校验 chrome.downloads 可接受的相对路径（用于后台二次校验） */
  function isSafeRelativePath(path) {
    if (typeof path !== 'string' || !path || path.length > 400) return false;
    return path.split('/').every((part) => part && part === sanitizeSegment(part, '', 200));
  }

  PicPick.filename = Object.freeze({
    FILE_PREFIX,
    FALLBACK_NAME,
    sanitizeSegment,
    buildFolderName,
    buildFileName,
    buildZipName,
    padWidth,
    isSafeRelativePath,
  });
})(typeof globalThis !== 'undefined' ? globalThis : self);
