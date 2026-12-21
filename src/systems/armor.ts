// 防具鍛造 / 強化 / 裝備，以及由裝備計算玩家數值（Loadout）
import { t } from '../i18n';
import type { ArmorDef, ArmorSlot, Loadout, SaveData, SkillEffect } from '../types';
import { ARMORS, ARMOR_SETS, MAX_ARMOR_LEVEL, armorDefense, getArmor, upgradeCost } from '../data/armor';
import { hasMaterials } from './crafting';

export type ArmorStatus = 'OWNED' | 'CRAFTABLE' | 'MISSING_MATERIALS';

export function armorStatus(save: SaveData, a: ArmorDef): ArmorStatus {
  if (a.id in save.ownedArmor) return 'OWNED';
  return hasMaterials(save, a.cost) ? 'CRAFTABLE' : 'MISSING_MATERIALS';
}

function spend(save: SaveData, cost: Record<string, number>) {
  const inventory = { ...save.inventory };
  for (const [id, n] of Object.entries(cost)) inventory[id] = (inventory[id] ?? 0) - n;
  return inventory;
}

/** 鍛造防具：成功時扣素材並自動裝備到該部位 */
export function craftArmor(save: SaveData, id: string): { ok: boolean; save: SaveData; reason?: string } {
  const a = ARMORS.find((x) => x.id === id);
  if (!a) return { ok: false, save, reason: t('err.noItem') };
  const st = armorStatus(save, a);
  if (st === 'OWNED') return { ok: false, save, reason: t('err.owned') };
  if (st === 'MISSING_MATERIALS') return { ok: false, save, reason: t('err.noMats') };
  return {
    ok: true,
    save: {
      ...save,
      inventory: spend(save, a.cost),
      ownedArmor: { ...save.ownedArmor, [a.id]: 0 },
      equippedArmor: { ...save.equippedArmor, [a.slot]: a.id },
    },
  };
}

export function upgradeArmor(save: SaveData, id: string): { ok: boolean; save: SaveData; reason?: string } {
  const a = ARMORS.find((x) => x.id === id);
  if (!a || !(id in save.ownedArmor)) return { ok: false, save, reason: t('err.notOwned') };
  const lv = save.ownedArmor[id];
  if (lv >= MAX_ARMOR_LEVEL) return { ok: false, save, reason: t('err.maxed') };
  const cost = upgradeCost(a, lv);
  if (!hasMaterials(save, cost)) return { ok: false, save, reason: t('err.noMats') };
  return { ok: true, save: { ...save, inventory: spend(save, cost), ownedArmor: { ...save.ownedArmor, [id]: lv + 1 } } };
}

export function equipArmor(save: SaveData, id: string): SaveData {
  if (!(id in save.ownedArmor)) return save;
  const a = getArmor(id);
  return { ...save, equippedArmor: { ...save.equippedArmor, [a.slot]: id } };
}

export const BASE_EFFECT: SkillEffect = { maxHp: 0, iframeBonus: 0, staminaMul: 1, weakMul: 1.35 };

/** 依裝備算出總防禦與套裝技能 */
export function computeLoadout(save: SaveData): Loadout {
  const slots: ArmorSlot[] = ['head', 'chest', 'legs'];
  let defense = 0;
  const count: Record<string, number> = {};
  const sets = {} as Record<ArmorSlot, string>;
  for (const slot of slots) {
    const a = getArmor(save.equippedArmor[slot]);
    defense += armorDefense(a, save.ownedArmor[a.id] ?? 0);
    count[a.setId] = (count[a.setId] ?? 0) + 1;
    sets[slot] = a.setId;
  }
  const eff: SkillEffect = { ...BASE_EFFECT };
  const skills: string[] = [];
  for (const [setId, n] of Object.entries(count)) {
    const set = ARMOR_SETS[setId];
    const b = n >= 3 ? set.bonus3 : n >= 2 ? set.bonus2 : undefined;
    if (!b) continue;
    if (b.maxHp) eff.maxHp += b.maxHp;
    if (b.iframeBonus) eff.iframeBonus += b.iframeBonus;
    if (b.staminaMul) eff.staminaMul *= b.staminaMul;
    if (b.weakMul) eff.weakMul = Math.max(eff.weakMul, b.weakMul);
    skills.push(t('skill.withCount', { name: set.skillName, n: n >= 3 ? 3 : 2 }));
  }
  return { ...eff, defense, skills, sets };
}

/** 技能效果的文字說明 */
export function describeBonus(b?: Partial<SkillEffect>): string {
  if (!b) return '—';
  const out: string[] = [];
  if (b.maxHp) out.push(t('bonus.hp', { v: b.maxHp }));
  if (b.iframeBonus) out.push(t('bonus.iframe', { v: b.iframeBonus }));
  if (b.staminaMul) out.push(t('bonus.stamina', { v: b.staminaMul }));
  if (b.weakMul) out.push(t('bonus.weak', { v: b.weakMul }));
  return out.join('、');
}
