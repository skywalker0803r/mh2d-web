import type { MonsterDef } from '../types';

export const MONSTERS: Record<string, MonsterDef> = {
  wyvern_alpha: {
    id: 'wyvern_alpha',
    name: '熔岩鬥獸',
    baseHp: 450,
    baseDamage: 20,
    radius: 46,
    speed: 120,
    drops: [
      { materialId: 'scale', min: 2, max: 4, chance: 1.0 },
      { materialId: 'claw', min: 1, max: 2, chance: 0.6, chancePerRank: 0.1 },
      { materialId: 'plate', min: 1, max: 1, chance: 0.15, chancePerRank: 0.3 },
    ],
  },
};

export const DEFAULT_MONSTER_ID = 'wyvern_alpha';

/** 4.3 無限升階公式 */
export function scaledMonsterStats(def: MonsterDef, rank: number) {
  const r = Math.max(1, Math.floor(rank));
  return {
    hp: Math.round(def.baseHp * Math.pow(1.45, r - 1)),
    damage: Math.round(def.baseDamage * Math.pow(1.18, r - 1)),
    dropBonusMultiplier: 1 + (r - 1) * 0.25,
  };
}

/** 依 Rank 結算掉落；rng 可注入以便測試 */
export function rollDrops(def: MonsterDef, rank: number, rng: () => number = Math.random): Record<string, number> {
  const { dropBonusMultiplier } = scaledMonsterStats(def, rank);
  const out: Record<string, number> = {};
  for (const d of def.drops) {
    const chance = Math.min(1, d.chance + (rank >= 2 ? (d.chancePerRank ?? 0) * (rank - 1) : 0));
    if (rng() >= chance) continue;
    const base = d.min + Math.floor(rng() * (d.max - d.min + 1));
    const count = Math.max(1, Math.round(base * dropBonusMultiplier));
    out[d.materialId] = (out[d.materialId] ?? 0) + count;
  }
  return out;
}
