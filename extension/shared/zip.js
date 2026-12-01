/**
 * 最简 ZIP 写入器（store 模式，不压缩）。
 * PNG 本身已经是压缩格式，再做 deflate 几乎没有收益，store 模式实现简单、速度快。
 * 文件名使用 UTF-8 并设置通用标志位第 11 位，中文文件名在 macOS / Windows 解压都不会乱码。
 * 结构：[本地文件头 + 数据] × N → [中央目录项] × N → 中央目录结束记录。
 */
(function (root) {
  'use strict';

  const PicPick = (root.PicPick = root.PicPick || {});

  const SIG_LOCAL = 0x04034b50;
  const SIG_CENTRAL = 0x02014b50;
  const SIG_END = 0x06054b50;
  const FLAG_UTF8 = 0x0800;
  const VERSION = 20; // 2.0：支持目录与 deflate
  const VERSION_MADE_BY = (3 << 8) | VERSION; // 高字节 3 = UNIX，让解压后的文件权限为 644
  const UNIX_FILE_ATTR = (0o100644 << 16) >>> 0;

  // CRC32 查表（多项式 0xEDB88320）
  const CRC_TABLE = (() => {
    const table = new Uint32Array(256);
    for (let n = 0; n < 256; n++) {
      let c = n;
      for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
      table[n] = c >>> 0;
    }
    return table;
  })();

  function crc32(bytes, seed = 0) {
    let c = (seed ^ 0xffffffff) >>> 0;
    for (let i = 0; i < bytes.length; i++) c = CRC_TABLE[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
    return (c ^ 0xffffffff) >>> 0;
  }

  /** ZIP 使用 MS-DOS 日期时间格式（本地时间，秒精度为 2） */
  function toDosDateTime(date) {
    const d = date instanceof Date && !isNaN(date) ? date : new Date();
    const year = Math.min(2107, Math.max(1980, d.getFullYear()));
    return {
      time: (d.getHours() << 11) | (d.getMinutes() << 5) | Math.floor(d.getSeconds() / 2),
      date: ((year - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate(),
    };
  }

  function toBytes(data) {
    if (data instanceof Uint8Array) return data;
    if (data instanceof ArrayBuffer) return new Uint8Array(data);
    if (ArrayBuffer.isView(data)) return new Uint8Array(data.buffer, data.byteOffset, data.byteLength);
    if (typeof data === 'string') return new TextEncoder().encode(data);
    throw new TypeError('ZIP 条目数据必须是 Uint8Array、ArrayBuffer 或字符串');
  }

  /**
   * 生成 ZIP 的各个片段（可直接交给 new Blob(parts) 而无需拼接成一个大数组）。
   * @param {{ name: string, data: Uint8Array|ArrayBuffer|string, date?: Date }[]} files
   * @param {{ date?: Date, compress?: (bytes: Uint8Array) => Uint8Array|null }} [options]
   *   compress 为可选的 raw deflate 实现（仅 Node 构建脚本使用）；插件内始终是 store 模式。
   * @returns {Uint8Array[]}
   */
  function createZipParts(files, options = {}) {
    if (files.length > 0xffff) throw new Error('文件数量超过 ZIP 格式上限（65535）');
    const encoder = new TextEncoder();
    const parts = [];
    const central = [];
    const names = new Set();
    let offset = 0;

    for (const file of files) {
      const name = String(file.name || '').replace(/\\/g, '/').replace(/^\/+/, '');
      if (!name) throw new Error('ZIP 条目名称不能为空');
      if (names.has(name)) throw new Error(`ZIP 条目重名：${name}`);
      names.add(name);

      const nameBytes = encoder.encode(name);
      const data = toBytes(file.data);
      const crc = crc32(data);
      let method = 0;
      let payload = data;
      if (typeof options.compress === 'function' && data.length > 0) {
        const compressed = options.compress(data);
        if (compressed && compressed.length < data.length) {
          method = 8;
          payload = compressed;
        }
      }
      const dos = toDosDateTime(file.date || options.date);

      const local = new Uint8Array(30 + nameBytes.length);
      const lv = new DataView(local.buffer);
      lv.setUint32(0, SIG_LOCAL, true);
      lv.setUint16(4, VERSION, true);
      lv.setUint16(6, FLAG_UTF8, true);
      lv.setUint16(8, method, true);
      lv.setUint16(10, dos.time, true);
      lv.setUint16(12, dos.date, true);
      lv.setUint32(14, crc, true);
      lv.setUint32(18, payload.length, true);
      lv.setUint32(22, data.length, true);
      lv.setUint16(26, nameBytes.length, true);
      lv.setUint16(28, 0, true);
      local.set(nameBytes, 30);

      const entry = new Uint8Array(46 + nameBytes.length);
      const cv = new DataView(entry.buffer);
      cv.setUint32(0, SIG_CENTRAL, true);
      cv.setUint16(4, VERSION_MADE_BY, true);
      cv.setUint16(6, VERSION, true);
      cv.setUint16(8, FLAG_UTF8, true);
      cv.setUint16(10, method, true);
      cv.setUint16(12, dos.time, true);
      cv.setUint16(14, dos.date, true);
      cv.setUint32(16, crc, true);
      cv.setUint32(20, payload.length, true);
      cv.setUint32(24, data.length, true);
      cv.setUint16(28, nameBytes.length, true);
      cv.setUint16(30, 0, true); // 扩展字段长度
      cv.setUint16(32, 0, true); // 注释长度
      cv.setUint16(34, 0, true); // 起始磁盘号
      cv.setUint16(36, 0, true); // 内部属性
      cv.setUint32(38, UNIX_FILE_ATTR, true);
      cv.setUint32(42, offset, true); // 本地文件头偏移
      entry.set(nameBytes, 46);

      parts.push(local, payload);
      central.push(entry);
      offset += local.length + payload.length;
      if (offset > 0xffffffff) throw new Error('ZIP 总大小超过 4GB，请分批下载');
    }

    const centralSize = central.reduce((sum, e) => sum + e.length, 0);
    const end = new Uint8Array(22);
    const ev = new DataView(end.buffer);
    ev.setUint32(0, SIG_END, true);
    ev.setUint16(4, 0, true);
    ev.setUint16(6, 0, true);
    ev.setUint16(8, files.length, true);
    ev.setUint16(10, files.length, true);
    ev.setUint32(12, centralSize, true);
    ev.setUint32(16, offset, true);
    ev.setUint16(20, 0, true);

    return [...parts, ...central, end];
  }

  /** 生成完整的 ZIP 字节数组 */
  function createZip(files, options) {
    const parts = createZipParts(files, options);
    const total = parts.reduce((sum, p) => sum + p.length, 0);
    const out = new Uint8Array(total);
    let pos = 0;
    for (const p of parts) {
      out.set(p, pos);
      pos += p.length;
    }
    return out;
  }

  PicPick.zip = Object.freeze({ crc32, createZip, createZipParts, toDosDateTime });
})(typeof globalThis !== 'undefined' ? globalThis : self);
