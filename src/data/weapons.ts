import type { WeaponDef, WeaponType } from '../types';

const GS: [number, number, number] = [1.0, 1.8, 3.0];
const DB: [number, number, number] = [1.0, 1.0, 1.6];
const HM: [number, number, number] = [1.0, 1.6, 2.6];
const ARC120 = (Math.PI * 2) / 3;
const ARC100 = (Math.PI * 100) / 180;

export const WEAPON_TYPES: { type: WeaponType; name: string; hint: string }[] = [
  { type: 'greatsword', name: '大劍', hint: '左鍵/J 按住蓄力・放開斬' },
  { type: 'dual', name: '雙劍', hint: '左鍵/J 連擊（可按住）' },
  { type: 'hammer', name: '大錘', hint: '左鍵/J 移動中蓄力・3段重擊' },
];

export const WEAPONS: WeaponDef[] = [
  // ── 大劍 ──
  { id: 'iron_gs', name: '鐵製大劍', type: 'greatsword', tier: 1, baseDamage: 40, chargeMultipliers: GS, swingArcRad: ARC120, swingRange: 120, cost: {}, color: '#b8c0cc' },
  { id: 'bone_gs', name: '龍骨大劍', type: 'greatsword', tier: 2, baseDamage: 75, chargeMultipliers: GS, swingArcRad: ARC120, swingRange: 125, cost: { scale: 3, claw: 1 }, requires: 'iron_gs', color: '#e9dcc0' },
  { id: 'rath_gs', name: '蒼火龍大劍', type: 'greatsword', tier: 3, baseDamage: 140, chargeMultipliers: GS, swingArcRad: ARC120, swingRange: 130, cost: { wscale: 4, sac: 2, plate: 1 }, requires: 'bone_gs', color: '#6fb6ff' },
  { id: 'elder_gs', name: '滅盡大劍', type: 'greatsword', tier: 4, baseDamage: 260, chargeMultipliers: GS, swingArcRad: ARC120, swingRange: 138, cost: { scale: 10, plate: 3, jewel: 2, ruby: 2 }, requires: 'rath_gs', color: '#c77dff' },
  // ── 雙劍 ──
  { id: 'iron_db', name: '鐵製雙劍', type: 'dual', tier: 1, baseDamage: 14, chargeMultipliers: DB, swingArcRad: ARC100, swingRange: 95, cost: {}, color: '#b8c0cc' },
  { id: 'thunder_db', name: '迅雷雙刃', type: 'dual', tier: 2, baseDamage: 30, chargeMultipliers: DB, swingArcRad: ARC100, swingRange: 100, cost: { fur: 4, shell: 2 }, requires: 'iron_db', color: '#ffe14a' },
  { id: 'blaze_db', name: '蒼焰雙牙', type: 'dual', tier: 3, baseDamage: 56, chargeMultipliers: DB, swingArcRad: ARC100, swingRange: 105, cost: { wscale: 4, sac: 2, jewel: 1 }, requires: 'thunder_db', color: '#4a8fd8' },
  // ── 大錘 ──
  { id: 'iron_hm', name: '鐵製大錘', type: 'hammer', tier: 1, baseDamage: 45, chargeMultipliers: HM, swingArcRad: ARC120, swingRange: 105, cost: {}, color: '#b8c0cc' },
  { id: 'magma_hm', name: '熔岩碎錘', type: 'hammer', tier: 2, baseDamage: 88, chargeMultipliers: HM, swingArcRad: ARC120, swingRange: 110, cost: { scale: 4, claw: 2, plate: 1 }, requires: 'iron_hm', color: '#ef6a14' },
  { id: 'thunder_hm', name: '雷鳴巨錘', type: 'hammer', tier: 3, baseDamage: 160, chargeMultipliers: HM, swingArcRad: ARC120, swingRange: 115, cost: { fur: 5, shell: 3, jewel: 2 }, requires: 'magma_hm', color: '#ffe14a' },
];

export const STARTER_WEAPON_ID = 'iron_gs';
export const STARTER_WEAPON_IDS = ['iron_gs', 'iron_db', 'iron_hm'];

export function getWeapon(id: string): WeaponDef {
  return WEAPONS.find((w) => w.id === id) ?? WEAPONS[0];
}
export function weaponTypeInfo(t: WeaponType) {
  return WEAPON_TYPES.find((x) => x.type === t)!;
}
