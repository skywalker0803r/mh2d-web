// 所有角色 / 魔物 / 道具 / 圖示的像素圖（全部程式產生，無外部圖檔）
import { PixelCanvas, ramp, light, silhouette, rng } from './pixel';

export const OUTLINE = '#1a1222';

// ───────────────────────── 獵人 ─────────────────────────
const HUNTER_PAL: Record<string, string> = {
  k: OUTLINE,
  h: '#2c4670', H: '#4a74ad', L: '#9cc4ee', // 頭盔
  S: '#f2c194', s: '#c2825c', // 皮膚
  R: '#d8463f', r: '#8c2232', // 圍巾
  a: '#3c4152', A: '#6b7488', W: '#b7c0cf', // 鎧甲
  b: '#573519', B: '#8c5b31', g: '#e6b63d', // 皮革 / 金
  p: '#3a3346', P: '#5a4f6a', // 褲
  o: '#2a1a12', O: '#6a4228', // 靴
  e: '#1a1222',
};

// 16 × 15 上半身
const H_DOWN = [
  '.....kkkkkk.....',
  '....kHLLLLHk....',
  '...kHHLLLLHHk...',
  '...kHHHHHHHHk...',
  '..khHHHHHHHHhk..',
  '..khhhhhhhhhhk..',
  '..kkSSSSSSSSkk..',
  '...kSeSSSSeSk...',
  '...ksSSSSSSsk...',
  '..kkrRRRRRRrkk..',
  '.kWWkRRRRRRkWWk.',
  '.kAAkAWWWWAkAAk.',
  '.kaAkAAWWAAkAak.',
  '.kSskaAAAAakSsk.',
  '..kk.kBBggBBk.kk',
];
const H_UP = [
  '.....kkkkkk.....',
  '....kHHLLHHk....',
  '...kHHHLLHHHk...',
  '...kHHHHHHHHk...',
  '..khHHHHHHHHhk..',
  '..khhHHHHHHhhk..',
  '..kkhhhhhhhhkk..',
  '...khhhhhhhhk...',
  '...krRRRRRRrk...',
  '..kkrRRRRRRrkk..',
  '.kWWkaAAAAakWWk.',
  '.kAAkAAWWAAkAAk.',
  '.kaAkaARrAakAak.',
  '.kSskaArRAakSsk.',
  '..kk.kBBBBBBk.kk',
];
const H_SIDE = [
  '....kkkkkk......',
  '...kHLLLLHk.....',
  '..kHHHLLLLHk....',
  '..kHHHHHHHHk....',
  '.khHHHHHHHHHk...',
  '.khhhhhhhhhhhk..',
  '..khhhkSSSSSk...',
  '..khhhkSSSeSk...',
  '..krhhksSSSSk...',
  '.krRkkRRRRRk....',
  'krRkWWkRRRk.....',
  '.k.kAAWkAAk.....',
  '...kaAAkAAk.....',
  '...kaAAkSsk.....',
  '...kkBBggBk.....',
];
// 腿（7 列）：idle / 步 A / 步 B
const LEGS_FRONT = [
  [
    '....kpPPPPpk....',
    '....kpPkkPpk....',
    '....kpPkkPpk....',
    '....kpPkkPpk....',
    '...kOOOkkOOOk...',
    '...koookkoook...',
    '....kkk..kkk....',
  ],
  [
    '....kpPPPPpk....',
    '....kpPkkPpk....',
    '....kOOkkPpk....',
    '...kOOOkkPpk....',
    '...kookkkOOOk...',
    '....kk...oook...',
    '..........kkk...',
  ],
  [
    '....kpPPPPpk....',
    '....kpPkkPpk....',
    '....kpPkkOOk....',
    '....kpPkkOOOk...',
    '...kOOOkkkook...',
    '...koook...kk...',
    '....kkk.........',
  ],
];
const LEGS_SIDE = [
  [
    '...kpPPPpk......',
    '...kpPPPpk......',
    '....kpPpk.......',
    '....kpPpk.......',
    '....kOOOOk......',
    '....koooook.....',
    '.....kkkkk......',
  ],
  [
    '...kpPPPpk......',
    '..kpPkkPPpk.....',
    '..kpPk.kPPk.....',
    '.kpPk...kPpk....',
    '.kOOk...kOOOk...',
    'koook...koooook.',
    '.kkk.....kkkkk..',
  ],
  [
    '...kpPPPpk......',
    '...kpPpPpk......',
    '...kpPkPpk......',
    '...kpPkOOk......',
    '...kOOkoook.....',
    '..koook.kk......',
    '...kkk..........',
  ],
];

