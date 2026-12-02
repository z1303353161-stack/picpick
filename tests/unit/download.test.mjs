import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, relative, sep } from 'node:path';
import { crc32 as nodeCrc32, deflateRawSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { encodePng } from '../../scripts/lib/png.mjs';
import { ROOT, loadPure } from '../helpers/load-scripts.mjs';
import { readZip } from '../helpers/zip-reader.mjs';

const P = loadPure(['shared/constants.js', 'shared/filename.js', 'shared/zip.js', 'shared/image-utils.js', 'background/download-manager.js']);
const F = P.filename;
const Z = P.zip;
const I = P.imageUtils;

describe('文件名生成', () => {
  it('商品图_001.png：至少 3 位补零，超过 999 张自动加位', () => {
    expect(F.buildFileName(1, 20)).toBe('商品图_001.png');
    expect(F.buildFileName(20, 20)).toBe('商品图_020.png');
    expect(F.buildFileName(999, 999)).toBe('商品图_999.png');
    expect(F.buildFileName(7, 1500)).toBe('商品图_0007.png');
    expect(F.buildFileName(1000, 1000)).toBe('商品图_1000.png');
  });

  it('清洗 Chrome 下载 API 不接受的字符', () => {
    expect(F.sanitizeSegment('声屿 降噪/耳机: Pro*2? "星空灰" <限定>|~')).toBe('声屿 降噪 耳机 Pro 2 星空灰 限定');
    expect(F.sanitizeSegment('零宽\u200b字符\u00ad与\ufeff控制\u0007符')).toBe('零宽 字符 与 控制 符');
    expect(F.sanitizeSegment('  ..隐藏文件夹.. ')).toBe('隐藏文件夹');
  });

  it('按码点截断，不会截出半个表情', () => {
    const title = '🎧'.repeat(70);
    const out = F.sanitizeSegment(title);
    expect(Array.from(out)).toHaveLength(60);
    expect(out).toBe('🎧'.repeat(60));
  });

  it('空标题与 Windows 保留名', () => {
    expect(F.buildFolderName('')).toBe('拾图商品图');
    expect(F.buildFolderName('///')).toBe('拾图商品图');
    expect(F.buildFolderName('CON')).toBe('_CON');
    expect(F.buildFolderName('lpt1.txt')).toBe('_lpt1.txt');
    expect(F.buildFolderName('CONSOLE 支架')).toBe('CONSOLE 支架');
  });

  it('ZIP 名称与重试后缀', () => {
    expect(F.buildZipName('声屿 降噪耳机')).toBe('声屿 降噪耳机.zip');
    expect(F.buildZipName('')).toBe('拾图商品图.zip');
    expect(F.buildZipName('声屿', '补充')).toBe('声屿_补充.zip');
  });

  it('isSafeRelativePath 校验相对路径', () => {
    expect(F.isSafeRelativePath('声屿 降噪耳机/商品图_001.png')).toBe(true);
    expect(F.isSafeRelativePath('商品图_001.png')).toBe(true);
    for (const bad of ['', '../x.png', 'a//b.png', '/abs.png', 'a/ b.png', 'a/b?.png', 'a\\b.png', null]) {
      expect(F.isSafeRelativePath(bad)).toBe(false);
    }
  });
});

describe('CRC32', () => {
  it('标准测试向量', () => {
    expect(Z.crc32(new TextEncoder().encode('123456789'))).toBe(0xcbf43926);
    expect(Z.crc32(new Uint8Array(0))).toBe(0);
  });

  it('与 Node 内置 zlib.crc32 结果一致', () => {
    const data = new Uint8Array(100000);
    for (let i = 0; i < data.length; i++) data[i] = (i * 7919 + 13) & 0xff;
    expect(Z.crc32(data)).toBe(nodeCrc32(data) >>> 0);
  });
});

describe('ZIP 写入（store 模式）', () => {
  const png = new Uint8Array(encodePng(2, 2, new Uint8Array(16).fill(200)));
  const files = [
    { name: '声屿 降噪耳机/商品图_001.png', data: png },
    { name: '声屿 降噪耳机/商品图_002.png', data: png },
    { name: 'readme.txt', data: '拾图 PicPick' },
  ];
  const zip = Z.createZip(files, { date: new Date(2026, 11, 2, 9, 30, 10) });

  it('能被独立实现的解析器读回，内容、CRC、UTF-8 文件名都正确', () => {
    const entries = readZip(zip);
    expect(entries.map((e) => e.name)).toEqual(files.map((f) => f.name));
    expect(entries.every((e) => e.method === 0)).toBe(true);
    expect(entries.every((e) => (e.flags & 0x0800) !== 0)).toBe(true);
    expect(Buffer.from(entries[0].data).equals(Buffer.from(png))).toBe(true);
    expect(entries[2].data.toString('utf8')).toBe('拾图 PicPick');
  });

  it('结构字段：签名、条目数、DOS 时间', () => {
    const view = new DataView(zip.buffer, zip.byteOffset, zip.byteLength);
    expect(view.getUint32(0, true)).toBe(0x04034b50);
    expect(view.getUint32(zip.length - 22, true)).toBe(0x06054b50);
    expect(view.getUint16(zip.length - 12, true)).toBe(3);
    const dos = Z.toDosDateTime(new Date(2026, 11, 2, 9, 30, 10));
    expect(view.getUint16(10, true)).toBe(dos.time);
    expect(view.getUint16(12, true)).toBe(dos.date);
    expect(dos.date >> 9).toBe(2026 - 1980);
  });

  it('createZipParts 的片段拼起来与 createZip 完全一致', () => {
    const parts = Z.createZipParts(files, { date: new Date(2026, 11, 2, 9, 30, 10) });
    expect(Buffer.concat(parts.map((p) => Buffer.from(p))).equals(Buffer.from(zip))).toBe(true);
  });

  it('可选的 deflate 压缩（构建脚本使用）', () => {
    const text = '拾图'.repeat(2000);
    const deflated = Z.createZip([{ name: 'a.txt', data: text }], { compress: (bytes) => deflateRawSync(bytes) });
    const [entry] = readZip(deflated);
    expect(entry.method).toBe(8);
    expect(entry.compressedSize).toBeLessThan(entry.size);
    expect(entry.data.toString('utf8')).toBe(text);
  });

  it('空列表生成合法的空 ZIP；重名、空名报错', () => {
    expect(readZip(Z.createZip([]))).toEqual([]);
    expect(() => Z.createZip([{ name: 'a.png', data: png }, { name: 'a.png', data: png }])).toThrow(/重名/);
    expect(() => Z.createZip([{ name: '', data: png }])).toThrow(/不能为空/);
    expect(() => Z.createZip([{ name: 'a', data: 123 }])).toThrow(TypeError);
  });

  it.skipIf(!hasPython())('Python 标准库 zipfile 也能完整校验并读出中文文件名', () => {
    const dir = mkdtempSync(join(tmpdir(), 'picpick-zip-'));
    try {
      const file = join(dir, 'test.zip');
      writeFileSync(file, zip);
      const out = execFileSync(
        'python3',
        ['-I', '-c', 'import sys, zipfile; z = zipfile.ZipFile(sys.argv[1]); print(z.testzip()); print("|".join(z.namelist()))', file],
        { encoding: 'utf8' }
      ).trim().split('\n');
      expect(out[0]).toBe('None');
      expect(out[1]).toBe(files.map((f) => f.name).join('|'));
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe('官网下载包 docs/download/picpick-extension.zip', () => {
  const zipPath = join(ROOT, 'docs/download/picpick-extension.zip');

  it('包含 extension/ 下的全部文件，内容逐字节一致', () => {
    const entries = readZip(readFileSync(zipPath));
    const byName = new Map(entries.map((e) => [e.name, e.data]));
    const walk = (dir) =>
      readdirSync(dir)
        .filter((n) => !n.startsWith('.'))
        .flatMap((n) => (statSync(join(dir, n)).isDirectory() ? walk(join(dir, n)) : [join(dir, n)]));
    const extDir = join(ROOT, 'extension');
    const files = walk(extDir);
    expect(entries).toHaveLength(files.length);
    for (const abs of files) {
      const name = `picpick-extension/${relative(extDir, abs).split(sep).join('/')}`;
      expect(byName.has(name), `${name} 缺失，请运行 npm run build`).toBe(true);
      expect(Buffer.from(byName.get(name)).equals(readFileSync(abs)), `${name} 已过期，请运行 npm run build`).toBe(true);
    }
  });
});

describe('PNG 与文件类型工具', () => {
  it('识别 PNG 签名并读取尺寸', () => {
    const png = new Uint8Array(encodePng(37, 19, new Uint8Array(37 * 19 * 4)));
    expect(I.isPng(png)).toBe(true);
    expect(I.readPngSize(png)).toEqual({ width: 37, height: 19 });
    expect(I.isPng(new Uint8Array([1, 2, 3]))).toBe(false);
    expect(I.readPngSize(new Uint8Array(10))).toBeNull();
  });

  it.each([
    [[0xff, 0xd8, 0xff, 0xe0], 'jpeg'],
    [[0x47, 0x49, 0x46, 0x38, 0x39, 0x61], 'gif'],
    [[0x52, 0x49, 0x46, 0x46, 0, 0, 0, 0, 0x57, 0x45, 0x42, 0x50], 'webp'],
    [[0, 0, 0, 0x1c, 0x66, 0x74, 0x79, 0x70, 0x61, 0x76, 0x69, 0x66], 'avif'],
    [[0x42, 0x4d, 0, 0], 'bmp'],
    [[0x3c, 0x21, 0x64, 0x6f], 'html'],
    [[1, 2, 3, 4], 'unknown'],
  ])('sniffType %#', (bytes, type) => {
    expect(I.sniffType(new Uint8Array(bytes))).toBe(type);
  });

  it('formatBytes', () => {
    expect(I.formatBytes(512)).toBe('512 B');
    expect(I.formatBytes(2048)).toBe('2.0 KB');
    expect(I.formatBytes(3.5 * 1024 * 1024)).toBe('3.5 MB');
    expect(I.formatBytes(-1)).toBe('');
  });
});

describe('下载任务校验 normalizeJob', () => {
  const { normalizeJob } = P.downloadManager;
  const item = (fileName, url = 'https://img14.360buyimg.com/n0/jfs/a.jpg', index = 0) => ({ index, url, fileName });

  it('过滤非法地址与带目录、穿越路径的文件名', () => {
    const job = normalizeJob({
      items: [
        item('商品图_001.png'),
        item('../商品图_002.png'),
        item('a/商品图_003.png'),
        item('商品图_004.jpg'),
        item('商品图_005.png', 'javascript:alert(1)'),
        item('商品图_006.png', 'data:image/png;base64,AAAA'),
        null,
      ],
      options: { folder: '声屿/降噪耳机', zip: true, zipName: '声屿.zip' },
    });
    expect(job.items.map((i) => i.fileName)).toEqual(['商品图_001.png', '商品图_006.png']);
    expect(job.folder).toBe('声屿 降噪耳机');
    expect(job.zip).toBe(true);
    expect(job.zipName).toBe('声屿.zip');
  });

  it('只有一张图时不打包；ZIP 名非法时使用默认名', () => {
    const job = normalizeJob({ items: [item('商品图_001.png')], options: { zip: true, zipName: '../x.zip' } });
    expect(job.zip).toBe(false);
    expect(job.zipName).toBe('拾图商品图.zip');
    expect(normalizeJob(undefined)).toMatchObject({ items: [], folder: '', zip: false });
  });
});

function hasPython() {
  try {
    execFileSync('python3', ['--version'], { stdio: 'ignore' });
    return true;
  } catch (error) {
    return false;
  }
}
