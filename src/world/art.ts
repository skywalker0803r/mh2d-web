// 開放世界像素美術：分塊快取的地表、障礙物、帳篷、採集點（全部程式繪製）
import { PixelCanvas, ramp, bayer, rng } from '../art/pixel';
import { OUTLINE } from '../art/sprites';
import { PX, blit } from '../art/draw';
import type { World, BiomeId, Obstacle, Outpost, GatherNode } from './world';

/** 地表分塊大小（世界單位）；緩衝像素 = /PX */
export const CHUNK = 512;
const CP = CHUNK / PX;

type RGB = [number, number, number];
const hex = (h: string): RGB => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)];

const GROUND: Record<BiomeId, RGB[]> = {
  lava: ['#1a1316', '#21181c', '#2a1f24', '#33262b'].map(hex),
  thunder: ['#121d18', '#17251e', '#1d2e25', '#24392d'].map(hex),
  azure: ['#121725', '#192032', '#212a40', '#2b3650', '#36435f'].map(hex),
};
const ACCENT: Record<BiomeId, RGB[]> = {
  lava: ['#5a2010', '#a3360f', '#ff7a1a'].map(hex), // 岩漿裂縫
  thunder: ['#2f4a2c', '#3f6238', '#e8c547'].map(hex), // 草叢、黃花
  azure: ['#3a4a6c', '#6f8fb8', '#cfe6ff'].map(hex), // 霜、碎晶
};
const VOID: RGB = hex('#0a0810');
const DIRT: RGB[] = ['#2c2420', '#352b25', '#3e322a'].map(hex);

/** 地表分塊快取（LRU） */
export class GroundCache {
  private cache = new Map<string, HTMLCanvasElement>();
  constructor(private world: World) {}

  get(cx: number, cy: number): HTMLCanvasElement {
    const k = `${cx},${cy}`;
    let c = this.cache.get(k);
    if (c) {
      this.cache.delete(k);
      this.cache.set(k, c);
      return c;
    }
    c = this.build(cx, cy);
    this.cache.set(k, c);
    if (this.cache.size > 48) this.cache.delete(this.cache.keys().next().value!);
    return c;
  }

  private build(cx: number, cy: number): HTMLCanvasElement {
    const w = this.world;
    const cv = document.createElement('canvas');
    cv.width = cv.height = CP;
    const g = cv.getContext('2d')!;
    const img = g.createImageData(CP, CP);
    const d = img.data;
    const ox = cx * CHUNK, oy = cy * CHUNK;
    const R2 = w.radius * w.radius;
    // 營地周圍的泥土地
    const camps = w.outposts.filter((o) => Math.abs(o.x - (ox + CHUNK / 2)) < CHUNK + 300 && Math.abs(o.y - (oy + CHUNK / 2)) < CHUNK + 300);
    for (let py = 0; py < CP; py++) {
      for (let px = 0; px < CP; px++) {
        const x = ox + px * PX, y = oy + py * PX;
        const i = (py * CP + px) * 4;
        let col: RGB;
        const r2 = x * x + y * y;
        if (r2 > R2) {
          // 世界邊緣外：深色霧
          const t = Math.min(1, (Math.sqrt(r2) - w.radius) / 300);
          const b = w.biomeAt(x, y);
          col = mix(GROUND[b][0], VOID, t > bayer(px, py) * 0.6 + 0.2 ? 1 : 0.5);
        } else {
          const b = w.biomeAt(x, y);
          const n = w.noiseAt(x / 260, y / 260, 3);
          const fine = w.noiseAt(x / 40 + 99, y / 40 + 7, 1);
          const pal = GROUND[b];
          const t = Math.max(0, Math.min(0.999, n * 1.1 - 0.05 + (fine - 0.5) * 0.25));
          const f = t * (pal.length - 1);
          const k = Math.floor(f);
          col = (f - k > bayer(px, py) && k + 1 < pal.length) ? pal[k + 1] : pal[k];
          // 地形點綴
          const acc = ACCENT[b];
          if (b === 'lava') {
            // 細細的暗紅裂縫（可以走過，不能畫得像牆或熔岩池）
            const ridge = Math.abs(w.noiseAt(x / 170 + 31, y / 170 - 17, 2) - 0.5);
            if (ridge < 0.004 && fine > 0.45) col = acc[1];
            else if (ridge < 0.009) col = acc[0];
          } else if (b === 'thunder') {
            const h = hash(px + cx * CP, py + cy * CP);
            if (fine > 0.68 && h < 0.18) col = acc[(h < 0.05 ? 1 : 0)];
            if (h > 0.9993) col = acc[2];
          } else {
            const h = hash(px + cx * CP, py + cy * CP);
            // 岩盤紋路
            const vein = Math.abs(w.noiseAt(x / 120 - 5, y / 120 + 11, 2) - 0.5);
            if (vein < 0.01) col = GROUND.azure[0];
            if (n > 0.6 && h < 0.08) col = acc[0];
            if (h > 0.9992) col = acc[h > 0.9997 ? 2 : 1];
          }
          for (const o of camps) {
            const dd = Math.hypot(x - o.x, y - o.y);
            const rr = o.main ? 230 : 150;
            if (dd < rr) {
              const tt = 1 - dd / rr;
              if (tt > bayer(px, py) * 0.5) col = DIRT[Math.min(2, Math.floor(fine * 3))];
            }
          }
        }
        d[i] = col[0]; d[i + 1] = col[1]; d[i + 2] = col[2]; d[i + 3] = 255;
      }
    }
    g.putImageData(img, 0, 0);
    // 平的障礙物（熔岩池）烤進地表
    for (const o of w.obstaclesIn(ox - 120, oy - 120, ox + CHUNK + 120, oy + CHUNK + 120)) {
      if (!o.flat) continue;
      const s = obstacleSprite(o);
      g.imageSmoothingEnabled = false;
      g.drawImage(s, Math.round((o.x - ox) / PX - s.width / 2), Math.round((o.y - oy) / PX - s.height / 2));
    }
    return cv;
  }
}

