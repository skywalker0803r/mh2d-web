import type { MaterialDef } from '../types';

export const MATERIALS: Record<string, MaterialDef> = {
  scale: { id: 'scale', name: '魔物鱗片', rarity: 1, color: '#e8ecf2' },
  claw: { id: 'claw', name: '銳利魔爪', rarity: 2, color: '#5fd38a' },
  plate: { id: 'plate', name: '逆鱗', rarity: 3, color: '#ffc845' },
};

export const MATERIAL_ORDER = ['scale', 'claw', 'plate'];

export function materialName(id: string): string {
  return MATERIALS[id]?.name ?? id;
}
