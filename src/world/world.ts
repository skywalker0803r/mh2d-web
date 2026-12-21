// 開放世界：每次出門以亂數種子生成；離主營地越遠 Rank 越高（每 BAND 世界單位 +1）
import type { Vec2 } from '../types';
import type { Bounds } from '../core/engine';
import { rng, makeNoise } from '../art/pixel';

/** 每一個 Rank 環帶的寬度（世界單位；畫面寬 1280） */
export const BAND = 1100;
/** 環帶最少生成到第幾階（新玩家也看得到三種地形） */
export const MIN_BANDS = 6;

export type BiomeId = 'lava' | 'thunder' | 'azure';
export const BIOMES: BiomeId[] = ['lava', 'thunder', 'azure'];
/** 每 2 個 Rank 換一種地形，循環 */
export function bandBiome(rank: number): BiomeId {
  return BIOMES[Math.floor((Math.max(1, rank) - 1) / 2) % 3];
}
export const BIOME_MONSTER: Record<BiomeId, string> = { lava: 'wyvern_alpha', thunder: 'thunder_wolf', azure: 'azure_rath' };
export const BIOME_MOB: Record<BiomeId, string> = { lava: 'mob_lizard', thunder: 'mob_pup', azure: 'mob_drake' };
/** 遺骸可採到的素材（該地形的常見素材） */
export const BIOME_COMMON: Record<BiomeId, string> = { lava: 'scale', thunder: 'fur', azure: 'wscale' };

export function rankAtDist(d: number) {
  return 1 + Math.floor(d / BAND);
}

export type ObstacleKind = 'rock' | 'lavapool' | 'tree' | 'boulder' | 'crystal' | 'pillar';
export interface Obstacle {
  x: number;
  y: number;
  /** 碰撞半徑 */
  r: number;
  kind: ObstacleKind;
  /** 平的（熔岩池）畫在地面層，不參與前後排序 */
  flat: boolean;
  variant: number;
}
export interface Outpost { x: number; y: number; rank: number; main: boolean }
export interface GatherNode { x: number; y: number; kind: 'herb' | 'bones'; rank: number; biome: BiomeId; taken: boolean; id: number }
export interface BigSpawn { x: number; y: number; rank: number; biome: BiomeId; monsterId: string }
export interface MobPack { x: number; y: number; rank: number; biome: BiomeId; count: number }

export interface WorldOptions {
  /** 測試用：不放障礙物、小怪、大型魔物、採集點 */
  empty?: boolean;
}

const CELL = 256;
const key = (cx: number, cy: number) => (cx + 32768) * 65536 + (cy + 32768);

export class World implements Bounds {
  readonly radius: number;
  obstacles: Obstacle[] = [];
  outposts: Outpost[] = [];
  nodes: GatherNode[] = [];
  bigs: BigSpawn[] = [];
  packs: MobPack[] = [];
  private grid = new Map<number, Obstacle[]>();
  private noise: (x: number, y: number, oct?: number) => number;

  constructor(readonly seed: number, readonly maxBand: number, opts: WorldOptions = {}) {
    this.radius = maxBand * BAND;
    this.noise = makeNoise(seed ^ 0x5bd1e995, 256);
    generate(this, opts);
  }

  /** 視覺上的地形（交界有雜訊抖動，讓邊界不是完美圓形） */
  biomeAt(x: number, y: number): BiomeId {
    const d = Math.hypot(x, y) + (this.noise(x / 900, y / 900, 2) - 0.5) * 300;
    return bandBiome(rankAtDist(Math.max(0, d)));
  }
  /** 難度只看與主營地的距離（不受雜訊影響，玩家才判斷得出來） */
  rankAt(x: number, y: number) {
    return rankAtDist(Math.hypot(x, y));
  }
  noiseAt(x: number, y: number, oct = 3) {
    return this.noise(x, y, oct);
  }

  // ── 空間格 ──
  addObstacle(o: Obstacle) {
    this.obstacles.push(o);
    const r = o.r;
    const x0 = Math.floor((o.x - r) / CELL), x1 = Math.floor((o.x + r) / CELL);
    const y0 = Math.floor((o.y - r) / CELL), y1 = Math.floor((o.y + r) / CELL);
    for (let cx = x0; cx <= x1; cx++) {
      for (let cy = y0; cy <= y1; cy++) {
        const k = key(cx, cy);
        let list = this.grid.get(k);
        if (!list) this.grid.set(k, (list = []));
        list.push(o);
      }
    }
  }
  /** 範圍內的障礙物（不重複） */
  obstaclesIn(x0: number, y0: number, x1: number, y1: number): Obstacle[] {
    const out = new Set<Obstacle>();
    const cx0 = Math.floor(x0 / CELL), cx1 = Math.floor(x1 / CELL);
    const cy0 = Math.floor(y0 / CELL), cy1 = Math.floor(y1 / CELL);
    for (let cx = cx0; cx <= cx1; cx++) {
      for (let cy = cy0; cy <= cy1; cy++) {
        const list = this.grid.get(key(cx, cy));
        if (list) for (const o of list) out.add(o);
      }
    }
    return [...out];
  }
  /** 這個位置放一個半徑 r 的圓會不會撞到障礙或出界 */
  isFree(x: number, y: number, r: number) {
    if (Math.hypot(x, y) > this.radius - r) return false;
    const cx = Math.floor(x / CELL), cy = Math.floor(y / CELL);
    for (let i = -1; i <= 1; i++) {
      for (let j = -1; j <= 1; j++) {
        const list = this.grid.get(key(cx + i, cy + j));
        if (!list) continue;
        for (const o of list) if (Math.hypot(x - o.x, y - o.y) < o.r + r) return false;
      }
    }
    return true;
  }