export type Dir = 'down' | 'up' | 'right' | 'left';

function buildHunter(top: string[], legs: string[]) {
  return PixelCanvas.fromGrid([...top, ...legs], HUNTER_PAL);
}

// ───────────────────────── 大劍 ─────────────────────────
// 垂直朝上，劍柄在下。色階：[暗, 中, 亮, 刃光]
const SWORD_GRID = [
  '...kk...',
  '..kLWk..',
  '..kLWMk.',
  '.kLWWMk.',
  '.kLWWMk.',
  '.kLWWMk.',
  '.kLWWMk.',
  '.kLWDMk.',
  '.kLWDMk.',
  '.kLWDMk.',
  '.kLWDMk.',
  '.kLWDMk.',
  '.kLWDMk.',
  '.kLWDMk.',
  '.kLWDMk.',
  '.kLWDMk.',
  '.kLWDMk.',
  '.kLWDMk.',
  '.kLWDMk.',
  '.kLWWMk.',
  '.kLWWMk.',
  '.kLWWMk.',
  '.kLWWMk.',
  'kkkkkkkk',
  'kGGGGGGk',
  'kgGggGgk',
  'kkkbbkkk',
  '...bBk..',
  '...bBk..',
  '...bBk..',
  '..kggk..',
  '...kk...',
];
const SWORD_THEMES: Record<string, { L: string; W: string; M: string; D: string; G: string; g: string }> = {
  iron_gs: { L: '#eef3f8', W: '#aab6c4', M: '#6d7a8a', D: '#4b5563', G: '#c9a14a', g: '#8a6a2a' },
  bone_gs: { L: '#fff6df', W: '#e6d6b4', M: '#b39a72', D: '#7d6446', G: '#a0533a', g: '#6a2e22' },
  rath_gs: { L: '#dff4ff', W: '#68b8ff', M: '#2f6fd6', D: '#ff9b3d', G: '#f2c14e', g: '#9a5a1a' },
  elder_gs: { L: '#ffe0ff', W: '#b07aff', M: '#5b2aa8', D: '#ff4fa8', G: '#2a1a3a', g: '#120a1e' },
};

// ───────────────────────── 熔岩鬥獸 ─────────────────────────
export interface BeastPose {
  leg: 0 | 1 | 2; // 0 站立 1 / 2 走路
  bodyDy: number;
  headDy: number;
  headDx: number;
  mouth: number; // 0 ~ 3 張嘴程度
  crack: 0 | 1 | 2; // 熔岩紋亮度
  eye: 'open' | 'rage' | 'closed' | 'dead';
  gray?: boolean;
}

const ROCK = ['#1d1820', '#2b2430', '#3d3442', '#544858', '#6e6072'];
const ROCK_GRAY = ['#232326', '#333336', '#46464a', '#5c5c60', '#76767a'];
const LAVA = [
  ['#4a1410', '#7a1e10', '#a8320f'],
  ['#a8320f', '#ff7a1a', '#ffc14a'],
  ['#ff7a1a', '#ffd25a', '#fff6c0'],
];
const BONE = ['#8c7a5e', '#cdb894', '#f2e6c8'];

