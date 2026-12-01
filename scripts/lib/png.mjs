// 极简 PNG 编码 / 解析工具（Node 环境）。
// 用于：生成插件图标、端到端测试中校验下载得到的文件确实是 PNG 并读取尺寸。
import { deflateSync, crc32 } from 'node:zlib';

const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

/** 组装一个 PNG 数据块：长度 + 类型 + 数据 + CRC（CRC 覆盖类型与数据） */
function chunk(type, data) {
  const typeBuf = Buffer.from(type, 'ascii');
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])) >>> 0, 0);
  return Buffer.concat([len, typeBuf, data, crc]);
}

/**
 * 把 RGBA 像素编码为 PNG。
 * @param {number} width
 * @param {number} height
 * @param {Uint8Array|Buffer} rgba 长度为 width * height * 4 的非预乘 RGBA 数据
 */
export function encodePng(width, height, rgba) {
  if (rgba.length !== width * height * 4) {
    throw new Error(`像素数据长度不匹配：期望 ${width * height * 4}，实际 ${rgba.length}`);
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // 位深
  ihdr[9] = 6; // 颜色类型：RGBA
  ihdr[10] = 0; // 压缩方式
  ihdr[11] = 0; // 滤波方式
  ihdr[12] = 0; // 不隔行
  // 每行前加一个滤波类型字节（0 = None），简单可靠
  const stride = width * 4;
  const raw = Buffer.alloc((stride + 1) * height);
  for (let y = 0; y < height; y++) {
    raw[y * (stride + 1)] = 0;
    Buffer.from(rgba.buffer, rgba.byteOffset + y * stride, stride).copy(raw, y * (stride + 1) + 1);
  }
  return Buffer.concat([
    PNG_SIGNATURE,
    chunk('IHDR', ihdr),
    chunk('IDAT', deflateSync(raw, { level: 9 })),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

/** 判断字节流是否以 PNG 签名开头 */
export function isPng(buf) {
  if (!buf || buf.length < 8) return false;
  for (let i = 0; i < 8; i++) if (buf[i] !== PNG_SIGNATURE[i]) return false;
  return true;
}

/** 读取 PNG 的宽高（IHDR 固定紧跟在签名之后） */
export function readPngInfo(buf) {
  if (!isPng(buf) || buf.length < 33) return null;
  const view = Buffer.from(buf.buffer, buf.byteOffset, buf.length);
  if (view.toString('ascii', 12, 16) !== 'IHDR') return null;
  return { width: view.readUInt32BE(16), height: view.readUInt32BE(20), bitDepth: view[24], colorType: view[25] };
}
