// 所有角色 / 魔物 / 道具 / 圖示的像素圖（全部程式產生，無外部圖檔）
import { PixelCanvas, ramp, light, silhouette } from './pixel';
import { ARMOR_SETS } from '../data/armor';
import type { ArmorSlot } from '../types';

export const OUTLINE = '#1a1222';

// ───────────────────────── 獵人 ─────────────────────────
const HUNTER_PAL: Record<string, string> = {
  k: OUTLINE,
  h: '#3c4152', H: '#7a8294', L: '#c9d0dc', // 頭盔（鐵）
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

function buildHunter(top: string[], legs: string[], pal: Record<string, string> = HUNTER_PAL) {
  return PixelCanvas.fromGrid([...top, ...legs], pal);
}

/** 依頭 / 身 / 腳的套裝換色後的獵人圖（快取） */
export interface HunterSet {
  normal: Record<Dir, HTMLCanvasElement[]>;
  white: Record<Dir, HTMLCanvasElement[]>;
  ghost: Record<Dir, HTMLCanvasElement[]>;
}
const hunterCache = new Map<string, HunterSet>();
export function getHunterSet(sets: Record<ArmorSlot, string>): HunterSet {
  const key = `${sets.head}|${sets.chest}|${sets.legs}`;
  let hs = hunterCache.get(key);
  if (hs) return hs;
  const h = ARMOR_SETS[sets.head]?.palette ?? ARMOR_SETS.iron.palette;
  const c = ARMOR_SETS[sets.chest]?.palette ?? ARMOR_SETS.iron.palette;
  const l = ARMOR_SETS[sets.legs]?.palette ?? ARMOR_SETS.iron.palette;
  const pal: Record<string, string> = {
    ...HUNTER_PAL,
    h: h.helm[0], H: h.helm[1], L: h.helm[2],
    a: c.body[0], A: c.body[1], W: c.body[2], r: c.scarf[0], R: c.scarf[1],
    p: l.legs[0], P: l.legs[1], o: l.boots[0], O: l.boots[1],
  };
  const mk = (top: string[], legs: string[][]) => legs.map((lg) => buildHunter(top, lg, pal).toCanvas());
  const right = mk(H_SIDE, LEGS_SIDE);
  const normal: Record<Dir, HTMLCanvasElement[]> = { down: mk(H_DOWN, LEGS_FRONT), up: mk(H_UP, LEGS_FRONT), right, left: right.map(flipX) };
  const tint = (col: string) => Object.fromEntries(Object.entries(normal).map(([k, arr]) => [k, arr.map((cv) => silhouette(cv, col))])) as Record<Dir, HTMLCanvasElement[]>;
  hs = { normal, white: tint('#ffffff'), ghost: tint('#7fd3ff') };
  hunterCache.set(key, hs);
  return hs;
}
function flipX(cv: HTMLCanvasElement) {
  const o = document.createElement('canvas');
  o.width = cv.width; o.height = cv.height;
  const c = o.getContext('2d')!;
  c.translate(cv.width, 0); c.scale(-1, 1); c.drawImage(cv, 0, 0);
  return o;
}

// ───────────────────────── 防具圖示 14×14 ─────────────────────────
const ARMOR_ICON: Record<ArmorSlot, string[]> = {
  head: [
    '..............',
    '....kkkkkk....',
    '...kHLLLLHk...',
    '..kHHLLLLHHk..',
    '..kHHHHHHHHk..',
    '.khHHHHHHHHhk.',
    '.khhhhhhhhhhk.',
    '.khkkkkkkkkhk.',
    '.khk......khk.',
    '.khk......khk.',
    '..kk......kk..',
    '..............',
  ],
  chest: [
    '..............',
    '.kkkk....kkkk.',
    'kWWAkkkkkkAWWk',
    'kAAAkRRRRkAAAk',
    'kaAAAAWWAAAAak',
    '.kaAAAWWAAAak.',
    '..kaAAAAAAak..',
    '..kaAAAAAAak..',
    '..kaaAAAAaak..',
    '..kkBBggBBkk..',
    '...kkkkkkkk...',
    '..............',
  ],
  legs: [
    '..kkkkkkkkkk..',
    '..kBBBggBBBk..',
    '..kpPPPPPPpk..',
    '..kpPPkkPPpk..',
    '..kpPPkkPPpk..',
    '..kpPPkkPPpk..',
    '..kpPPkkPPpk..',
    '..kpPPkkPPpk..',
    '.kOOOOkkOOOOk.',
    '.koooOkkoooOk.',
    'kooooOkkooooOk',
    'kkkkkkkkkkkkkk',
  ],
};
const armorIconCache = new Map<string, HTMLCanvasElement>();
export function armorIcon(setId: string, slot: ArmorSlot): HTMLCanvasElement {
  const key = `${setId}-${slot}`;
  let cv = armorIconCache.get(key);
  if (cv) return cv;
  const p = (ARMOR_SETS[setId] ?? ARMOR_SETS.iron).palette;
  cv = PixelCanvas.fromGrid(ARMOR_ICON[slot], {
    k: OUTLINE, h: p.helm[0], H: p.helm[1], L: p.helm[2], a: p.body[0], A: p.body[1], W: p.body[2],
    R: p.scarf[1], B: '#8c5b31', g: '#e6b63d', p: p.legs[0], P: p.legs[1], o: p.boots[0], O: p.boots[1],
  }).toCanvas();
  armorIconCache.set(key, cv);
  return cv;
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
const DUAL_GRID = [
  '..kk..',
  '.kLWk.',
  '.kLWMk',
  '.kLWMk',
  '.kLWMk',
  '.kLDMk',
  '.kLDMk',
  '.kLDMk',
  '.kLDMk',
  '.kLWMk',
  '.kLWMk',
  'kkkkkk',
  'kGggGk',
  '.kbBk.',
  '.kbBk.',
  '.kbBk.',
  '.kggk.',
  '..kk..',
];
const HAMMER_GRID = [
  '.kkkkkkkkkkkk.',
  'kLLWWWWWWWWMMk',
  'kLWWWWWWWWWWMk',
  'kLWWDDDDDDWWMk',
  'kLWWDWWWWDWWMk',
  'kLWWDDDDDDWWMk',
  'kLWWWWWWWWWWMk',
  'kMMMMMMMMMMMMk',
  '.kkkkkkkkkkkk.',
  '.....kGGk.....',
  '.....kbBk.....',
  '.....kbBk.....',
  '.....kbBk.....',
  '.....kbBk.....',
  '.....kbBk.....',
  '.....kbBk.....',
  '.....kbBk.....',
  '.....kbBk.....',
  '.....kbBk.....',
  '.....kbBk.....',
  '.....kbBk.....',
  '.....kbBk.....',
  '.....kGGk.....',
  '.....kbBk.....',
  '.....kbBk.....',
  '.....kggk.....',
  '......kk......',
];
type Theme = { L: string; W: string; M: string; D: string; G: string; g: string };
const SWORD_THEMES: Record<string, Theme> = {
  iron_gs: { L: '#eef3f8', W: '#aab6c4', M: '#6d7a8a', D: '#4b5563', G: '#c9a14a', g: '#8a6a2a' },
  bone_gs: { L: '#fff6df', W: '#e6d6b4', M: '#b39a72', D: '#7d6446', G: '#a0533a', g: '#6a2e22' },
  rath_gs: { L: '#dff4ff', W: '#68b8ff', M: '#2f6fd6', D: '#ff9b3d', G: '#f2c14e', g: '#9a5a1a' },
  elder_gs: { L: '#ffe0ff', W: '#b07aff', M: '#5b2aa8', D: '#ff4fa8', G: '#2a1a3a', g: '#120a1e' },
};
const DUAL_THEMES: Record<string, Theme> = {
  iron_db: { L: '#eef3f8', W: '#aab6c4', M: '#6d7a8a', D: '#4b5563', G: '#c9a14a', g: '#8a6a2a' },
  thunder_db: { L: '#fff6c0', W: '#ffe14a', M: '#b8901f', D: '#9ff3ff', G: '#344a88', g: '#151b33' },
  blaze_db: { L: '#dff4ff', W: '#4a85d0', M: '#1a2f58', D: '#ff7a1a', G: '#ffd25a', g: '#8a3a12' },
};
const HAMMER_THEMES: Record<string, Theme> = {
  iron_hm: { L: '#eef3f8', W: '#9aa8b8', M: '#5d6b7c', D: '#4b5563', G: '#c9a14a', g: '#8a6a2a' },
  magma_hm: { L: '#6e6072', W: '#3d3442', M: '#1d1820', D: '#ff7a1a', G: '#ffc14a', g: '#a8320f' },
  thunder_hm: { L: '#fff6c0', W: '#ffe14a', M: '#b8901f', D: '#344a88', G: '#9ff3ff', g: '#2a8ad8' },
};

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
  } else if (id === 'plate') {
    const c = ['#8a5a12', '#d29a22', '#ffd23f', '#fff6c0'];
    pc.poly([[7, 13], [12, 9], [12, 5], [7, 1], [2, 5], [2, 9]], (x, y) => ramp(c, light((x - 7) / 6, (y - 7) / 6, 0.55), x, y));
    pc.line(7, 11, 7, 4, c[0]);
    pc.set(5, 4, c[3]); pc.set(4, 5, c[3]);
    pc.set(12, 1, '#fff6c0'); pc.set(11, 2, '#fff6c0'); pc.set(13, 2, '#fff6c0'); pc.set(12, 3, '#fff6c0');
  } else if (id === 'fur') {
    // 雷狼毛：藍色毛束
    const c = ['#23305a', '#344a88', '#5677c0', '#a8c6f0'];
    for (let i = 0; i < 4; i++) {
      pc.poly([[3 + i * 2, 13], [5 + i * 2, 13], [8 + i, 2 + i], [7 + i, 1 + i]], (x, y) => ramp(c, 0.3 + (13 - y) * 0.05 + i * 0.08, x, y));
    }
    pc.set(9, 2, '#ffe14a'); pc.set(10, 3, '#ffe14a');
  } else if (id === 'shell') {
    // 蓄電殼：黃色甲殼片
    const c = ['#6b5512', '#b8901f', '#ffe14a', '#fff6c0'];
    pc.poly([[1, 10], [4, 3], [10, 1], [13, 5], [11, 12], [5, 13]], (x, y) => ramp(c, light((x - 7) / 6, (y - 7) / 6, 0.55), x, y));
    pc.line(4, 9, 10, 4, c[0]);
    pc.line(6, 11, 11, 7, c[0]);
    pc.set(5, 4, c[3]);
  } else if (id === 'jewel') {
    // 雷光玉：青色寶珠
    const c = ['#1a5a8a', '#2a8ad8', '#9ff3ff', '#ffffff'];
    pc.ellipse(7, 7, 5.5, 5.5, (x, y) => ramp(c, light((x - 7) / 5.5, (y - 7) / 5.5, 0.6), x, y));
    pc.set(5, 4, '#ffffff'); pc.set(4, 5, '#ffffff');
    pc.line(7, 5, 6, 8, '#ffe14a'); pc.line(6, 8, 8, 9, '#ffe14a');
  } else if (id === 'wscale') {
    // 火龍鱗：藍色鱗片
    const c = ['#1a2f58', '#2a5294', '#4a85d0', '#8cc4f4'];
    pc.poly([[7, 1], [12, 4], [12, 8], [7, 13], [2, 8], [2, 4]], (x, y) => ramp(c, light((x - 7) / 6, (y - 6) / 6, 0.55), x, y));
    pc.line(7, 3, 7, 10, c[0]);
    pc.line(3, 9, 11, 9, '#ff7a1a');
    pc.set(4, 4, c[3]);
  } else if (id === 'sac') {
    // 火炎袋：橘紅囊
    const c = ['#8a3a12', '#c2410c', '#ff7a1a', '#ffd25a'];
    pc.ellipse(7, 8, 5.5, 5, (x, y) => ramp(c, light((x - 7) / 5.5, (y - 8) / 5, 0.6), x, y));
    pc.rect(6, 1, 3, 3, '#8a5a32');
    pc.set(5, 6, '#fff1a8');
  } else {
    // 火龍紅玉：紅寶石
    const c = ['#6a0a1a', '#b81a3a', '#ff3b5a', '#ffd0d8'];
    pc.poly([[7, 13], [13, 6], [10, 1], [4, 1], [1, 6]], (x, y) => ramp(c, light((x - 7) / 6, (y - 7) / 6, 0.55), x, y));
    pc.line(1, 6, 13, 6, c[1]);
    pc.line(4, 1, 7, 6, c[3]);
    pc.set(12, 1, '#fff6c0'); pc.set(11, 2, '#fff6c0'); pc.set(13, 2, '#fff6c0');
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
  /** 雙劍專用的交叉圖示（其他武器用 swords 旋轉 45°） */
  weaponIcons: Record<string, HTMLCanvasElement>;
  dummy: HTMLCanvasElement;
  dummyWhite: HTMLCanvasElement;
  potion: HTMLCanvasElement;
  shadowS: HTMLCanvasElement;
  shadowL: HTMLCanvasElement;
  materials: Record<string, HTMLCanvasElement>;
}

let cache: SpriteSet | null = null;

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
  const weaponIcons: Record<string, HTMLCanvasElement> = {};
  const pal = (t: Theme) => ({ k: OUTLINE, b: '#3d2617', B: '#6b4426', ...t });
  for (const [id, t] of Object.entries(SWORD_THEMES)) swords[id] = PixelCanvas.fromGrid(SWORD_GRID, pal(t)).toCanvas();
  for (const [id, t] of Object.entries(HAMMER_THEMES)) swords[id] = PixelCanvas.fromGrid(HAMMER_GRID, pal(t)).toCanvas();
  for (const [id, t] of Object.entries(DUAL_THEMES)) {
    const blade = PixelCanvas.fromGrid(DUAL_GRID, pal(t)).toCanvas();
    swords[id] = blade;
    // 圖示：兩把交叉
    const ic = document.createElement('canvas');
    ic.width = ic.height = 24;
    const c = ic.getContext('2d')!;
    c.imageSmoothingEnabled = false;
    for (const r of [-0.6, 0.6]) {
      c.save(); c.translate(12, 13); c.rotate(r); c.drawImage(blade, -3, -10); c.restore();
    }
    weaponIcons[id] = ic;
  }
  const dummy = buildDummy().toCanvas();
  const materials: Record<string, HTMLCanvasElement> = {};
  for (const id of ['scale', 'claw', 'plate', 'fur', 'shell', 'jewel', 'wscale', 'sac', 'ruby']) materials[id] = buildMaterialIcon(id).toCanvas();
  cache = {
    hunter, hunterWhite, hunterGhost, swords, weaponIcons, dummy, dummyWhite: silhouette(dummy, '#ffffff'),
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