  // ── Bounds ──
  clamp(p: Vec2, radius: number): boolean {
    let hit = false;
    for (let iter = 0; iter < 2; iter++) {
      const cx = Math.floor(p.x / CELL), cy = Math.floor(p.y / CELL);
      for (let i = -1; i <= 1; i++) {
        for (let j = -1; j <= 1; j++) {
          const list = this.grid.get(key(cx + i, cy + j));
          if (!list) continue;
          for (const o of list) {
            const dx = p.x - o.x, dy = p.y - o.y;
            const min = o.r + radius;
            const d2 = dx * dx + dy * dy;
            if (d2 < min * min) {
              const d = Math.sqrt(d2) || 0.001;
              p.x = o.x + (dx / d) * min;
              p.y = o.y + (dy / d) * min;
              hit = true;
            }
          }
        }
      }
    }
    if (this.edge(p, radius)) hit = true;
    return hit;
  }
  clampTarget(p: Vec2, radius: number) {
    this.edge(p, radius);
  }
  private edge(p: Vec2, radius: number) {
    const d = Math.hypot(p.x, p.y);
    const max = this.radius - radius;
    if (d > max) {
      p.x = (p.x / d) * max;
      p.y = (p.y / d) * max;
      return true;
    }
    return false;
  }
}

/** 遠征世界的環帶數：最深解鎖再往外 2 階 */
export function worldBands(unlockedRank: number) {
  return Math.max(MIN_BANDS, unlockedRank + 2);
}

