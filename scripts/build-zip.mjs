// 构建脚本：把 extension/ 打包为 docs/download/picpick-extension.zip，供官网“下载插件”按钮直接下载。
// 复用插件自己的 ZIP 写入器（extension/shared/zip.js），在 Node 中额外传入 deflate 以减小体积。
// 压缩包内顶层目录为 picpick-extension/，解压后选择该目录即可“加载已解压的扩展程序”。
import { mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { deflateRawSync } from 'node:zlib';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const EXTENSION_DIR = join(ROOT, 'extension');
const OUTPUT = join(ROOT, 'docs/download/picpick-extension.zip');
const SITE_INDEX = join(ROOT, 'docs/index.html');
const TOP_FOLDER = 'picpick-extension';
// 固定时间戳：内容不变时重复构建得到完全相同的压缩包，避免无意义的 git 变更
const FIXED_DATE = new Date(2026, 11, 1, 12, 0, 0);

await import('../extension/shared/zip.js');
const { createZip } = globalThis.PicPick.zip;

/** 递归列出目录中的文件，忽略隐藏文件（如 .DS_Store） */
function listFiles(dir) {
  return readdirSync(dir)
    .filter((name) => !name.startsWith('.'))
    .sort()
    .flatMap((name) => {
      const abs = join(dir, name);
      return statSync(abs).isDirectory() ? listFiles(abs) : [abs];
    });
}

const manifest = JSON.parse(readFileSync(join(EXTENSION_DIR, 'manifest.json'), 'utf8'));
const files = listFiles(EXTENSION_DIR).map((abs) => ({
  name: `${TOP_FOLDER}/${relative(EXTENSION_DIR, abs).split(sep).join('/')}`,
  data: readFileSync(abs),
  date: FIXED_DATE,
}));

const zip = createZip(files, { compress: (bytes) => deflateRawSync(bytes, { level: 9 }) });
mkdirSync(dirname(OUTPUT), { recursive: true });
writeFileSync(OUTPUT, zip);

// 把版本号和压缩包大小写回官网 CTA 区域
const sizeKb = Math.max(1, Math.round(zip.length / 1024));
const meta = `版本 ${manifest.version}，压缩包约 ${sizeKb} KB`;
const html = readFileSync(SITE_INDEX, 'utf8');
const updated = html.replace(/(<!-- build:zip-meta -->)[\s\S]*?(<!-- \/build:zip-meta -->)/, `$1${meta}$2`);
if (updated !== html) writeFileSync(SITE_INDEX, updated);

console.log(`已打包 ${files.length} 个文件 → ${relative(ROOT, OUTPUT)}（${sizeKb} KB，版本 ${manifest.version}）`);
