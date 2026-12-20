// 像素繪圖工具：在小型點陣上畫形狀、抖色、自動描邊，再轉成 Canvas 供遊戲使用
export type Color = string | null;
export type Paint = Color | ((x: number, y: number) => Color);

/** 4×4 Bayer 矩陣（0~15），用於有序抖色 */
const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];
export function bayer(x: number, y: number) {
  return (BAYER[(y & 3) * 4 + (x & 3)] + 0.5) / 16;
}

/** 依強度 t(0~1) 從色階中取色，帶有序抖色，產生 16-bit 風格漸層 */
export function ramp(colors: string[], t: number, x: number, y: number): string {
  const n = colors.length;
  const f = Math.max(0, Math.min(0.9999, t)) * (n - 1);
  const i = Math.floor(f);
  // 只在色帶交界的窄區間抖色，其餘為乾淨色塊
  const frac = Math.max(0, Math.min(1, (f - i - 0.32) / 0.36));
  return frac > bayer(x, y) && i + 1 < n ? colors[i + 1] : colors[i];
}

/** 由法向量算光照（光源左上），回傳 0~1 */
export function light(nx: number, ny: number, ambient = 0.45) {
  const lx = -0.55, ly = -0.83;
  const d = nx * lx + ny * ly;
  return Math.max(0, Math.min(1, ambient + d * 0.55));
}

/** 可重現的亂數（mulberry32） */
export function rng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** 值雜訊（可平鋪週期 period） */
export function makeNoise(seed: number, period = 256) {
  const r = rng(seed);
  const N = period;
  const grid = new Float32Array(N * N);
  for (let i = 0; i < grid.length; i++) grid[i] = r();
  const at = (x: number, y: number) => grid[(((y % N) + N) % N) * N + (((x % N) + N) % N)];
  const smooth = (t: number) => t * t * (3 - 2 * t);
  const n2 = (x: number, y: number) => {
    const xi = Math.floor(x), yi = Math.floor(y);
    const xf = smooth(x - xi), yf = smooth(y - yi);
    const a = at(xi, yi), b = at(xi + 1, yi), c = at(xi, yi + 1), d = at(xi + 1, yi + 1);
    return a + (b - a) * xf + (c - a) * yf + (a - b - c + d) * xf * yf;
  };
  return (x: number, y: number, oct = 3) => {
    let v = 0, amp = 0.5, f = 1, tot = 0;
    for (let o = 0; o < oct; o++) {
      v += n2(x * f, y * f) * amp;
      tot += amp;
      amp *= 0.5;
      f *= 2;
    }
    return v / tot;
  };
}

