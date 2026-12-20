import type { MaterialDef } from '../types';

export const MATERIALS: Record<string, MaterialDef> = {
  // 熔岩鬥獸
  scale: { id: 'scale', name: '魔物鱗片', rarity: 1, color: '#e8ecf2' },
  claw: { id: 'claw', name: '銳利魔爪', rarity: 2, color: '#5fd38a' },
  plate: { id: 'plate', name: '逆鱗', rarity: 3, color: '#ffc845' },
  // 迅雷牙獸
  fur: { id: 'fur', name: '雷狼毛', rarity: 1, color: '#7aa6e0' },
  shell: { id: 'shell', name: '蓄電殼', rarity: 2, color: '#e8d36a' },
  jewel: { id: 'jewel', name: '雷光玉', rarity: 3, color: '#9ff3ff' },
  // 蒼火龍
  wscale: { id: 'wscale', name: '火龍鱗', rarity: 1, color: '#4a8fd8' },
  sac: { id: 'sac', name: '火炎袋', rarity: 2, color: '#ff7a3a' },
  ruby: { id: 'ruby', name: '火龍紅玉', rarity: 4, color: '#ff3b5a' },
};

export const MATERIAL_ORDER = ['scale', 'claw', 'plate', 'fur', 'shell', 'jewel', 'wscale', 'sac', 'ruby'];

export function materialName(id: string): string {
  return MATERIALS[id]?.name ?? id;
}