function buildBeast(p: BeastPose): PixelCanvas {
  const W = 92, H = 62;
  const pc = new PixelCanvas(W, H);
  const rock = p.gray ? ROCK_GRAY : ROCK;
  const lava = p.gray ? ['#2a2a2e', '#3a3a3e', '#4a4a4e'] : LAVA[p.crack];
  const bone = p.gray ? ['#5a5a5a', '#8a8a8a', '#b0b0b0'] : BONE;
  const by = 30 + p.bodyDy; // 身體中心 y
  const ground = 58;
  const legOff = p.leg === 0 ? [0, 0] : p.leg === 1 ? [3, -3] : [-3, 3];

  /** 粗壯彎曲的腿：大腿肌肉 + 小腿 + 腳掌 */
  const leg = (x: number, near: boolean, off: number, front: boolean) => {
    const cols = near ? rock.slice(1) : rock.slice(0, 4);
    const top = by + 3;
    const knee: [number, number] = [x + (front ? -2 : 3) + off * 0.5, by + 15];
    const foot: [number, number] = [x + off, ground - 3];
    pc.shadedEllipse(x, top + 3, 8, 9, cols, near ? 0.55 : 0.4);
    pc.poly([[knee[0] - 5, knee[1] - 3], [knee[0] + 5, knee[1] - 3], [foot[0] + 4, foot[1]], [foot[0] - 4, foot[1]]],
      (px, py) => ramp(cols, (near ? 0.55 : 0.35) - (px - foot[0]) * 0.05, px, py));
    pc.ellipse(foot[0] + 1, ground - 2, 6, 2.5, cols[1]);
    const claw = bone[near ? 2 : 1];
    for (const cx of [foot[0] - 4, foot[0], foot[0] + 4]) { pc.set(cx + 2, ground, claw); pc.set(cx + 3, ground, claw); }
  };

  leg(27, false, -legOff[1], false);
  leg(58, false, -legOff[0], true);

  // 尾巴（漸細 + 尾錘）
  pc.poly([[22, by - 8], [24, by + 7], [10, by + 6], [3, by + 3], [10, by - 3]], (x, y) => ramp(rock, light(0, (y - by) / 9, 0.55), x, y));
  pc.shadedEllipse(5, by + 2, 5, 4, rock, 0.6);
  pc.poly([[3, by - 1], [-1, by - 6], [6, by - 1]], bone[1]);
  pc.poly([[2, by + 4], [-1, by + 9], [6, by + 5]], bone[0]);

  // 身體
  pc.shadedEllipse(40, by, 24, 14, rock, 0.55);
  // 腹部熔岩透光（只畫在身體內、往上淡出）
  pc.ellipse(42, by + 10, 18, 5, (x, y) => {
    if (!pc.get(x, y)) return null;
    const t = (y - (by + 5)) / 9;
    return t > 0.1 ? ramp(lava, Math.min(1, t * 1.1), x, y) : null;
  });
  // 背甲岩塊
  const plates: [number, number, number][] = [[23, 6, 5], [32, 10, 6], [42, 12, 6], [52, 8, 5]];
  plates.forEach(([x, h, w]) => {
    const base = by - 9;
    const top = by - 12 - h;
    pc.poly([[x - w, base], [x - 1, top], [x + 2, top + 1], [x + w, base]], (px, py) => ramp(rock, 0.8 - (px - x + w) * 0.07 + (base - py) * 0.015, px, py));
    pc.line(x + 2, top + 2, x + w - 1, base - 1, lava[1]);
    pc.set(x + 1, top + 1, lava[2]);
  });

  // 熔岩裂紋（分岔隨機走）
  const r = rng(11);
  const crack = (x: number, y: number, len: number, dx: number) => {
    for (let s = 0; s < len; s++) {
      if (pc.get(x, y)) {
        pc.set(x, y, s % 4 === 1 ? lava[2] : lava[1]);
        if (pc.get(x + 1, y) && r() < 0.4) pc.set(x + 1, y, lava[0]);
      }
      y += 1;
      x += r() < 0.55 ? dx : 0;
      if (r() < 0.25) { crack(x, y, Math.floor(len / 3), -dx); }
    }
  };
  crack(27, by - 7, 9, 1);
  crack(37, by - 9, 10, -1);
  crack(47, by - 8, 9, 1);
  crack(55, by - 5, 6, -1);

  // 頸
  const hx = 70 + p.headDx, hy = by - 6 + p.headDy;
  pc.poly([[54, by - 10], [hx - 6, hy - 8], [hx - 2, hy + 7], [58, by + 8]], (x, y) => ramp(rock, light(0, (y - hy) / 12, 0.6), x, y));
  for (let i = 0; i < 3; i++) pc.line(58 + i * 4, by - 9 + i * -1, 59 + i * 4, by - 13 + i * -1, lava[1]);
  // 頭
  pc.shadedEllipse(hx, hy, 12, 9, rock, 0.62);
  // 眉骨
  pc.poly([[hx - 4, hy - 7], [hx + 10, hy - 6], [hx + 9, hy - 3], [hx - 2, hy - 4]], (x, y) => ramp(rock, 0.95, x, y));
  // 上顎
  pc.poly([[hx + 4, hy - 5], [hx + 20, hy - 1], [hx + 21, hy + 2], [hx + 5, hy + 2]], (x, y) => ramp(rock, 0.85 - (y - hy + 5) * 0.08, x, y));
  // 下顎
  const m = p.mouth;
  pc.poly([[hx + 1, hy + 2], [hx + 18, hy + 3 + m], [hx + 16, hy + 6 + m], [hx + 1, hy + 7]], (x, y) => ramp(rock, 0.3 - (y - hy) * 0.01, x, y));
  if (m > 0) {
    pc.poly([[hx + 5, hy + 2], [hx + 19, hy + 2], [hx + 16, hy + 3 + m], [hx + 5, hy + 4]], lava[2]);
    for (let tx = hx + 7; tx < hx + 19; tx += 3) { pc.set(tx, hy + 2, bone[2]); pc.set(tx + 1, hy + 3 + m, bone[1]); }
  }
  // 大角（向後彎）
  pc.poly([[hx - 4, hy - 6], [hx - 12, hy - 13], [hx - 22, hy - 15], [hx - 14, hy - 10], [hx + 1, hy - 3]],
    (x, y) => ramp(bone, 0.35 + (hy - y) * 0.05, x, y));
  pc.poly([[hx + 1, hy - 7], [hx - 4, hy - 16], [hx - 12, hy - 22], [hx - 5, hy - 13], [hx + 6, hy - 6]],
    (x, y) => ramp(bone, 0.5 + (hy - y) * 0.03, x, y));
  // 鼻角
  pc.poly([[hx + 13, hy - 3], [hx + 17, hy - 11], [hx + 18, hy - 2]], (x, y) => ramp(bone, 0.6 + (hy - y) * 0.04, x, y));
  // 眼
  const ex = hx + 5, ey = hy - 3;
  if (p.eye === 'open') { pc.rect(ex, ey, 3, 2, '#ffe14a'); pc.set(ex + 2, ey + 1, OUTLINE); }
  else if (p.eye === 'rage') { pc.rect(ex - 1, ey - 1, 5, 3, '#ff3b2a'); pc.rect(ex + 1, ey, 2, 1, '#fff6c0'); }
  else if (p.eye === 'closed') pc.rect(ex, ey + 1, 4, 1, OUTLINE);
  else { for (const [dx, dy] of [[0, 0], [1, 1], [2, 2], [2, 0], [0, 2]]) pc.set(ex + dx, ey + dy, '#111'); }
  // 鼻孔熱氣
  pc.set(hx + 18, hy - 1, lava[1]);

  leg(31, true, legOff[0], false);
  leg(60, true, legOff[1], true);

  pc.outline(OUTLINE);
  return pc;
}
function bayerPick(x: number, y: number, t: number) {
  const B = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];
  return (B[(y & 3) * 4 + (x & 3)] + 0.5) / 16 < t;
}