export class PixelCanvas {
  data: Color[];
  constructor(public w: number, public h: number) {
    this.data = new Array(w * h).fill(null);
  }
  get(x: number, y: number): Color {
    if (x < 0 || y < 0 || x >= this.w || y >= this.h) return null;
    return this.data[y * this.w + x];
  }
  set(x: number, y: number, c: Color) {
    x |= 0; y |= 0;
    if (x < 0 || y < 0 || x >= this.w || y >= this.h || c === undefined) return;
    this.data[y * this.w + x] = c;
  }
  private paint(x: number, y: number, p: Paint) {
    const c = typeof p === 'function' ? p(x, y) : p;
    if (c !== null) this.set(x, y, c);
  }
  rect(x: number, y: number, w: number, h: number, p: Paint) {
    for (let j = y; j < y + h; j++) for (let i = x; i < x + w; i++) this.paint(i, j, p);
  }
  /** 實心橢圓；paint 若為函式會收到像素座標 */
  ellipse(cx: number, cy: number, rx: number, ry: number, p: Paint) {
    for (let y = Math.floor(cy - ry); y <= Math.ceil(cy + ry); y++) {
      for (let x = Math.floor(cx - rx); x <= Math.ceil(cx + rx); x++) {
        const dx = (x + 0.5 - cx) / rx, dy = (y + 0.5 - cy) / ry;
        if (dx * dx + dy * dy <= 1) this.paint(x, y, p);
      }
    }
  }
  /** 有光影的橢圓體：colors 由暗到亮 */
  shadedEllipse(cx: number, cy: number, rx: number, ry: number, colors: string[], ambient = 0.45) {
    this.ellipse(cx, cy, rx, ry, (x, y) => {
      const nx = (x + 0.5 - cx) / rx, ny = (y + 0.5 - cy) / ry;
      return ramp(colors, light(nx, ny, ambient), x, y);
    });
  }
  /** 實心多邊形（掃描線、奇偶規則） */
  poly(pts: [number, number][], p: Paint) {
    let minY = Infinity, maxY = -Infinity;
    for (const [, y] of pts) { minY = Math.min(minY, y); maxY = Math.max(maxY, y); }
    for (let y = Math.floor(minY); y <= Math.ceil(maxY); y++) {
      const sy = y + 0.5;
      const xs: number[] = [];
      for (let i = 0; i < pts.length; i++) {
        const [x0, y0] = pts[i];
        const [x1, y1] = pts[(i + 1) % pts.length];
        if ((y0 <= sy && y1 > sy) || (y1 <= sy && y0 > sy)) xs.push(x0 + ((sy - y0) / (y1 - y0)) * (x1 - x0));
      }
      xs.sort((a, b) => a - b);
      for (let k = 0; k + 1 < xs.length; k += 2) {
        for (let x = Math.round(xs[k]); x < Math.round(xs[k + 1]); x++) this.paint(x, y, p);
      }
    }
  }
  line(x0: number, y0: number, x1: number, y1: number, p: Paint) {
    x0 = Math.round(x0); y0 = Math.round(y0); x1 = Math.round(x1); y1 = Math.round(y1);
    const dx = Math.abs(x1 - x0), dy = -Math.abs(y1 - y0);
    const sx = x0 < x1 ? 1 : -1, sy = y0 < y1 ? 1 : -1;
    let err = dx + dy;
    for (;;) {
      this.paint(x0, y0, p);
      if (x0 === x1 && y0 === y1) break;
      const e2 = 2 * err;
      if (e2 >= dy) { err += dy; x0 += sx; }
      if (e2 <= dx) { err += dx; y0 += sy; }
    }
  }
  /** 外描邊：透明且鄰接實心像素處塗上 c（4 鄰域） */
  outline(c: string) {
    const out = this.data.slice();
    for (let y = 0; y < this.h; y++) {
      for (let x = 0; x < this.w; x++) {
        if (this.get(x, y) !== null) continue;
        if (this.get(x - 1, y) || this.get(x + 1, y) || this.get(x, y - 1) || this.get(x, y + 1)) out[y * this.w + x] = c;
      }
    }
    this.data = out;
  }
  /** 疊上另一張（透明處略過） */
  stamp(src: PixelCanvas, ox: number, oy: number) {
    for (let y = 0; y < src.h; y++) for (let x = 0; x < src.w; x++) {
      const c = src.data[y * src.w + x];
      if (c) this.set(ox + x, oy + y, c);
    }
  }
  /** 從字元圖建立：pal 將字元對應到顏色，'.' 或空白為透明 */
  static fromGrid(rows: string[], pal: Record<string, string>) {
    const w = Math.max(...rows.map((r) => r.length));
    const pc = new PixelCanvas(w, rows.length);
    rows.forEach((row, y) => {
      for (let x = 0; x < row.length; x++) {
        const ch = row[x];
        if (ch !== '.' && ch !== ' ' && pal[ch]) pc.set(x, y, pal[ch]);
      }
    });
    return pc;
  }
  map(fn: (c: string, x: number, y: number) => Color) {
    const pc = new PixelCanvas(this.w, this.h);
    for (let y = 0; y < this.h; y++) for (let x = 0; x < this.w; x++) {
      const c = this.data[y * this.w + x];
      if (c) pc.data[y * this.w + x] = fn(c, x, y);
    }
    return pc;
  }
  toCanvas(): HTMLCanvasElement {
    const cv = document.createElement('canvas');
    cv.width = this.w;
    cv.height = this.h;
    const ctx = cv.getContext('2d')!;
    const img = ctx.createImageData(this.w, this.h);
    for (let i = 0; i < this.data.length; i++) {
      const c = this.data[i];
      if (!c) continue;
      const [r, g, b, a] = parseColor(c);
      img.data[i * 4] = r;
      img.data[i * 4 + 1] = g;
      img.data[i * 4 + 2] = b;
      img.data[i * 4 + 3] = a;
    }
    ctx.putImageData(img, 0, 0);
    return cv;
  }
}

const colorCache = new Map<string, [number, number, number, number]>();
export function parseColor(c: string): [number, number, number, number] {
  let v = colorCache.get(c);
  if (v) return v;
  if (c.startsWith('#')) {
    const h = c.slice(1);
    const full = h.length === 3 ? h.split('').map((ch) => ch + ch).join('') : h;
    v = [parseInt(full.slice(0, 2), 16), parseInt(full.slice(2, 4), 16), parseInt(full.slice(4, 6), 16),
      full.length >= 8 ? parseInt(full.slice(6, 8), 16) : 255];
  } else {
    const m = c.match(/rgba?\(([^)]+)\)/);
    const p = m ? m[1].split(',').map((s) => parseFloat(s)) : [255, 0, 255, 1];
    v = [p[0], p[1], p[2], Math.round((p[3] ?? 1) * 255)];
  }
  colorCache.set(c, v);
  return v;
}

/** 產生純色剪影（受擊閃白用） */
export function silhouette(src: HTMLCanvasElement, color: string): HTMLCanvasElement {
  const cv = document.createElement('canvas');
  cv.width = src.width;
  cv.height = src.height;
  const ctx = cv.getContext('2d')!;
  ctx.drawImage(src, 0, 0);
  ctx.globalCompositeOperation = 'source-in';
  ctx.fillStyle = color;
  ctx.fillRect(0, 0, cv.width, cv.height);
  return cv;
}
