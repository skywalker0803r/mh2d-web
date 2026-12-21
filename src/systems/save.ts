// 存檔讀寫與重置（一般網頁用 localStorage；CrazyGames 上用平台 Data 模組）
import type { SaveData } from '../types';
import { STARTER_WEAPON_ID, STARTER_WEAPON_IDS, WEAPONS } from '../data/weapons';
import { MONSTERS, DEFAULT_MONSTER_ID } from '../data/monsters';
import { ARMORS, STARTER_ARMOR, MAX_ARMOR_LEVEL, getArmor } from '../data/armor';
import type { ArmorSlot } from '../types';
import { MATERIALS } from '../data/materials';
import { platform } from '../platform/crazy';

export const SAVE_KEY = 'mh2d-web.save.v1';

export function defaultSave(): SaveData {
  return {
    unlockedRank: 1,
    currentRank: 1,
    selectedMonsterId: DEFAULT_MONSTER_ID,
    ownedArmor: Object.fromEntries(Object.values(STARTER_ARMOR).map((id) => [id, 0])),
    equippedArmor: { ...STARTER_ARMOR },
    equippedWeaponId: STARTER_WEAPON_ID,
    ownedWeaponIds: [...STARTER_WEAPON_IDS],
    inventory: Object.fromEntries(Object.keys(MATERIALS).map((k) => [k, 0])),
  };
}

/** 驗證並修補任何不完整 / 損毀的存檔 */
export function sanitize(raw: unknown): SaveData {
  const d = defaultSave();
  if (!raw || typeof raw !== 'object') return d;
  const r = raw as Partial<SaveData>;
  const int = (v: unknown, min: number, fb: number) =>
    typeof v === 'number' && Number.isFinite(v) ? Math.max(min, Math.floor(v)) : fb;

  const unlockedRank = int(r.unlockedRank, 1, 1);
  const currentRank = Math.min(unlockedRank, int(r.currentRank, 1, 1));
  const validIds = new Set(WEAPONS.map((w) => w.id));
  const owned = Array.isArray(r.ownedWeaponIds)
    ? r.ownedWeaponIds.filter((id): id is string => typeof id === 'string' && validIds.has(id))
    : [];
  // 舊存檔遷移：自動補上所有初始武器
  const ownedUnique = [...new Set([...STARTER_WEAPON_IDS, ...owned])];
  const equipped =
    typeof r.equippedWeaponId === 'string' && ownedUnique.includes(r.equippedWeaponId)
      ? r.equippedWeaponId
      : STARTER_WEAPON_ID;
  const inventory: Record<string, number> = { ...d.inventory };
  if (r.inventory && typeof r.inventory === 'object') {
    for (const [k, v] of Object.entries(r.inventory)) {
      if (MATERIALS[k]) inventory[k] = int(v, 0, 0);
    }
  }
  // 已解鎖才可選擇；否則回到預設魔物
  const mid = typeof r.selectedMonsterId === 'string' ? r.selectedMonsterId : DEFAULT_MONSTER_ID;
  const selectedMonsterId = MONSTERS[mid] && MONSTERS[mid].unlockRank <= unlockedRank ? mid : DEFAULT_MONSTER_ID;
  // 防具：舊存檔自動補上鐵甲；等級限制在 0~5；裝備必須是已擁有且部位正確
  const ownedArmor: Record<string, number> = Object.fromEntries(Object.values(STARTER_ARMOR).map((id) => [id, 0]));
  if (r.ownedArmor && typeof r.ownedArmor === 'object') {
    for (const [id, lv] of Object.entries(r.ownedArmor)) {
      if (ARMORS.some((a) => a.id === id)) ownedArmor[id] = Math.min(MAX_ARMOR_LEVEL, int(lv, 0, 0));
    }
  }
  const equippedArmor = { ...STARTER_ARMOR };
  if (r.equippedArmor && typeof r.equippedArmor === 'object') {
    for (const slot of ['head', 'chest', 'legs'] as ArmorSlot[]) {
      const id = (r.equippedArmor as Record<string, unknown>)[slot];
      if (typeof id === 'string' && id in ownedArmor && getArmor(id).slot === slot) equippedArmor[slot] = id;
    }
  }
  return { unlockedRank, currentRank, selectedMonsterId, ownedArmor, equippedArmor, equippedWeaponId: equipped, ownedWeaponIds: ownedUnique, inventory };
}

export function loadSave(): SaveData {
  try {
    let txt = platform.getItem(SAVE_KEY);
    // 第一次在平台上玩：把這台瀏覽器原本的 localStorage 存檔搬到平台存檔
    if (!txt && platform.usingCloudSave) {
      try { txt = localStorage.getItem(SAVE_KEY); } catch { txt = null; }
      if (txt) platform.setItem(SAVE_KEY, txt);
    }
    if (!txt) return defaultSave();
    return sanitize(JSON.parse(txt));
  } catch {
    return defaultSave();
  }
}

export function writeSave(data: SaveData): boolean {
  try {
    return platform.setItem(SAVE_KEY, JSON.stringify(data));
  } catch {
    return false;
  }
}

export function resetSave(): SaveData {
  platform.removeItem(SAVE_KEY);
  const d = defaultSave();
  writeSave(d);
  return d;
}