// ───────────────────────── 木樁 ─────────────────────────
function buildDummy() {
  const pc = new PixelCanvas(26, 38);
  const wood = ['#3d2617', '#5e3b22', '#86582f', '#a8763f'];
  const straw = ['#7a5a1c', '#b48a2e', '#e0bc52', '#f6e08a'];
  // 柱
  pc.rect(11, 12, 5, 24, (x, y) => ramp(wood, 0.9 - (x - 11) * 0.18, x, y));
  // 橫桿
  pc.rect(2, 17, 22, 4, (x, y) => ramp(wood, 0.85 - (y - 17) * 0.2, x, y));
  // 稻草身
  pc.ellipse(13.5, 23, 7, 7, (x, y) => ramp(straw, light((x - 13.5) / 7, (y - 23) / 7, 0.5), x, y));
  for (let y = 17; y < 30; y += 3) pc.line(8, y, 19, y + 1, straw[0]);
  // 靶心
  pc.ellipse(13.5, 23, 3.5, 3.5, '#c23b3b');
  pc.ellipse(13.5, 23, 1.6, 1.6, '#f2e6c8');
  // 頭
  pc.ellipse(13.5, 7, 6, 6, (x, y) => ramp(straw, light((x - 13.5) / 6, (y - 7) / 6, 0.5), x, y));
  pc.rect(10, 6, 2, 1, '#3d2617');
  pc.rect(15, 6, 2, 1, '#3d2617');
  pc.rect(9, 11, 9, 2, '#8c2232');
  // 底座
  pc.rect(7, 35, 13, 2, wood[1]);
  pc.outline(OUTLINE);
  return pc;
}

