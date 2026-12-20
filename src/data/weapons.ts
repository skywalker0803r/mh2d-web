import type { WeaponDef } from '../types';

const GS_CHARGE: [number, number, number] = [1.0, 1.8, 3.0];
const GS_ARC = (Math.PI * 2) / 3; // 120°

export const WEAPONS: WeaponDef[] = [
  {
    id: 'iron_gs', name: '鐵製大劍', tier: 1, baseDamage: 40,
    chargeMultipliers: GS_CHARGE, swingArcRad: GS_ARC, swingRange: 120,
    cost: {}, color: '#b8c0cc',
  },
  {
    id: 'bone_gs', name: '龍骨大劍', tier: 2, baseDamage: 75,
    chargeMultipliers: GS_CHARGE, swingArcRad: GS_ARC, swingRange: 125,
    cost: { scale: 3, claw: 1 }, requires: 'iron_gs', color: '#e9dcc0',
  },
  {
    id: 'rath_gs', name: '蒼火龍大劍', tier: 3, baseDamage: 140,
    chargeMultipliers: GS_CHARGE, swingArcRad: GS_ARC, swingRange: 130,
    cost: { scale: 5, claw: 3, plate: 1 }, requires: 'bone_gs', color: '#6fb6ff',
  },
  {
    id: 'elder_gs', name: '滅盡大劍', tier: 4, baseDamage: 260,
    chargeMultipliers: GS_CHARGE, swingArcRad: GS_ARC, swingRange: 138,
    cost: { scale: 10, claw: 6, plate: 3 }, requires: 'rath_gs', color: '#c77dff',
  },
];

export const STARTER_WEAPON_ID = 'iron_gs';

export function getWeapon(id: string): WeaponDef {
  return WEAPONS.find((w) => w.id === id) ?? WEAPONS[0];
}