function generate(w: World, opts: WorldOptions) {
  const R = rng(w.seed);
  const maxBand = w.maxBand;
  const polar = (d: number, a: number) => ({ x: Math.cos(a) * d, y: Math.sin(a) * d });
  const far = (p: Vec2, list: Vec2[], min: number) => list.every((q) => Math.hypot(p.x - q.x, p.y - q.y) >= min);

  // 1) 營地與前哨（每個 Rank 環帶中間一座帳篷，可回營地；解鎖後可直接從這裡出發）
  w.outposts.push({ x: 0, y: 0, rank: 1, main: true });
  for (let k = 2; k <= maxBand; k++) {
    const a = R() * Math.PI * 2;
    w.outposts.push({ ...polar((k - 0.5) * BAND, a), rank: k, main: false });
  }
  if (opts.empty) return;

  // 保留區：圓形空地，不放障礙物
  const keep: { x: number; y: number; r: number }[] = w.outposts.map((o) => ({ x: o.x, y: o.y, r: o.main ? 300 : 230 }));

  // 2) 大型魔物（每環 1～3 隻，各自有一塊打得開的空地）
  for (let k = 1; k <= maxBand; k++) {
    const n = Math.min(3, Math.ceil((2 * k - 1) / 3));
    const biome = bandBiome(k);
    for (let i = 0; i < n; i++) {
      for (let tries = 0; tries < 40; tries++) {
        const d = k === 1 ? 600 + R() * 380 : (k - 1) * BAND + 260 + R() * (BAND - 520);
        const p = polar(d, R() * Math.PI * 2);
        if (!far(p, w.bigs, 900) || !far(p, w.outposts, 520)) continue;
        w.bigs.push({ ...p, rank: k, biome, monsterId: BIOME_MONSTER[biome] });
        keep.push({ x: p.x, y: p.y, r: 380 });
        break;
      }
    }
  }

  // 3) 小怪群
  let nodeId = 0;
  for (let k = 1; k <= maxBand; k++) {
    const n = k === 1 ? 4 : Math.min(24, 3 * (2 * k - 1));
    const biome = bandBiome(k);
    for (let i = 0; i < n; i++) {
      for (let tries = 0; tries < 30; tries++) {
        const d = k === 1 ? 420 + R() * 620 : (k - 1) * BAND + 60 + R() * (BAND - 120);
        const p = polar(d, R() * Math.PI * 2);
        if (!far(p, w.outposts, 300) || !far(p, w.bigs, 480) || !far(p, w.packs, 320)) continue;
        w.packs.push({ ...p, rank: k, biome, count: 2 + (R() < 0.45 ? 1 : 0) });
        keep.push({ x: p.x, y: p.y, r: 110 });
        break;
      }
    }
    // 4) 採集點：藥草（補藥水）與魔物遺骸（該地形常見素材）
    const m = k === 1 ? 5 : Math.min(16, 2 * (2 * k - 1));
    for (let i = 0; i < m; i++) {
      for (let tries = 0; tries < 30; tries++) {
        const d = k === 1 ? 260 + R() * 800 : (k - 1) * BAND + 40 + R() * (BAND - 80);
        const p = polar(d, R() * Math.PI * 2);
        if (!far(p, w.outposts, 200) || !far(p, w.nodes, 220)) continue;
        w.nodes.push({ ...p, kind: R() < 0.5 ? 'herb' : 'bones', rank: k, biome, taken: false, id: nodeId++ });
        keep.push({ x: p.x, y: p.y, r: 46 });
        break;
      }
    }
  }

  // 5) 障礙物群：抖動格點撒點；每群 1～4 個圓、群與群之間至少留 100 的縫 → 不會圍出封閉區域
  const GAP = 100;
  const STEP = 270;
  const clusters: { x: number; y: number; r: number }[] = [];
  const cgrid = new Map<number, { x: number; y: number; r: number }[]>();
  const CC = 512;
  const near = (x: number, y: number) => {
    const out: { x: number; y: number; r: number }[] = [];
    const cx = Math.floor(x / CC), cy = Math.floor(y / CC);
    for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) {
      const l = cgrid.get(key(cx + i, cy + j));
      if (l) out.push(...l);
    }
    return out;
  };
  const kgrid = new Map<number, { x: number; y: number; r: number }[]>();
  for (const z of keep) {
    const x0 = Math.floor((z.x - z.r) / CC), x1 = Math.floor((z.x + z.r) / CC);
    const y0 = Math.floor((z.y - z.r) / CC), y1 = Math.floor((z.y + z.r) / CC);
    for (let cx = x0; cx <= x1; cx++) for (let cy = y0; cy <= y1; cy++) {
      const k = key(cx, cy);
      let l = kgrid.get(k);
      if (!l) kgrid.set(k, (l = []));
      l.push(z);
    }
  }
  const lim = w.radius;
  for (let gx = -lim; gx < lim; gx += STEP) {
    for (let gy = -lim; gy < lim; gy += STEP) {
      const cx = gx + R() * STEP, cy = gy + R() * STEP;
      const d = Math.hypot(cx, cy);
      if (d > lim - 160) continue;
      const biome = w.biomeAt(cx, cy);
      const density = biome === 'thunder' ? 0.62 : biome === 'lava' ? 0.55 : 0.5;
      if (R() > density) continue;
      // 群組成
      const parts: Obstacle[] = [];
      let kind: ObstacleKind;
      const roll = R();
      if (biome === 'lava') kind = roll < 0.28 ? 'lavapool' : 'rock';
      else if (biome === 'thunder') kind = roll < 0.6 ? 'tree' : 'boulder';
      else kind = roll < 0.5 ? 'crystal' : 'pillar';
      if (kind === 'lavapool') {
        parts.push({ x: cx, y: cy, r: 46 + R() * 40, kind, flat: true, variant: Math.floor(R() * 3) });
      } else {
        const n = 1 + Math.floor(R() * (kind === 'tree' ? 4 : 3));
        for (let i = 0; i < n; i++) {
          const a = R() * Math.PI * 2, o = i === 0 ? 0 : 24 + R() * 30;
          const base = kind === 'tree' ? 22 : kind === 'pillar' ? 24 : kind === 'crystal' ? 22 : 26;
          parts.push({ x: cx + Math.cos(a) * o, y: cy + Math.sin(a) * o, r: base + R() * (kind === 'tree' ? 12 : 30), kind, flat: false, variant: Math.floor(R() * 3) });
        }
      }
      let br = 0;
      for (const p of parts) br = Math.max(br, Math.hypot(p.x - cx, p.y - cy) + p.r);
      // 保留區與既有群
      const kz = kgrid.get(key(Math.floor(cx / CC), Math.floor(cy / CC))) ?? [];
      let ok = true;
      for (let i = -1; i <= 1 && ok; i++) for (let j = -1; j <= 1 && ok; j++) {
        for (const z of kgrid.get(key(Math.floor(cx / CC) + i, Math.floor(cy / CC) + j)) ?? []) {
          if (Math.hypot(cx - z.x, cy - z.y) < z.r + br) { ok = false; break; }
        }
      }
      void kz;
      if (!ok) continue;
      for (const c of near(cx, cy)) {
        if (Math.hypot(cx - c.x, cy - c.y) < c.r + br + GAP) { ok = false; break; }
      }
      if (!ok) continue;
      const cl = { x: cx, y: cy, r: br };
      clusters.push(cl);
      const k = key(Math.floor(cx / CC), Math.floor(cy / CC));
      let l = cgrid.get(k);
      if (!l) cgrid.set(k, (l = []));
      l.push(cl);
      for (const p of parts) w.addObstacle(p);
    }
  }
}