// ───────────────────────── 素材圖示 12×12 ─────────────────────────
function buildMaterialIcon(id: string) {
  const pc = new PixelCanvas(14, 14);
  if (id === 'scale') {
    const c = ['#7d8896', '#b9c4d0', '#e8eef5', '#ffffff'];
    pc.poly([[7, 1], [12, 4], [12, 8], [7, 13], [2, 8], [2, 4]], (x, y) => ramp(c, light((x - 7) / 6, (y - 6) / 6, 0.55), x, y));
    pc.line(7, 3, 7, 10, c[0]);
    pc.line(4, 6, 6, 8, c[0]);
    pc.line(10, 6, 8, 8, c[0]);
    pc.set(4, 4, c[3]);
  } else if (id === 'claw') {
    const c = ['#1f6b3e', '#3fa565', '#7fe0a0', '#d8ffe4'];
    pc.poly([[2, 12], [5, 4], [9, 1], [12, 1], [9, 4], [7, 9], [6, 12]], (x, y) => ramp(c, 0.3 + (12 - y) * 0.06 + (x - 5) * 0.02, x, y));
    pc.line(9, 2, 11, 1, c[3]);
    pc.rect(2, 11, 5, 2, '#6b4426');
  } else {
    const c = ['#8a5a12', '#d29a22', '#ffd23f', '#fff6c0'];
    pc.poly([[7, 13], [12, 9], [12, 5], [7, 1], [2, 5], [2, 9]], (x, y) => ramp(c, light((x - 7) / 6, (y - 7) / 6, 0.55), x, y));
    pc.line(7, 11, 7, 4, c[0]);
    pc.set(5, 4, c[3]); pc.set(4, 5, c[3]);
    pc.set(12, 1, '#fff6c0'); pc.set(11, 2, '#fff6c0'); pc.set(13, 2, '#fff6c0'); pc.set(12, 3, '#fff6c0');
  }
  pc.outline(OUTLINE);
  return pc;
}

// ───────────────────────── 其他 ─────────────────────────
function buildPotion() {
  return PixelCanvas.fromGrid([
    '..kkk..',
    '..kBk..',
    '.kkkkk.',
    'kGgGGGk',
    'kGWGGGk',
    'kGGGGgk',
    '.kkkkk.',
  ], { k: OUTLINE, B: '#8c5b31', G: '#4fd67a', g: '#2a8a4a', W: '#e0ffe8' });
}
function buildShadow(w: number, h: number) {
  const pc = new PixelCanvas(w, h);
  pc.ellipse(w / 2, h / 2, w / 2, h / 2, (x, y) => (bayerPick(x, y, 0.75) ? 'rgba(8,4,12,0.55)' : null));
  pc.ellipse(w / 2, h / 2, w / 2 - 2, h / 2 - 1, 'rgba(8,4,12,0.55)');
  return pc;
}

// ───────────────────────── 輸出 ─────────────────────────
export interface SpriteSet {
  hunter: Record<Dir, HTMLCanvasElement[]>; // [idle, stepA, stepB]
  hunterWhite: Record<Dir, HTMLCanvasElement[]>;
  hunterGhost: Record<Dir, HTMLCanvasElement[]>;
  swords: Record<string, HTMLCanvasElement>;
  beast: Record<string, HTMLCanvasElement>;
  beastWhite: Record<string, HTMLCanvasElement>;
  dummy: HTMLCanvasElement;
  dummyWhite: HTMLCanvasElement;
  potion: HTMLCanvasElement;
  shadowS: HTMLCanvasElement;
  shadowL: HTMLCanvasElement;
  materials: Record<string, HTMLCanvasElement>;
}

let cache: SpriteSet | null = null;

