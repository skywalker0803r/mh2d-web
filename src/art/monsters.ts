// 三隻魔物的像素圖產生器：熔岩鬥獸、迅雷牙獸、蒼火龍（各 8 種姿態，側面 3/4 視角、面向右）
import { PixelCanvas, ramp, light, rng, silhouette } from './pixel';
import { OUTLINE } from './sprites';

export type PoseKey = 'idle' | 'walk1' | 'walk2' | 'tele' | 'attack' | 'slam' | 'tired' | 'dead';
export const POSE_KEYS: PoseKey[] = ['idle', 'walk1', 'walk2', 'tele', 'attack', 'slam', 'tired', 'dead'];

export interface MonsterArt {
  poses: Record<string, HTMLCanvasElement>;
  white: Record<string, HTMLCanvasElement>;
  /** 身體中心（對應遊戲中的 pos）在圖中的像素座標 */
  center: [number, number];
  /** 腳底在圖中的 y */
  feetY: number;
}

// ───────────────────────── 熔岩鬥獸 ─────────────────────────
interface BeastPose {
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

// ───────────────────────── 迅雷牙獸 ─────────────────────────
interface WolfPose { leg: 0 | 1 | 2; crouch: number; headDy: number; mouth: number; glow: 0 | 1 | 2; eye: 'open' | 'rage' | 'closed' | 'dead'; stretch: number; howl?: boolean; gray?: boolean }
const FUR = ['#151b33', '#23305a', '#344a88', '#5677c0', '#8fb2ea'];
const FUR_GRAY = ['#222225', '#323236', '#46464b', '#606066', '#8a8a90'];
const SHELL = ['#6b5512', '#b8901f', '#ffe14a', '#fff6c0'];
const ELEC = ['#2a8ad8', '#9ff3ff', '#ffffff'];

function buildWolf(p: WolfPose): PixelCanvas {
  const W = 86, H = 54;
  const pc = new PixelCanvas(W, H);
  const fur = p.gray ? FUR_GRAY : FUR;
  const shell = p.gray ? ['#3a3a3e', '#55555a', '#77777c', '#99999e'] : SHELL;
  const glow = p.glow === 2 ? ELEC : p.glow === 1 ? ['#b8901f', '#ffe14a', '#fff6c0'] : ['#4a3a10', '#6b5512', '#8a7420'];
  const by = 26 + p.crouch;
  const ground = 50;
  const st = p.stretch;
  const legOff = p.leg === 0 ? [0, 0] : p.leg === 1 ? [4, -4] : [-4, 4];

  const leg = (x: number, near: boolean, off: number, front: boolean) => {
    const cols = near ? fur.slice(1) : fur.slice(0, 4);
    const top = by + 2;
    const fx = x + off + (front ? st : -st);
    pc.shadedEllipse(x, top + 2, 5, 7, cols, near ? 0.55 : 0.4);
    const knee: [number, number] = [x + (front ? 1 : -2) + off * 0.5, by + 11];
    pc.poly([[knee[0] - 3, knee[1] - 3], [knee[0] + 3, knee[1] - 3], [fx + 2, ground - 2], [fx - 2, ground - 2]], (px, py) => ramp(cols, 0.55 - (px - fx) * 0.08, px, py));
    pc.ellipse(fx + 1, ground - 1, 4, 1.8, cols[1]);
    pc.set(fx + 4, ground, '#e8dcb8'); pc.set(fx + 2, ground, '#e8dcb8');
  };

  leg(26, false, -legOff[1], false);
  leg(50, false, -legOff[0], true);

  // 尾巴（蓬鬆上揚，尾端帶電甲）
  pc.poly([[20, by - 4], [21, by + 4], [8, by - 2], [2, by - 12], [6, by - 14], [12, by - 8]], (x, y) => ramp(fur, light(0, (y - by + 6) / 9, 0.55), x, y));
  pc.poly([[2, by - 12], [-1, by - 18], [6, by - 15], [7, by - 13]], (x, y) => ramp(shell, 0.5 + (by - y) * 0.03, x, y));

  // 身體（細長）
  pc.shadedEllipse(36, by, 19 + Math.round(st / 2), 9, fur, 0.55);
  // 腹部淺色
  pc.ellipse(38, by + 5, 13, 3.5, (x, y) => (pc.get(x, y) ? ramp(['#a89a78', '#e8dcb8'], 0.6 - (y - by - 4) * 0.2, x, y) : null));

  // 背部蓄電甲殼（尖刺）
  for (let i = 0; i < 5; i++) {
    const x = 22 + i * 6;
    const h = 5 + (i % 2) * 3 + (p.glow === 2 ? 2 : 0);
    pc.poly([[x - 3, by - 6], [x + 1, by - 8 - h], [x + 4, by - 6]], (px, py) => ramp(shell, 0.45 + (by - py) * 0.04 - (px - x) * 0.03, px, py));
    if (p.glow > 0) pc.set(x + 1, by - 7 - h, glow[2]);
  }
  // 電紋
  const r = rng(5);
  if (p.glow > 0 && !p.gray) {
    for (let i = 0; i < 3; i++) {
      let x = 26 + i * 9, y = by - 3;
      for (let s = 0; s < 6; s++) { if (pc.get(x, y)) pc.set(x, y, glow[s % 2 ? 1 : 2]); x += r() < 0.5 ? 1 : -1; y += 1; }
    }
  }

  // 頭（狼）
  const hx = 60 + Math.round(st / 2), hy = by - 8 + p.headDy + (p.howl ? -6 : 0);
  pc.poly([[48, by - 6], [hx - 4, hy - 5], [hx - 1, hy + 5], [52, by + 5]], (x, y) => ramp(fur, light(0, (y - hy) / 10, 0.6), x, y));
  // 鬃毛
  pc.poly([[hx - 9, hy - 3], [hx - 14, hy - 9], [hx - 6, hy - 6], [hx - 8, hy - 12], [hx - 2, hy - 6]], (x, y) => ramp(fur, 0.85, x, y));
  pc.shadedEllipse(hx, hy, 9, 7, fur, 0.62);
  // 吻部
  const m = p.mouth;
  const tilt = p.howl ? -4 : 0;
  pc.poly([[hx + 3, hy - 3], [hx + 15, hy - 1 + tilt], [hx + 15, hy + 1 + tilt], [hx + 3, hy + 2]], (x, y) => ramp(fur, 0.8 - (y - hy + 3) * 0.08, x, y));
  pc.poly([[hx + 2, hy + 2], [hx + 13, hy + 2 + m + tilt], [hx + 12, hy + 4 + m + tilt], [hx + 2, hy + 5]], (x, y) => ramp(fur, 0.3, x, y));
  if (m > 0) {
    pc.poly([[hx + 4, hy + 2], [hx + 14, hy + 1 + tilt], [hx + 12, hy + 2 + m + tilt], [hx + 4, hy + 3]], '#8c2232');
    pc.set(hx + 12, hy + 2 + tilt, '#f2e6c8'); pc.set(hx + 7, hy + 2, '#f2e6c8');
  }
  // 耳
  pc.poly([[hx - 4, hy - 4], [hx - 3, hy - 12], [hx + 1, hy - 5]], (x, y) => ramp(fur, 0.7, x, y));
  // 雷角（單角朝前上）
  pc.poly([[hx + 1, hy - 5], [hx + 12, hy - 13 + (p.howl ? -3 : 0)], [hx + 5, hy - 4]], (x, y) => ramp(shell, 0.55 + (hy - y) * 0.04, x, y));
  if (p.glow === 2 && !p.gray) pc.set(hx + 11, hy - 12, '#ffffff');
  // 眼
  const ex = hx + 4, ey = hy - 2;
  if (p.eye === 'open') { pc.rect(ex, ey, 2, 1, '#ffe14a'); }
  else if (p.eye === 'rage') { pc.rect(ex - 1, ey - 1, 3, 2, '#9ff3ff'); pc.set(ex, ey - 1, '#ffffff'); }
  else if (p.eye === 'closed') pc.rect(ex - 1, ey, 3, 1, OUTLINE);
  else { pc.set(ex, ey, '#111'); pc.set(ex + 1, ey + 1, '#111'); pc.set(ex + 1, ey - 1, '#111'); pc.set(ex - 1, ey + 1, '#111'); pc.set(ex - 1, ey - 1, '#111'); }

  leg(30, true, legOff[0], false);
  leg(53, true, legOff[1], true);

  pc.outline(OUTLINE);
  return pc;
}

const WOLF_POSES: Record<PoseKey, WolfPose> = {
  idle: { leg: 0, crouch: 0, headDy: 0, mouth: 0, glow: 1, eye: 'open', stretch: 0 },
  walk1: { leg: 1, crouch: -1, headDy: -1, mouth: 0, glow: 1, eye: 'open', stretch: 2 },
  walk2: { leg: 2, crouch: 0, headDy: 0, mouth: 1, glow: 1, eye: 'open', stretch: 0 },
  tele: { leg: 0, crouch: 3, headDy: 3, mouth: 2, glow: 2, eye: 'rage', stretch: -1 },
  attack: { leg: 1, crouch: -3, headDy: -1, mouth: 3, glow: 2, eye: 'rage', stretch: 5 },
  slam: { leg: 0, crouch: 1, headDy: -2, mouth: 3, glow: 2, eye: 'rage', stretch: 0, howl: true },
  tired: { leg: 0, crouch: 3, headDy: 5, mouth: 2, glow: 0, eye: 'closed', stretch: 0 },
  dead: { leg: 0, crouch: 4, headDy: 6, mouth: 1, glow: 0, eye: 'dead', stretch: 0, gray: true },
};

// ───────────────────────── 蒼火龍 ─────────────────────────
interface WyvernPose { leg: 0 | 1 | 2; wing: number; neck: number; headDy: number; mouth: number; fire: 0 | 1 | 2; eye: 'open' | 'rage' | 'closed' | 'dead'; lean: number; gray?: boolean }
const AZ = ['#0f1830', '#1a2f58', '#2a5294', '#4a85d0', '#8cc4f4'];
const AZ_GRAY = ['#1f1f22', '#303034', '#46464b', '#62626a', '#8a8a92'];
const MEMB = ['#0e2038', '#183a60', '#285c8c'];
const FIRE = [['#5a2010', '#8a3a12', '#b35a1a'], ['#c2410c', '#ff7a1a', '#ffd25a'], ['#ff7a1a', '#ffd25a', '#fff6c0']];

function buildWyvern(p: WyvernPose): PixelCanvas {
  const W = 104, H = 96;
  const pc = new PixelCanvas(W, H);
  const az = p.gray ? AZ_GRAY : AZ;
  const memb = p.gray ? ['#1a1a1d', '#2a2a2e', '#3c3c40'] : MEMB;
  const fire = p.gray ? ['#3a3a3e', '#4a4a4e', '#5a5a5e'] : FIRE[p.fire];
  const by = 64 + p.lean;
  const ground = 92;
  const legOff = p.leg === 0 ? [0, 0] : p.leg === 1 ? [4, -4] : [-4, 4];

  // 翅膀：手臂骨 + 三根指骨，翼膜邊緣呈扇貝狀下垂
  const wing = (near: boolean) => {
    const lift = p.wing; // 0 收翼 ~ 1 展翼
    const S: [number, number] = [near ? 50 : 54, by - 9 + (near ? 0 : -2)];
    const E: [number, number] = [S[0] + 6 + lift * 4, S[1] - 18 - lift * 12];
    const t1: [number, number] = [E[0] - 4 - (1 - lift) * 8, E[1] - 12 - lift * 14];
    const t2: [number, number] = [E[0] - 22 - lift * 4, E[1] - 6 - lift * 10];
    const t3: [number, number] = [E[0] - 38, E[1] + 8 - lift * 4];
    const back: [number, number] = [S[0] - 22, S[1] + 2];
    const sag = (a: [number, number], b: [number, number]): [number, number] => {
      const mx = (a[0] + b[0]) / 2, my = (a[1] + b[1]) / 2;
      return [mx + (E[0] - mx) * 0.3, my + (E[1] - my) * 0.3 + 3];
    };
    const cols = near ? memb : [memb[0], memb[0], memb[1]];
    pc.poly([S, E, t1, sag(t1, t2), t2, sag(t2, t3), t3, sag(t3, back), back], (x, y) => ramp(cols, 0.3 + (S[1] - y) * 0.015 + (x - back[0]) * 0.005, x, y));
    const bone = near ? az[3] : az[2];
    pc.line(S[0], S[1], E[0], E[1], bone);
    pc.line(S[0] + 1, S[1], E[0] + 1, E[1], bone);
    for (const t of [t1, t2, t3]) pc.line(E[0], E[1], t[0], t[1], near ? az[2] : az[1]);
    pc.set(E[0], E[1] - 1, near ? '#cdb894' : '#8c7a5e'); // 翼爪
  };
  wing(false);

  // 遠側腿
  const leg = (x: number, near: boolean, off: number) => {
    const cols = near ? az.slice(1) : az.slice(0, 4);
    const top = by + 4;
    const fx = x + off;
    pc.shadedEllipse(x, top + 3, 8, 9, cols, near ? 0.55 : 0.4);
    pc.poly([[x - 3, top + 9], [x + 4, top + 9], [fx + 3, ground - 3], [fx - 3, ground - 3]], (px, py) => ramp(cols, 0.5 - (px - fx) * 0.06, px, py));
    pc.ellipse(fx + 1, ground - 1.5, 6, 2.2, cols[1]);
    for (const cx of [fx - 4, fx, fx + 4]) { pc.set(cx + 3, ground, '#f2e6c8'); }
  };
  leg(40, false, -legOff[1]);

  // 尾巴（長，尾端尖刺）
  pc.poly([[28, by - 6], [30, by + 6], [14, by + 8], [2, by + 4], [12, by]], (x, y) => ramp(az, light(0, (y - by - 2) / 9, 0.55), x, y));
  pc.poly([[4, by + 1], [-1, by - 4], [2, by + 6], [-1, by + 9], [6, by + 6]], p.gray ? '#8a8a8a' : '#cdb894');

  // 身體
  pc.shadedEllipse(46, by, 20, 12, az, 0.55);
  // 腹部（淺色鱗）
  pc.ellipse(50, by + 6, 13, 5, (x, y) => (pc.get(x, y) ? ramp(['#8a7a5e', '#d8c8a0', '#f2e6c8'], 0.5 - (y - by - 6) * 0.08, x, y) : null));
  for (let x = 40; x < 60; x += 3) if (pc.get(x, by + 6)) pc.set(x, by + 6, '#8a7a5e');

  // 頸
  const nx = 66 + p.neck, ny = by - 18 - p.neck * 0.5 + p.headDy;
  pc.poly([[58, by - 8], [nx - 4, ny - 4], [nx + 3, ny + 4], [62, by + 6]], (x, y) => ramp(az, light(0.3, (y - ny) / 14, 0.6), x, y));
  // 喉嚨火炎袋發光
  if (p.fire > 0) pc.ellipse((58 + nx) / 2 + 2, (by + ny) / 2 + 4, 4, 3, (x, y) => (pc.get(x, y) ? ramp(fire, 0.7, x, y) : null));
  // 頭
  const hx = nx + 5, hy = ny - 2;
  pc.shadedEllipse(hx, hy, 8, 6, az, 0.62);
  // 頭冠尖刺
  for (let i = 0; i < 3; i++) pc.poly([[hx - 6 + i * 3, hy - 4], [hx - 13 + i * 2, hy - 11 + i], [hx - 3 + i * 3, hy - 5]], (x, y) => ramp(az, 0.75, x, y));
  // 上顎
  const m = p.mouth;
  pc.poly([[hx + 3, hy - 4], [hx + 17, hy - 1], [hx + 17, hy + 1], [hx + 3, hy + 1]], (x, y) => ramp(az, 0.85 - (y - hy + 4) * 0.08, x, y));
  pc.poly([[hx + 1, hy + 1], [hx + 15, hy + 2 + m], [hx + 14, hy + 4 + m], [hx + 1, hy + 5]], (x, y) => ramp(az, 0.3, x, y));
  if (m > 0) {
    pc.poly([[hx + 4, hy + 1], [hx + 16, hy + 1], [hx + 14, hy + 2 + m], [hx + 4, hy + 3]], fire[2]);
    pc.set(hx + 15, hy + 1, '#f2e6c8'); pc.set(hx + 9, hy + 1, '#f2e6c8');
  }
  // 眼
  const ex = hx + 4, ey = hy - 2;
  if (p.eye === 'open') { pc.rect(ex, ey, 2, 1, '#ffd25a'); }
  else if (p.eye === 'rage') { pc.rect(ex - 1, ey - 1, 3, 2, '#ff7a1a'); pc.set(ex, ey - 1, '#fff6c0'); }
  else if (p.eye === 'closed') pc.rect(ex - 1, ey, 3, 1, OUTLINE);
  else { for (const [dx, dy] of [[0, 0], [1, 1], [-1, -1], [1, -1], [-1, 1]]) pc.set(ex + dx, ey + dy, '#111'); }

  leg(48, true, legOff[0]);
  wing(true);

  pc.outline(OUTLINE);
  return pc;
}

const WYVERN_POSES: Record<PoseKey, WyvernPose> = {
  idle: { leg: 0, wing: 0.2, neck: 0, headDy: 0, mouth: 0, fire: 0, eye: 'open', lean: 0 },
  walk1: { leg: 1, wing: 0.25, neck: 0, headDy: -1, mouth: 0, fire: 0, eye: 'open', lean: -1 },
  walk2: { leg: 2, wing: 0.15, neck: 0, headDy: 0, mouth: 0, fire: 0, eye: 'open', lean: 0 },
  tele: { leg: 0, wing: 1, neck: -3, headDy: -4, mouth: 2, fire: 2, eye: 'rage', lean: 1 },
  attack: { leg: 1, wing: 0.6, neck: 4, headDy: 6, mouth: 2, fire: 1, eye: 'rage', lean: 3 },
  slam: { leg: 0, wing: 0.8, neck: 5, headDy: 4, mouth: 4, fire: 2, eye: 'rage', lean: 1 },
  tired: { leg: 0, wing: 0, neck: 2, headDy: 10, mouth: 1, fire: 0, eye: 'closed', lean: 2 },
  dead: { leg: 0, wing: 0, neck: 3, headDy: 13, mouth: 1, fire: 0, eye: 'dead', lean: 3, gray: true },
};

// ───────────────────────── 輸出 ─────────────────────────
const BEAST_POSE_MAP: Record<PoseKey, BeastPose> = {
  idle: { leg: 0, bodyDy: 0, headDy: 0, headDx: 0, mouth: 0, crack: 1, eye: 'open' },
  walk1: { leg: 1, bodyDy: -1, headDy: -1, headDx: 0, mouth: 0, crack: 1, eye: 'open' },
  walk2: { leg: 2, bodyDy: 0, headDy: 0, headDx: 0, mouth: 0, crack: 1, eye: 'open' },
  tele: { leg: 0, bodyDy: 2, headDy: 4, headDx: 1, mouth: 2, crack: 2, eye: 'rage' },
  attack: { leg: 1, bodyDy: -1, headDy: 1, headDx: 3, mouth: 3, crack: 2, eye: 'rage' },
  slam: { leg: 0, bodyDy: 3, headDy: 6, headDx: 2, mouth: 3, crack: 2, eye: 'rage' },
  tired: { leg: 0, bodyDy: 3, headDy: 7, headDx: -1, mouth: 1, crack: 0, eye: 'closed' },
  dead: { leg: 0, bodyDy: 4, headDy: 9, headDx: -2, mouth: 1, crack: 0, eye: 'dead', gray: true },
};

const BUILDERS: Record<string, { build: (k: PoseKey) => PixelCanvas; center: [number, number]; feetY: number }> = {
  wyvern_alpha: { build: (k) => buildBeast(BEAST_POSE_MAP[k]), center: [42, 34], feetY: 58 },
  thunder_wolf: { build: (k) => buildWolf(WOLF_POSES[k]), center: [38, 28], feetY: 50 },
  azure_rath: { build: (k) => buildWyvern(WYVERN_POSES[k]), center: [48, 66], feetY: 92 },
  mob_lizard: { build: (k) => shrink(buildBeast(BEAST_POSE_MAP[k]), MOB_PAL.mob_lizard), center: [21, 17], feetY: 29 },
  mob_pup: { build: (k) => shrink(buildWolf(WOLF_POSES[k]), MOB_PAL.mob_pup), center: [19, 14], feetY: 25 },
  mob_drake: { build: (k) => shrink(buildWyvern(WYVERN_POSES[k]), MOB_PAL.mob_drake), center: [24, 33], feetY: 46 },
};

// ───────────────────────── 小怪：大型魔物縮小一半 + 單色調換色 ─────────────────────────
function lum(c: string) {
  const r = parseInt(c.slice(1, 3), 16), g = parseInt(c.slice(3, 5), 16), b = parseInt(c.slice(5, 7), 16);
  return (0.299 * r + 0.587 * g + 0.114 * b) / 255;
}
function shrink(src: PixelCanvas, pal: string[]): PixelCanvas {
  const w = Math.ceil(src.w / 2), h = Math.ceil(src.h / 2);
  const pc = new PixelCanvas(w, h);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const cs = [src.get(2 * x, 2 * y), src.get(2 * x + 1, 2 * y), src.get(2 * x, 2 * y + 1), src.get(2 * x + 1, 2 * y + 1)]
        .filter((c): c is string => !!c && c !== OUTLINE && c.startsWith('#') && c.length === 7);
      if (!cs.length) continue;
      const L = cs.reduce((a, c) => a + lum(c), 0) / cs.length;
      // 亮度對應到新色階（眼睛等極暗處保持深色）
      const t = Math.max(0, Math.min(0.999, (L - 0.04) * 1.9));
      pc.set(x, y, pal[Math.floor(t * pal.length)]);
    }
  }
  pc.outline(OUTLINE);
  return pc;
}
const MOB_PAL = {
  mob_lizard: ['#2a0e08', '#5a1e0c', '#9a3a12', '#d8621e', '#ffa24a', '#ffe0a0'],
  mob_pup: ['#1c1808', '#4a3c10', '#8a6e18', '#c8a224', '#f4d84a', '#fff6c0'],
  mob_drake: ['#08201f', '#10403e', '#1a6a66', '#2fa09a', '#6ad8d0', '#d0fff8'],
};

const artCache = new Map<string, MonsterArt>();
export function getMonsterArt(id: string): MonsterArt {
  let a = artCache.get(id);
  if (a) return a;
  const b = BUILDERS[id] ?? BUILDERS.wyvern_alpha;
  const poses: Record<string, HTMLCanvasElement> = {};
  const white: Record<string, HTMLCanvasElement> = {};
  for (const k of POSE_KEYS) {
    poses[k] = b.build(k).toCanvas();
    white[k] = silhouette(poses[k], '#ffffff');
  }
  a = { poses, white, center: b.center, feetY: b.feetY };
  artCache.set(id, a);
  return a;
}
