// localStorage 讀寫與重置
import type { SaveData } from '../types';
import { STARTER_WEAPON_ID, STARTER_WEAPON_IDS, WEAPONS } from '../data/weapons';
import { MONSTERS, DEFAULT_MONSTER_ID } from '../data/monsters';
import { MATERIALS } from '../data/materials';

export const SAVE_KEY = 'mh2d-web.save.v1';

export function defaultSave(): SaveData {
  return {
    unlockedRank: 1,
    currentRank: 1,
    selectedMonsterId: DEFAULT_MONSTER_ID,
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
  return { unlockedRank, currentRank, selectedMonsterId, equippedWeaponId: equipped, ownedWeaponIds: ownedUnique, inventory };
}

export function loadSave(): SaveData {
  try {
    const txt = localStorage.getItem(SAVE_KEY);
    if (!txt) return defaultSave();
    return sanitize(JSON.parse(txt));
  } catch {
    return defaultSave();
  }
}

export function writeSave(data: SaveData): boolean {
  try {
    localStorage.setItem(SAVE_KEY, JSON.stringify(data));
    return true;
  } catch {
    return false;
  }
}

export function resetSave(): SaveData {
  try {
    localStorage.removeItem(SAVE_KEY);
  } catch {
    /* ignore */
  }
  const d = defaultSave();
  writeSave(d);
  return d;
}
