// 生成插件图标（16/32/48/128）与官网使用的 favicon / Logo。
// 不依赖任何图形库：用“超采样 + 几何形状判定”的方式栅格化，保证小尺寸也有抗锯齿。
// Logo 造型：青绿圆角方块 + 白色相片（山峦与珊瑚橙太阳）+ 右下角珊瑚橙“已拾取”勾选徽标。
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { encodePng } from './lib/png.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');

// 品牌色（与官网 CSS 变量保持一致）
const COLORS = {
  tealTop: [0x0d, 0x94, 0x88], // #0D9488
  tealBottom: [0x0f, 0x76, 0x6e], // #0F766E
  white: [0xff, 0xff, 0xff],
  mountain: [0x0f, 0x76, 0x6e], // #0F766E
  coral: [0xf9, 0x73, 0x16], // #F97316
};

// Logo 几何定义（单位正方形坐标，0~1），SVG 版本由同一份数据生成
const GEOMETRY = {
  bg: { x0: 0.04, y0: 0.04, x1: 0.96, y1: 0.96, r: 0.22 },
  card: { x0: 0.2, y0: 0.22, x1: 0.7, y1: 0.66, r: 0.07 },
  mountain: [
    [0.2, 0.66], [0.2, 0.58], [0.36, 0.42], [0.47, 0.53],
    [0.53, 0.47], [0.7, 0.62], [0.7, 0.66],
  ],
  sun: { cx: 0.585, cy: 0.335, r: 0.055 },
  badgeGap: { cx: 0.7, cy: 0.68, r: 0.205 },
  badge: { cx: 0.7, cy: 0.68, r: 0.16 },
  check: { points: [[0.628, 0.684], [0.682, 0.738], [0.776, 0.628]], halfWidth: 0.029 },
};

// 16px 工具栏图标细节会糊成一团：放大相片与徽标、去掉太阳、加粗勾，保证一眼可辨
const GEOMETRY_SMALL = {
  bg: { x0: 0, y0: 0, x1: 1, y1: 1, r: 0.2 },
  card: { x0: 0.1, y0: 0.14, x1: 0.74, y1: 0.68, r: 0.08 },
  mountain: [[0.1, 0.68], [0.1, 0.6], [0.36, 0.36], [0.74, 0.64], [0.74, 0.68]],
  sun: { cx: -1, cy: -1, r: 0 },
  badgeGap: { cx: 0.72, cy: 0.72, r: 0.31 },
  badge: { cx: 0.72, cy: 0.72, r: 0.25 },
  check: { points: [[0.6, 0.72], [0.69, 0.81], [0.84, 0.63]], halfWidth: 0.055 },
};

function insideRoundRect(u, v, { x0, y0, x1, y1, r }) {
  if (u < x0 || u > x1 || v < y0 || v > y1) return false;
  // 只需检查四个角：把点投影到最近的圆角圆心
  const cx = Math.min(Math.max(u, x0 + r), x1 - r);
  const cy = Math.min(Math.max(v, y0 + r), y1 - r);
  return (u - cx) ** 2 + (v - cy) ** 2 <= r * r;
}

function insideCircle(u, v, { cx, cy, r }) {
  return (u - cx) ** 2 + (v - cy) ** 2 <= r * r;
}

