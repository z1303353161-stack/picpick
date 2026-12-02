// 测试用 ZIP 解析器：独立于插件的写入器实现，按规范逐字段解析，用于交叉验证。
// 校验内容：本地文件头、中央目录、结束记录、CRC32（用 Node 内置 zlib.crc32 计算）、UTF-8 标志位。
import { crc32, inflateRawSync } from 'node:zlib';

const SIG_LOCAL = 0x04034b50;
const SIG_CENTRAL = 0x02014b50;
const SIG_END = 0x06054b50;

/**
 * 解析 ZIP 字节，返回条目数组 [{ name, method, flags, crc, compressedSize, size, data }]。
 * 任何结构错误或 CRC 不一致都会抛出异常。
 */
export function readZip(input) {
  const buf = Buffer.from(input.buffer ? input.buffer.slice(input.byteOffset, input.byteOffset + input.byteLength) : input);
  // 结束记录在末尾（本项目不写注释，因此固定是最后 22 字节；仍按规范向前搜索）
  let endOffset = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 22 - 0xffff); i--) {
    if (buf.readUInt32LE(i) === SIG_END) {
      endOffset = i;
      break;
    }
  }
  if (endOffset < 0) throw new Error('找不到中央目录结束记录');
  const count = buf.readUInt16LE(endOffset + 10);
  const centralSize = buf.readUInt32LE(endOffset + 12);
  const centralOffset = buf.readUInt32LE(endOffset + 16);
  if (centralOffset + centralSize !== endOffset) throw new Error('中央目录位置与大小不一致');

  const entries = [];
  let p = centralOffset;
  for (let n = 0; n < count; n++) {
    if (buf.readUInt32LE(p) !== SIG_CENTRAL) throw new Error(`第 ${n + 1} 个中央目录项签名错误`);
    const flags = buf.readUInt16LE(p + 8);
    const method = buf.readUInt16LE(p + 10);
    const crc = buf.readUInt32LE(p + 16);
    const compressedSize = buf.readUInt32LE(p + 20);
    const size = buf.readUInt32LE(p + 24);
    const nameLen = buf.readUInt16LE(p + 28);
    const extraLen = buf.readUInt16LE(p + 30);
    const commentLen = buf.readUInt16LE(p + 32);
    const localOffset = buf.readUInt32LE(p + 42);
    const name = buf.toString('utf8', p + 46, p + 46 + nameLen);
    p += 46 + nameLen + extraLen + commentLen;

    // 对照本地文件头
    if (buf.readUInt32LE(localOffset) !== SIG_LOCAL) throw new Error(`${name} 的本地文件头签名错误`);
    const localNameLen = buf.readUInt16LE(localOffset + 26);
    const localExtraLen = buf.readUInt16LE(localOffset + 28);
    const localName = buf.toString('utf8', localOffset + 30, localOffset + 30 + localNameLen);
    if (localName !== name) throw new Error(`${name} 的本地文件头名称不一致`);
    if (buf.readUInt32LE(localOffset + 14) !== crc) throw new Error(`${name} 的本地文件头 CRC 不一致`);
    const dataStart = localOffset + 30 + localNameLen + localExtraLen;
    const raw = buf.subarray(dataStart, dataStart + compressedSize);
    let data;
    if (method === 0) data = Buffer.from(raw);
    else if (method === 8) data = inflateRawSync(raw);
    else throw new Error(`${name} 使用了不支持的压缩方式 ${method}`);
    if (data.length !== size) throw new Error(`${name} 解压后大小不一致`);
    if ((crc32(data) >>> 0) !== crc) throw new Error(`${name} 的 CRC32 校验失败`);
    entries.push({ name, method, flags, crc, compressedSize, size, data });
  }
  return entries;
}
