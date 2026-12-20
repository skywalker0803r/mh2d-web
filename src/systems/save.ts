// localStorage 讀寫與重置
import type { SaveData } from '../types';
import { STARTER_WEAPON_ID, WEAPONS } from '../data/weapons';
import { MATERIALS } from '../data/materials';

export const SAVE_KEY = 'mh2d-web.save.v1';

export function defaultSave(): SaveData {
  return {
    unlockedRank: 1,
    currentRank: 1,
    equippedWeaponId: STARTER_WEAPON_ID,
    ownedWeaponIds: [STARTER_WEAPON_ID],
    inventory: { scale: 0, claw: 0, plate: 0 },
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
  if (!owned.includes(STARTER_WEAPON_ID)) owned.unshift(STARTER_WEAPON_ID);
  const ownedUnique = [...new Set(owned)];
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
  return { unlockedRank, currentRank, equippedWeaponId: equipped, ownedWeaponIds: ownedUnique, inventory };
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