// 射线法判断点是否在多边形内
function insidePolygon(u, v, pts) {
  let inside = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const [xi, yi] = pts[i];
    const [xj, yj] = pts[j];
    if (yi > v !== yj > v && u < ((xj - xi) * (v - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

function distToSegment(u, v, [ax, ay], [bx, by]) {
  const dx = bx - ax;
  const dy = by - ay;
  const t = Math.max(0, Math.min(1, ((u - ax) * dx + (v - ay) * dy) / (dx * dx + dy * dy)));
  return Math.hypot(u - (ax + t * dx), v - (ay + t * dy));
}

function onPolyline(u, v, { points, halfWidth }) {
  for (let i = 0; i < points.length - 1; i++) {
    if (distToSegment(u, v, points[i], points[i + 1]) <= halfWidth) return true;
  }
  return false;
}

function bgColor(v) {
  const t = Math.min(1, Math.max(0, v));
  return COLORS.tealTop.map((c, i) => Math.round(c + (COLORS.tealBottom[i] - c) * t));
}

/** 返回采样点的颜色（不透明）或 null（透明）。图层从上往下判断。 */
function shade(u, v, g) {
  if (!insideRoundRect(u, v, g.bg)) return null;
  if (insideCircle(u, v, g.badge)) {
    return onPolyline(u, v, g.check) ? COLORS.white : COLORS.coral;
  }
  if (insideCircle(u, v, g.badgeGap)) return bgColor(v);
  if (insideRoundRect(u, v, g.card)) {
    if (insidePolygon(u, v, g.mountain)) return COLORS.mountain;
    if (insideCircle(u, v, g.sun)) return COLORS.coral;
    return COLORS.white;
  }
  return bgColor(v);
}

function renderIcon(size) {
  const samples = size <= 32 ? 8 : 5; // 小尺寸用更密的采样，边缘更干净
  const geometry = size <= 16 ? GEOMETRY_SMALL : GEOMETRY;
  const rgba = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      let r = 0;
      let gr = 0;
      let b = 0;
      let a = 0;
      for (let sy = 0; sy < samples; sy++) {
        for (let sx = 0; sx < samples; sx++) {
          const u = (x + (sx + 0.5) / samples) / size;
          const v = (y + (sy + 0.5) / samples) / size;
          const c = shade(u, v, geometry);
          if (c) {
            r += c[0];
            gr += c[1];
            b += c[2];
            a += 1;
          }
        }
      }
      const i = (y * size + x) * 4;
      if (a > 0) {
        rgba[i] = Math.round(r / a);
        rgba[i + 1] = Math.round(gr / a);
        rgba[i + 2] = Math.round(b / a);
        rgba[i + 3] = Math.round((a / (samples * samples)) * 255);
      }
    }
  }
  return encodePng(size, size, rgba);
}

/** 用同一份几何数据输出 SVG（官网 favicon 与 Logo） */
function renderSvg() {
  const g = GEOMETRY;
  const s = (n) => +(n * 64).toFixed(2);
  const hex = (c) => '#' + c.map((n) => n.toString(16).padStart(2, '0')).join('');
  const rr = ({ x0, y0, x1, y1, r }) =>
    `x="${s(x0)}" y="${s(y0)}" width="${s(x1 - x0)}" height="${s(y1 - y0)}" rx="${s(r)}"`;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64" role="img" aria-label="拾图 PicPick">
  <defs>
    <linearGradient id="pp-bg" x1="0" y1="0" x2="0" y2="64" gradientUnits="userSpaceOnUse">
      <stop offset="0" stop-color="${hex(COLORS.tealTop)}"/>
      <stop offset="1" stop-color="${hex(COLORS.tealBottom)}"/>
    </linearGradient>
    <clipPath id="pp-card"><rect ${rr(g.card)}/></clipPath>
  </defs>
  <rect ${rr(g.bg)} fill="url(#pp-bg)"/>
  <rect ${rr(g.card)} fill="#fff"/>
  <g clip-path="url(#pp-card)">
    <polygon points="${g.mountain.map(([x, y]) => `${s(x)},${s(y)}`).join(' ')}" fill="${hex(COLORS.mountain)}"/>
    <circle cx="${s(g.sun.cx)}" cy="${s(g.sun.cy)}" r="${s(g.sun.r)}" fill="${hex(COLORS.coral)}"/>
  </g>
  <circle cx="${s(g.badgeGap.cx)}" cy="${s(g.badgeGap.cy)}" r="${s(g.badgeGap.r)}" fill="url(#pp-bg)"/>
  <circle cx="${s(g.badge.cx)}" cy="${s(g.badge.cy)}" r="${s(g.badge.r)}" fill="${hex(COLORS.coral)}"/>
  <polyline points="${g.check.points.map(([x, y]) => `${s(x)},${s(y)}`).join(' ')}" fill="none" stroke="#fff" stroke-width="${s(g.check.halfWidth * 2)}" stroke-linecap="round" stroke-linejoin="round"/>
</svg>
`;
}

function write(relPath, data) {
  const abs = join(ROOT, relPath);
  mkdirSync(dirname(abs), { recursive: true });
  writeFileSync(abs, data);
  console.log(`已生成 ${relPath}（${data.length} 字节）`);
}

for (const size of [16, 32, 48, 128]) {
  write(`extension/icons/icon${size}.png`, renderIcon(size));
}
write('docs/assets/img/favicon-32.png', renderIcon(32));
write('docs/assets/img/apple-touch-icon.png', renderIcon(180));
write('docs/assets/img/logo.svg', Buffer.from(renderSvg(), 'utf8'));
