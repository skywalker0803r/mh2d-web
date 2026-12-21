// 素材扣除、裝備鍛造/切換邏輯
import { t } from '../i18n';
import type { SaveData, WeaponDef } from '../types';
import { WEAPONS, getWeapon } from '../data/weapons';

export type ForgeStatus = 'OWNED' | 'CRAFTABLE' | 'LOCKED_PREREQ' | 'MISSING_MATERIALS';

export function forgeStatus(save: SaveData, w: WeaponDef): ForgeStatus {
  if (save.ownedWeaponIds.includes(w.id)) return 'OWNED';
  if (w.requires && !save.ownedWeaponIds.includes(w.requires)) return 'LOCKED_PREREQ';
  return hasMaterials(save, w.cost) ? 'CRAFTABLE' : 'MISSING_MATERIALS';
}

export function hasMaterials(save: SaveData, cost: Record<string, number>) {
  return Object.entries(cost).every(([id, n]) => (save.inventory[id] ?? 0) >= n);
}

/** 鍛造：成功時扣素材、加入擁有清單並自動裝備。回傳新存檔（不改動原物件） */
export function craftWeapon(save: SaveData, weaponId: string): { ok: boolean; save: SaveData; reason?: string } {
  const w = WEAPONS.find((x) => x.id === weaponId);
  if (!w) return { ok: false, save, reason: t('err.noItem') };
  const st = forgeStatus(save, w);
  if (st === 'OWNED') return { ok: false, save, reason: t('err.owned') };
  if (st === 'LOCKED_PREREQ') return { ok: false, save, reason: t('err.needPrereq', { name: getWeapon(w.requires!).name }) };
  if (st === 'MISSING_MATERIALS') return { ok: false, save, reason: t('err.noMats') };
  const inventory = { ...save.inventory };
  for (const [id, n] of Object.entries(w.cost)) inventory[id] = (inventory[id] ?? 0) - n;
  return {
    ok: true,
    save: { ...save, inventory, ownedWeaponIds: [...save.ownedWeaponIds, w.id], equippedWeaponId: w.id },
  };
}

export function equipWeapon(save: SaveData, weaponId: string): SaveData {
  if (!save.ownedWeaponIds.includes(weaponId)) return save;
  return { ...save, equippedWeaponId: weaponId };
}

export function addMaterials(save: SaveData, drops: Record<string, number>): SaveData {
  const inventory = { ...save.inventory };
  for (const [id, n] of Object.entries(drops)) inventory[id] = (inventory[id] ?? 0) + n;
  return { ...save, inventory };
}
