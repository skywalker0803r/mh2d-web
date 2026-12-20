// 火山鬥技場背景：玄武岩地磚 + 刻紋同心圓 + 岩牆 + 流動岩漿（調色盤循環）+ 火盆
import { PixelCanvas, ramp, light, rng, makeNoise, parseColor, bayer } from './pixel';
import { OUTLINE } from './sprites';

export const BUF_W = 640;
export const BUF_H = 360;
/** 背景四周多畫的邊（給鏡頭震動用） */
export const BG_MARGIN = 8;
export const LAVA_FRAMES = 8;

const LAVA_RAMP = ['#2a0a0c', '#4a1410', '#7a1e10', '#b33a10', '#ef6a14', '#ffa22a', '#ffd25a', '#fff1a8'];
const CRUST = ['#140d12', '#22171d', '#33232a'];
const FLOOR = ['#26212d', '#2f2937', '#3a3343', '#463e50', '#544a5f'];

export interface ArenaGeom { cx: number; cy: number; r: number }

export function buildArena(g: ArenaGeom): HTMLCanvasElement[] {
  const W = BUF_W + BG_MARGIN * 2;
  const H = BUF_H + BG_MARGIN * 2;
  const cx = g.cx + BG_MARGIN, cy = g.cy + BG_MARGIN, R = g.r;
  const noise = makeNoise(3, 128);
  const noise2 = makeNoise(9, 128);
  const r = rng(42);

  // ── 地面（靜態）──
  const floor = new PixelCanvas(W, H);
  const T = 12; // 地磚大小
  const tileTone = new Map<string, number>();
  const tone = (tx: number, ty: number) => {
    const k = `${tx},${ty}`;
    if (!tileTone.has(k)) tileTone.set(k, r());
    return tileTone.get(k)!;
  };
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const dx = x + 0.5 - cx, dy = y + 0.5 - cy;
      const d = Math.hypot(dx, dy);
      if (d > R + 2) continue;
      const tx = Math.floor((x - cx) / T), ty = Math.floor((y - cy) / T);
      const lx = ((x - cx) % T + T) % T, ly = ((y - cy) % T + T) % T;
      // 錯縫：奇數列偏移半塊
      const off = (ty & 1) ? T / 2 : 0;
      const lx2 = ((x - cx + off) % T + T) % T;
      const tx2 = Math.floor((x - cx + off) / T);
      void lx; void tx;
      let t = 0.35 + tone(tx2, ty) * 0.35 + (noise(x / 9, y / 9, 2) - 0.5) * 0.35;
      // 磚縫
      if (ly === 0 || lx2 === 0) t = 0.02;
      else if (ly === 1 || lx2 === 1) t += 0.18; // 磚面受光邊
      else if (ly === T - 1 || lx2 === T - 1) t -= 0.12;
      // 邊緣陰影（往牆邊變暗）
      t -= Math.max(0, (d - (R - 22)) / 22) * 0.45;
      // 中央微亮
      t += Math.max(0, 1 - d / (R * 0.6)) * 0.12;
      floor.set(x, y, ramp(FLOOR, t, x, y));
      // 焦痕
      if (noise2(x / 14, y / 14, 3) > 0.66 && ly > 1 && lx2 > 1) floor.set(x, y, bayer(x, y) < 0.5 ? FLOOR[0] : FLOOR[1]);
    }
  }
  // 刻紋同心圓（世界 80/160/240px = 緩衝 40/80/120）
  for (const rr of [40, 80, 120]) {
    const steps = Math.ceil(rr * 2 * Math.PI * 1.5);
    for (let i = 0; i < steps; i++) {
      const a = (i / steps) * Math.PI * 2;
      const x = Math.round(cx + Math.cos(a) * rr), y = Math.round(cy + Math.sin(a) * rr);
      floor.set(x, y, '#1b1720');
      floor.set(Math.round(cx + Math.cos(a) * (rr + 1)), Math.round(cy + Math.sin(a) * (rr + 1)), '#5d5368');
    }
    // 刻度
    for (let k = 0; k < 16; k++) {
      const a = (k / 16) * Math.PI * 2;
      for (let s = -2; s <= 2; s++) {
        floor.set(Math.round(cx + Math.cos(a) * (rr + s)), Math.round(cy + Math.sin(a) * (rr + s)), '#1b1720');
      }
    }
  }
  // 十字參考線（淡）
  for (let s = -R + 6; s <= R - 6; s += 2) {
    if (Math.abs(s) < 16) continue;
    floor.set(Math.round(cx + s), Math.round(cy), '#24202b');
    floor.set(Math.round(cx), Math.round(cy + s), '#24202b');
  }
  // 中央紋章：熔岩符文
  for (let a = 0; a < Math.PI * 2; a += 0.02) {
    floor.set(Math.round(cx + Math.cos(a) * 16), Math.round(cy + Math.sin(a) * 16), '#a8320f');
    floor.set(Math.round(cx + Math.cos(a) * 15), Math.round(cy + Math.sin(a) * 15), '#4a1410');
  }
  for (let k = 0; k < 8; k++) {
    const a = (k / 8) * Math.PI * 2 + Math.PI / 8;
    floor.line(cx + Math.cos(a) * 6, cy + Math.sin(a) * 6, cx + Math.cos(a) * 13, cy + Math.sin(a) * 13, k % 2 ? '#7a1e10' : '#ef6a14');
  }
  floor.poly([[cx, cy - 5], [cx + 5, cy], [cx, cy + 5], [cx - 5, cy]], '#ef6a14');
  floor.poly([[cx, cy - 3], [cx + 3, cy], [cx, cy + 3], [cx - 3, cy]], '#ffd25a');

  // ── 岩牆（依 y 排序的巨石）──
  const stones: { x: number; y: number; rx: number; ry: number; seed: number }[] = [];
  const n = 66;
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2 + r() * 0.03;
    const rad = R + 8 + r() * 2;
    stones.push({ x: cx + Math.cos(a) * rad, y: cy + Math.sin(a) * rad, rx: 10 + r() * 3, ry: 8 + r() * 3, seed: i });
  }
  stones.sort((a, b) => a.y - b.y);
  const ROCKW = ['#140f17', '#231b27', '#352a3a', '#4c3f52', '#66586b'];
  const wall = new PixelCanvas(W, H);
  for (const s of stones) {
    const ox = (s.x - cx), oy = (s.y - cy);
    const od = Math.hypot(ox, oy) || 1;
    const stone = new PixelCanvas(W, H);
    stone.ellipse(s.x, s.y, s.rx, s.ry, (x, y) => {
      const nx = (x + 0.5 - s.x) / s.rx, ny = (y + 0.5 - s.y) / s.ry;
      let t = light(nx, ny, 0.45);
      // 外側受岩漿照亮（暖色邊光）
      const rim = (nx * ox + ny * oy) / od;
      if (rim > 0.55) return ramp(['#7a1e10', '#c2410c', '#ef6a14'], (rim - 0.55) * 2.2, x, y);
      t += (noise(x / 4, y / 4, 1) - 0.5) * 0.25;
      return ramp(ROCKW, t, x, y);
    });
    stone.outline(OUTLINE);
    wall.stamp(stone, 0, 0);
  }

  // ── 火盆位置 ──
  const braziers = [0.25, 0.75, 1.25, 1.75].map((k) => {
    const a = k * Math.PI;
    return { x: Math.round(cx + Math.cos(a) * (R + 8)), y: Math.round(cy + Math.sin(a) * (R + 8)) };
  });
  const bowl = new PixelCanvas(W, H);
  for (const b of braziers) {
    bowl.rect(b.x - 3, b.y - 6, 7, 10, (x, y) => ramp(['#231b27', '#3d3442', '#5d5368'], 0.8 - (x - b.x + 3) * 0.12, x, y));
    bowl.ellipse(b.x + 0.5, b.y - 7, 7, 3, (x, y) => ramp(['#231b27', '#4c3f52', '#7a6c80'], 0.7 - (y - b.y + 7) * 0.2, x, y));
    bowl.ellipse(b.x + 0.5, b.y - 8, 5, 1.6, '#ef6a14');
  }
  bowl.outline(OUTLINE);

  const staticLayer = new PixelCanvas(W, H);
  staticLayer.stamp(floor, 0, 0);
  staticLayer.stamp(wall, 0, 0);
  staticLayer.stamp(bowl, 0, 0);
  const staticCv = staticLayer.toCanvas();

  // ── 岩漿（調色盤循環）──
  const field = new Float32Array(W * H);
  const crust = new Float32Array(W * H);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    // 斜向拉伸讓岩漿有流動方向感
    field[y * W + x] = noise((x + y * 0.4) / 34, (y - x * 0.15) / 18, 4);
    crust[y * W + x] = noise2(x / 22, y / 22, 3);
  }
  const lavaRGB = LAVA_RAMP.map(parseColor);
  const crustRGB = CRUST.map(parseColor);
  const frames: HTMLCanvasElement[] = [];
  for (let f = 0; f < LAVA_FRAMES; f++) {
    const cv = document.createElement('canvas');
    cv.width = W; cv.height = H;
    const ctx = cv.getContext('2d')!;
    const img = ctx.createImageData(W, H);
    const shift = f / LAVA_FRAMES;
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      const i = y * W + x;
      const c = crust[i];
      // 四角暗角
      const vx = (x / W - 0.5) * 2, vy = (y / H - 0.5) * 2;
      const vig = Math.max(0, Math.hypot(vx * 0.85, vy) - 0.75) * 1.3;
      let rgb: number[];
      if (c > 0.53) {
        const k = Math.min(2, Math.floor((c - 0.53) * 12));
        rgb = crustRGB[c < 0.545 ? 0 : k];
        if (c < 0.545 && ((x + y + f) & 3) === 0) rgb = lavaRGB[3];
      } else {
        let v = (field[i] * 3 + shift) % 1;
        v = 1 - Math.abs(v * 2 - 1); // 三角波：亮暗流動
        v = v * 0.45 + (0.53 - c) * 0.45 - 0.02; // 靠近岩殼較暗
        v -= vig * 1.2;
        const idx = Math.max(0, Math.min(LAVA_RAMP.length - 1, Math.floor(v * LAVA_RAMP.length + (bayer(x, y) - 0.5))));
        rgb = lavaRGB[idx];
      }
      img.data[i * 4] = rgb[0];
      img.data[i * 4 + 1] = rgb[1];
      img.data[i * 4 + 2] = rgb[2];
      img.data[i * 4 + 3] = 255;
    }
    ctx.putImageData(img, 0, 0);
    ctx.drawImage(staticCv, 0, 0);
    // 火盆火焰（逐格動畫）
    for (const b of braziers) drawFlame(ctx, b.x, b.y - 9, f);
    frames.push(cv);
  }
  return frames;
}

function drawFlame(ctx: CanvasRenderingContext2D, x: number, y: number, f: number) {
  const r = rng(f * 7 + x);
  const cols = ['#b33a10', '#ef6a14', '#ffa22a', '#ffd25a', '#fff1a8'];
  const h = 9 + ((f * 3) % 4);
  for (let j = 0; j < h; j++) {
    const w = Math.max(1, Math.round((1 - j / h) * 4 + r() * 1.5));
    const sway = Math.round(Math.sin((f / LAVA_FRAMES) * Math.PI * 2 + j * 0.6) * (j / h) * 2);
    for (let i = -w; i <= w; i++) {
      const core = 1 - Math.abs(i) / (w + 1) - j / h * 0.6;
      ctx.fillStyle = cols[Math.max(0, Math.min(4, Math.floor(core * 5)))];
      ctx.fillRect(x + i + sway, y - j, 1, 1);
    }
  }
}