export const BEAST_POSES: Record<string, BeastPose> = {
  idle: { leg: 0, bodyDy: 0, headDy: 0, headDx: 0, mouth: 0, crack: 1, eye: 'open' },
  walk1: { leg: 1, bodyDy: -1, headDy: -1, headDx: 0, mouth: 0, crack: 1, eye: 'open' },
  walk2: { leg: 2, bodyDy: 0, headDy: 0, headDx: 0, mouth: 0, crack: 1, eye: 'open' },
  tele: { leg: 0, bodyDy: 2, headDy: 4, headDx: 1, mouth: 2, crack: 2, eye: 'rage' },
  attack: { leg: 1, bodyDy: -1, headDy: 1, headDx: 3, mouth: 3, crack: 2, eye: 'rage' },
  slam: { leg: 0, bodyDy: 3, headDy: 6, headDx: 2, mouth: 3, crack: 2, eye: 'rage' },
  tired: { leg: 0, bodyDy: 3, headDy: 7, headDx: -1, mouth: 1, crack: 0, eye: 'closed' },
  dead: { leg: 0, bodyDy: 4, headDy: 9, headDx: -2, mouth: 1, crack: 0, eye: 'dead', gray: true },
};

export function getSprites(): SpriteSet {
  if (cache) return cache;
  const mk = (top: string[], legs: string[][]) => legs.map((l) => buildHunter(top, l).toCanvas());
  const flip = (cv: HTMLCanvasElement) => {
    const o = document.createElement('canvas');
    o.width = cv.width; o.height = cv.height;
    const c = o.getContext('2d')!;
    c.translate(cv.width, 0); c.scale(-1, 1); c.drawImage(cv, 0, 0);
    return o;
  };
  const right = mk(H_SIDE, LEGS_SIDE);
  const hunter: Record<Dir, HTMLCanvasElement[]> = {
    down: mk(H_DOWN, LEGS_FRONT),
    up: mk(H_UP, LEGS_FRONT),
    right,
    left: right.map(flip),
  };
  const hunterWhite = Object.fromEntries(
    Object.entries(hunter).map(([k, arr]) => [k, arr.map((c) => silhouette(c, '#ffffff'))]),
  ) as Record<Dir, HTMLCanvasElement[]>;
  const hunterGhost = Object.fromEntries(
    Object.entries(hunter).map(([k, arr]) => [k, arr.map((c) => silhouette(c, '#7fd3ff'))]),
  ) as Record<Dir, HTMLCanvasElement[]>;

  const swords: Record<string, HTMLCanvasElement> = {};
  for (const [id, t] of Object.entries(SWORD_THEMES)) {
    swords[id] = PixelCanvas.fromGrid(SWORD_GRID, { k: OUTLINE, b: '#3d2617', B: '#6b4426', ...t }).toCanvas();
  }
  const beast: Record<string, HTMLCanvasElement> = {};
  const beastWhite: Record<string, HTMLCanvasElement> = {};
  for (const [k, pose] of Object.entries(BEAST_POSES)) {
    beast[k] = buildBeast(pose).toCanvas();
    beastWhite[k] = silhouette(beast[k], '#ffffff');
  }
  const dummy = buildDummy().toCanvas();
  const materials: Record<string, HTMLCanvasElement> = {};
  for (const id of ['scale', 'claw', 'plate']) materials[id] = buildMaterialIcon(id).toCanvas();
  cache = {
    hunter, hunterWhite, hunterGhost, swords, beast, beastWhite, dummy, dummyWhite: silhouette(dummy, '#ffffff'),
    potion: buildPotion().toCanvas(),
    shadowS: buildShadow(16, 6).toCanvas(),
    shadowL: buildShadow(66, 14).toCanvas(),
    materials,
  };
  return cache;
}

/** 以 N 倍放大輸出 dataURL（給 DOM 圖示用） */
export function iconURL(cv: HTMLCanvasElement, scale = 3, rotate = 0): string {
  const o = document.createElement('canvas');
  const rot = rotate !== 0;
  const size = rot ? Math.ceil(Math.hypot(cv.width, cv.height)) : 0;
  o.width = (rot ? size : cv.width) * scale;
  o.height = (rot ? size : cv.height) * scale;
  const c = o.getContext('2d')!;
  c.imageSmoothingEnabled = false;
  if (rot) {
    // 先在 1x 旋轉（最近鄰），再放大，保持像素一致
    const t = document.createElement('canvas');
    t.width = t.height = size;
    const tc = t.getContext('2d')!;
    tc.imageSmoothingEnabled = false;
    tc.translate(size / 2, size / 2);
    tc.rotate(rotate);
    tc.drawImage(cv, -cv.width / 2, -cv.height / 2);
    c.drawImage(t, 0, 0, o.width, o.height);
  } else {
    c.drawImage(cv, 0, 0, o.width, o.height);
  }
  return o.toDataURL();
}
