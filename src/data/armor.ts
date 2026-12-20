import type { ArmorDef, ArmorSetDef, ArmorSlot } from '../types';

export const ARMOR_SLOTS: { slot: ArmorSlot; name: string }[] = [
  { slot: 'head', name: '頭' },
  { slot: 'chest', name: '身' },
  { slot: 'legs', name: '腳' },
];

export const ARMOR_SETS: Record<string, ArmorSetDef> = {
  iron: {
    id: 'iron', name: '鐵甲', skillName: '—', upgradeMats: ['scale'],
    palette: { helm: ['#3c4152', '#7a8294', '#c9d0dc'], body: ['#3c4152', '#6b7488', '#b7c0cf'], legs: ['#3a3346', '#5a4f6a'], boots: ['#2a1a12', '#6a4228'], scarf: ['#8c2232', '#d8463f'] },
  },
  lava: {
    id: 'lava', name: '岩甲', skillName: '鬥獸之軀', upgradeMats: ['scale', 'claw', 'plate'],
    bonus2: { maxHp: 15 }, bonus3: { maxHp: 30 },
    palette: { helm: ['#231b27', '#4c3f52', '#ff7a1a'], body: ['#2b2430', '#544858', '#ef6a14'], legs: ['#2b2430', '#4c3f52'], boots: ['#1d1820', '#a8320f'], scarf: ['#a8320f', '#ffa22a'] },
  },
  thunder: {
    id: 'thunder', name: '雷狼', skillName: '雷狼迅捷', upgradeMats: ['fur', 'shell', 'jewel'],
    bonus2: { iframeBonus: 0.05, staminaMul: 1.25 }, bonus3: { iframeBonus: 0.1, staminaMul: 1.5 },
    palette: { helm: ['#23305a', '#344a88', '#ffe14a'], body: ['#23305a', '#5677c0', '#ffe14a'], legs: ['#151b33', '#344a88'], boots: ['#151b33', '#b8901f'], scarf: ['#b8901f', '#ffe14a'] },
  },
  azure: {
    id: 'azure', name: '蒼火', skillName: '火龍之怒', upgradeMats: ['wscale', 'sac', 'ruby'],
    bonus2: { weakMul: 1.45 }, bonus3: { weakMul: 1.6 },
    palette: { helm: ['#1a2f58', '#2a5294', '#8cc4f4'], body: ['#1a2f58', '#4a85d0', '#ff7a1a'], legs: ['#0f1830', '#2a5294'], boots: ['#0f1830', '#c2410c'], scarf: ['#c2410c', '#ffd25a'] },
  },
};
export const ARMOR_SET_ORDER = ['iron', 'lava', 'thunder', 'azure'];

const mk = (setId: string, prefix: string, def: number, per: number, costs: [Record<string, number>, Record<string, number>, Record<string, number>]): ArmorDef[] => [
  { id: `${setId}_head`, name: `${prefix}頭盔`, slot: 'head', setId, defense: def, defensePerLevel: per, cost: costs[0] },
  { id: `${setId}_chest`, name: `${prefix}${setId === 'iron' ? '鎧甲' : '胸甲'}`, slot: 'chest', setId, defense: def, defensePerLevel: per, cost: costs[1] },
  { id: `${setId}_legs`, name: `${prefix}護腿`, slot: 'legs', setId, defense: def, defensePerLevel: per, cost: costs[2] },
];

export const ARMORS: ArmorDef[] = [
  ...mk('iron', '鐵製', 5, 2, [{}, {}, {}]),
  ...mk('lava', '岩甲', 12, 3, [{ scale: 3, claw: 1 }, { scale: 4, claw: 2, plate: 1 }, { scale: 3, claw: 2 }]),
  ...mk('thunder', '雷狼', 16, 4, [{ fur: 3, shell: 1 }, { fur: 4, shell: 2, jewel: 1 }, { fur: 3, shell: 2 }]),
  ...mk('azure', '蒼火', 20, 5, [{ wscale: 3, sac: 1 }, { wscale: 4, sac: 2, ruby: 1 }, { wscale: 3, sac: 2 }]),
];

export const STARTER_ARMOR: Record<ArmorSlot, string> = { head: 'iron_head', chest: 'iron_chest', legs: 'iron_legs' };
export const MAX_ARMOR_LEVEL = 5;

export function getArmor(id: string): ArmorDef {
  return ARMORS.find((a) => a.id === id) ?? ARMORS[0];
}
export function armorDefense(a: ArmorDef, level: number) {
  return a.defense + a.defensePerLevel * level;
}
/** 強化費用：等級 L → L+1 */
export function upgradeCost(a: ArmorDef, level: number): Record<string, number> {
  const [common, mid, rare] = ARMOR_SETS[a.setId].upgradeMats;
  const c: Record<string, number> = { [common]: 2 + 2 * level };
  if (mid) c[mid] = 1 + level;
  if (rare && level >= 3) c[rare] = 1;
  return c;
}
/** 減傷公式 */
export function mitigate(dmg: number, defense: number) {
  return Math.max(1, Math.round((dmg * 100) / (100 + Math.max(0, defense))));
}