function mix(a: RGB, b: RGB, t: number): RGB {
  return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t].map(Math.round) as RGB;
}
function hash(x: number, y: number) {
  let h = Math.imul(x, 374761393) + Math.imul(y, 668265263);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

// ───────────────────────── 障礙物 ─────────────────────────
const BASALT = ['#141015', '#1f1920', '#2d2430', '#3e3342', '#55485a'];
const LAVA = ['#5a1a0a', '#a3360f', '#ef6a14', '#ffb347', '#fff0b0'];
const CRUST = ['#1a1214', '#2a1d1f'];
const BARK = ['#1c130e', '#2e2016', '#45301f'];
const LEAF = ['#0c1a16', '#14291f', '#1f3d2b', '#2e5638', '#4a7a47'];
const STONE = ['#1c1e22', '#2a2d33', '#3b3f47', '#525864', '#6e7684'];
const MOSS = ['#22341f', '#33502c'];
const CRYS = ['#10223a', '#1f4a78', '#3a82c4', '#7fc8f4', '#e4f6ff'];
const PILLAR = ['#161a26', '#212838', '#2f3a50', '#425170', '#5c6f94'];

const spriteCache = new Map<string, HTMLCanvasElement>();
export function obstacleSprite(o: Obstacle): HTMLCanvasElement {
  const k = `${o.kind}|${Math.round(o.r / 6)}|${o.variant}`;
  let c = spriteCache.get(k);
  if (c) return c;
  const R = rng(Math.round(o.r * 13) + o.variant * 977 + o.kind.length * 31);
  const r = o.r / PX; // 緩衝像素
  let pc: PixelCanvas;
  switch (o.kind) {
    case 'rock': {
      const w = Math.ceil(r * 2.3) + 4, h = Math.ceil(r * 2.1) + 4;
      pc = new PixelCanvas(w, h);
      const cx = w / 2, cy = h - r * 0.75 - 2;
      pc.ellipse(cx, cy, r * 1.08, r * 0.82, (x, y) => {
        const nx = (x - cx) / (r * 1.08), ny = (y - cy) / (r * 0.82);
        const facet = Math.floor((Math.atan2(ny, nx) + Math.PI) / (Math.PI / 3));
        const t = 0.55 - nx * 0.25 - ny * 0.35 + (facet % 2) * 0.08 + (R() - 0.5) * 0.04;
        return ramp(BASALT, t, x, y);
      });
      // 岩漿縫
      for (let i = 0; i < 2; i++) {
        const x0 = cx + (R() - 0.5) * r, y0 = cy + (R() - 0.3) * r * 0.5;
        pc.line(Math.round(x0), Math.round(y0), Math.round(x0 + (R() - 0.5) * r * 0.8), Math.round(y0 + r * 0.35), i ? LAVA[1] : LAVA[2]);
      }
      pc.outline(OUTLINE);
      break;
    }
    case 'lavapool': {
      const w = Math.ceil(r * 2.4) + 2, h = Math.ceil(r * 1.6) + 2;
      pc = new PixelCanvas(w, h);
      const cx = w / 2, cy = h / 2;
      pc.ellipse(cx, cy, r * 1.15, r * 0.75, (x, y) => ramp(CRUST, 0.5 + (R() - 0.5) * 0.4, x, y));
      pc.ellipse(cx, cy, r * 0.98, r * 0.6, (x, y) => {
        const dd = Math.hypot((x - cx) / (r * 0.98), (y - cy) / (r * 0.6));
        return ramp(LAVA, 1 - dd * 0.85 + (R() - 0.5) * 0.06, x, y);
      });
      break;
    }
    case 'tree': {
      const cr = r * 1.55; // 樹冠
      const w = Math.ceil(cr * 2) + 4, h = Math.ceil(cr * 2 + r * 1.4) + 4;
      pc = new PixelCanvas(w, h);
      const cx = w / 2, base = h - 2;
      pc.rect(Math.round(cx - r * 0.28), Math.round(base - r * 1.6), Math.max(2, Math.round(r * 0.56)), Math.round(r * 1.6), (x, y) => ramp(BARK, x < cx ? 0.3 : 0.7, x, y));
      const ccy = base - r * 1.4 - cr * 0.75;
      for (let i = 0; i < 4; i++) {
        const bx = cx + (i - 1.5) * cr * 0.42 + (R() - 0.5) * 3, by = ccy + (i % 2 ? -cr * 0.22 : cr * 0.12);
        const br = cr * (0.55 + R() * 0.15);
        pc.ellipse(bx, by, br, br * 0.86, (x, y) => {
          const nx = (x - bx) / br, ny = (y - by) / br;
          return ramp(LEAF, 0.62 - nx * 0.3 - ny * 0.45, x, y);
        });
      }
      pc.outline(OUTLINE);
      break;
    }
    case 'boulder': {
      const w = Math.ceil(r * 2.2) + 4, h = Math.ceil(r * 1.9) + 4;
      pc = new PixelCanvas(w, h);
      const cx = w / 2, cy = h - r * 0.8 - 2;
      pc.ellipse(cx, cy, r * 1.05, r * 0.85, (x, y) => {
        const nx = (x - cx) / r, ny = (y - cy) / r;
        if (ny < -0.45 && R() < 0.75) return ramp(MOSS, 0.5 - nx * 0.4, x, y);
        return ramp(STONE, 0.58 - nx * 0.3 - ny * 0.38, x, y);
      });
      pc.outline(OUTLINE);
      break;
    }
    case 'crystal': {
      const w = Math.ceil(r * 2.4) + 4, h = Math.ceil(r * 3.4) + 4;
      pc = new PixelCanvas(w, h);
      const cx = w / 2, base = h - 3;
      const n = 3;
      for (let i = 0; i < n; i++) {
        const sx = cx + (i - 1) * r * 0.62, ht = r * (i === 1 ? 3.0 : 1.9 + R() * 0.5), wd = r * (i === 1 ? 0.62 : 0.46);
        const tilt = (i - 1) * r * 0.35;
        pc.poly([[sx - wd, base], [sx + wd, base], [sx + wd * 0.7 + tilt, base - ht * 0.75], [sx + tilt, base - ht], [sx - wd * 0.7 + tilt, base - ht * 0.75]], (x, y) => {
          const t = 0.5 + (x < sx + tilt * ((base - y) / ht) ? 0.3 : -0.1) + (base - y) / ht * 0.25;
          return ramp(CRYS, t, x, y);
        });
      }
      pc.outline(OUTLINE);
      break;
    }
    default: {
      // 石柱
      const w = Math.ceil(r * 2.2) + 4, h = Math.ceil(r * 3.2) + 4;
      pc = new PixelCanvas(w, h);
      const cx = w / 2, base = h - 2, ht = r * (2.4 + R() * 0.6);
      pc.ellipse(cx, base - r * 0.4, r * 1.05, r * 0.45, (x, y) => ramp(PILLAR, 0.35, x, y));
      pc.rect(Math.round(cx - r * 0.85), Math.round(base - ht), Math.round(r * 1.7), Math.round(ht - r * 0.4), (x, y) => ramp(PILLAR, 0.75 - (x - (cx - r * 0.85)) / (r * 1.7) * 0.5, x, y));
      pc.ellipse(cx, base - ht, r * 0.85, r * 0.35, (x, y) => ramp(PILLAR, 0.92, x, y));
      for (let i = 0; i < 3; i++) pc.set(Math.round(cx - r * 0.5 + R() * r), Math.round(base - ht * (0.3 + R() * 0.5)), CRYS[3]);
      pc.outline(OUTLINE);
    }
  }
  c = pc.toCanvas();
  spriteCache.set(k, c);
  return c;
}

/** 畫一個直立障礙物（底部對齊碰撞圓下緣附近） */
export function drawObstacle(ctx: CanvasRenderingContext2D, o: Obstacle) {
  const s = obstacleSprite(o);
  const foot = o.kind === 'tree' ? o.r * 0.6 : o.kind === 'crystal' || o.kind === 'pillar' ? o.r * 0.5 : o.r * 0.75;
  blit(ctx, s, o.x, o.y + foot, { ay: 1 });
}

// ───────────────────────── 營地、前哨、採集點 ─────────────────────────
const CANVAS = ['#4a3424', '#6b4a30', '#8c6640', '#b08452'];
const CLOTH = ['#5a1e16', '#8a2e1c', '#c2410c'];
let tentMain: HTMLCanvasElement | null = null;
let tentOut: HTMLCanvasElement | null = null;
function buildTent(big: boolean): HTMLCanvasElement {
  const w = big ? 72 : 52, h = big ? 64 : 50;
  const pc = new PixelCanvas(w, h);
  const cx = w / 2, base = h - 3, top = big ? 12 : 12, half = big ? 30 : 21;
  pc.poly([[cx - half, base], [cx, top], [cx + half, base]], (x, y) => ramp(CANVAS, x < cx ? 0.35 + (y - top) / (base - top) * 0.2 : 0.85, x, y));
  pc.poly([[cx - 6, base], [cx, base - (big ? 22 : 16)], [cx + 6, base]], '#1a1222');
  pc.line(cx, top, cx, top - 10, '#2e2016');
  pc.rect(cx + 1, top - 10, big ? 12 : 9, big ? 7 : 5, (x, y) => ramp(CLOTH, (x - cx) / 12, x, y));
  if (big) {
    // 營火
    pc.ellipse(cx + 26, base - 1, 5, 2, '#2e2016');
    pc.poly([[cx + 22, base - 2], [cx + 26, base - 11], [cx + 30, base - 2]], (x, y) => ramp(LAVA, 1 - (base - y) / 12, x, y));
  }
  pc.outline(OUTLINE);
  return pc.toCanvas();
}
export function drawOutpost(ctx: CanvasRenderingContext2D, o: Outpost) {
  if (!tentMain) { tentMain = buildTent(true); tentOut = buildTent(false); }
  blit(ctx, o.main ? tentMain! : tentOut!, o.x, o.y + 20, { ay: 1 });
}

let herbImg: HTMLCanvasElement | null = null;
let bonesImg: HTMLCanvasElement | null = null;
function buildHerb() {
  const pc = new PixelCanvas(18, 16);
  for (let i = 0; i < 5; i++) {
    const a = -Math.PI / 2 + (i - 2) * 0.5;
    pc.line(9, 15, Math.round(9 + Math.cos(a) * 7), Math.round(15 + Math.sin(a) * 9), i % 2 ? '#3f8a3a' : '#5fb04a');
  }
  pc.ellipse(6, 5, 1.6, 1.6, '#ff4a5a');
  pc.ellipse(12, 6, 1.6, 1.6, '#ff4a5a');
  pc.set(6, 4, '#ffd0d6');
  pc.outline(OUTLINE);
  return pc.toCanvas();
}
function buildBones() {
  const pc = new PixelCanvas(24, 14);
  const B = ['#8c7a5e', '#cdb894', '#f2e6c8'];
  pc.ellipse(9, 8, 6, 4, (x, y) => ramp(B, 0.8 - (y - 4) / 10, x, y));
  pc.rect(10, 10, 11, 2, B[1]);
  pc.ellipse(20, 11, 2, 1.5, B[2]);
  pc.set(7, 7, '#1a1222'); pc.set(11, 7, '#1a1222');
  pc.line(3, 12, 8, 3, B[0]);
  pc.outline(OUTLINE);
  return pc.toCanvas();
}
export function drawNode(ctx: CanvasRenderingContext2D, n: GatherNode, time: number) {
  if (n.taken) return;
  if (!herbImg) { herbImg = buildHerb(); bonesImg = buildBones(); }
  const img = n.kind === 'herb' ? herbImg! : bonesImg!;
  // 微微閃爍的提示光點
  const glow = Math.floor(time * 3 + n.id) % 4 === 0;
  if (glow) {
    ctx.fillStyle = n.kind === 'herb' ? '#9fff9a' : '#ffe9b0';
    ctx.fillRect(Math.round(n.x / PX) * PX + 10, Math.round((n.y - 30) / PX) * PX, PX * 2, PX * 2);
  }
  blit(ctx, img, n.x, n.y + 10, { ay: 1 });
}
