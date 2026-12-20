import type { MonsterDef } from '../types';

const DEG = Math.PI / 180;

export const MONSTERS: Record<string, MonsterDef> = {
  wyvern_alpha: {
    id: 'wyvern_alpha',
    name: '熔岩鬥獸',
    title: '鈍重的岩甲獸，直線衝撞與震地',
    unlockRank: 1,
    baseHp: 450,
    baseDamage: 20,
    radius: 46,
    speed: 120,
    attacks: [
      { id: 'charge', name: '衝撞', shape: 'line', anchor: 'self', motion: 'dash', minRange: 120, maxRange: 400, weight: 65, dmgMul: 1, active: 0.25, length: 420 },
      { id: 'slam', name: '震地', shape: 'circle', anchor: 'self', motion: 'none', minRange: 0, maxRange: 150, weight: 50, dmgMul: 1, active: 0.22, radius: 165 },
    ],
    drops: [
      { materialId: 'scale', min: 2, max: 4, chance: 1.0 },
      { materialId: 'claw', min: 1, max: 2, chance: 0.6, chancePerRank: 0.1 },
      { materialId: 'plate', min: 1, max: 1, chance: 0.15, chancePerRank: 0.3 },
    ],
  },
  thunder_wolf: {
    id: 'thunder_wolf',
    name: '迅雷牙獸',
    title: '敏捷的雷狼，飛撲、落雷、掃尾',
    unlockRank: 3,
    baseHp: 380,
    baseDamage: 16,
    radius: 38,
    speed: 190,
    attacks: [
      { id: 'pounce', name: '飛撲', shape: 'circle', anchor: 'target', motion: 'leap', minRange: 140, maxRange: 380, weight: 50, dmgMul: 1.1, active: 0.28, radius: 85 },
      { id: 'thunder', name: '落雷', shape: 'rain', anchor: 'target', motion: 'none', minRange: 0, maxRange: 520, weight: 40, dmgMul: 0.9, active: 0.2, radius: 55, count: 5, spread: 170 },
      { id: 'sweep', name: '掃尾', shape: 'cone', anchor: 'self', motion: 'none', minRange: 0, maxRange: 130, weight: 35, dmgMul: 1, active: 0.22, radius: 150, arc: 220 * DEG },
    ],
    drops: [
      { materialId: 'fur', min: 2, max: 4, chance: 1.0 },
      { materialId: 'shell', min: 1, max: 2, chance: 0.55, chancePerRank: 0.1 },
      { materialId: 'jewel', min: 1, max: 1, chance: 0.1, chancePerRank: 0.25 },
    ],
  },
  azure_rath: {
    id: 'azure_rath',
    name: '蒼火龍',
    title: '天空的王者，火球、火焰吐息',
    unlockRank: 5,
    baseHp: 520,
    baseDamage: 22,
    radius: 50,
    speed: 110,
    attacks: [
      { id: 'fireball', name: '火球', shape: 'line', anchor: 'self', motion: 'projectile', minRange: 200, maxRange: 600, weight: 45, dmgMul: 1, active: 0.28, length: 620, width: 44 },
      { id: 'breath', name: '火焰吐息', shape: 'cone', anchor: 'self', motion: 'none', minRange: 90, maxRange: 300, weight: 35, dmgMul: 1.2, active: 0.28, radius: 320, arc: 70 * DEG },
      { id: 'charge', name: '低空衝撞', shape: 'line', anchor: 'self', motion: 'dash', minRange: 140, maxRange: 400, weight: 25, dmgMul: 1, active: 0.25, length: 420 },
      { id: 'tail', name: '甩尾', shape: 'circle', anchor: 'self', motion: 'none', minRange: 0, maxRange: 120, weight: 40, dmgMul: 0.9, active: 0.22, radius: 130 },
    ],
    drops: [
      { materialId: 'wscale', min: 2, max: 4, chance: 1.0 },
      { materialId: 'sac', min: 1, max: 2, chance: 0.55, chancePerRank: 0.1 },
      { materialId: 'ruby', min: 1, max: 1, chance: 0.08, chancePerRank: 0.2 },
    ],
  },
};

export const MONSTER_ORDER = ['wyvern_alpha', 'thunder_wolf', 'azure_rath'];
export const DEFAULT_MONSTER_ID = 'wyvern_alpha';

export function getMonster(id: string): MonsterDef {
  return MONSTERS[id] ?? MONSTERS[DEFAULT_MONSTER_ID];
}

/** 4.3 無限升階公式 */
export function scaledMonsterStats(def: MonsterDef, rank: number) {
  const r = Math.max(1, Math.floor(rank));
  return {
    hp: Math.round(def.baseHp * Math.pow(1.45, r - 1)),
    damage: Math.round(def.baseDamage * Math.pow(1.18, r - 1)),
    dropBonusMultiplier: 1 + (r - 1) * 0.25,
  };
}

export function dropChance(d: MonsterDef['drops'][number], rank: number) {
  return Math.min(1, d.chance + (rank >= 2 ? (d.chancePerRank ?? 0) * (rank - 1) : 0));
}

/** 依 Rank 結算掉落；rng 可注入以便測試 */
export function rollDrops(def: MonsterDef, rank: number, rng: () => number = Math.random): Record<string, number> {
  const { dropBonusMultiplier } = scaledMonsterStats(def, rank);
  const out: Record<string, number> = {};
  for (const d of def.drops) {
    if (rng() >= dropChance(d, rank)) continue;
    const base = d.min + Math.floor(rng() * (d.max - d.min + 1));
    const count = Math.max(1, Math.round(base * dropBonusMultiplier));
    out[d.materialId] = (out[d.materialId] ?? 0) + count;
  }
  return out;
}
