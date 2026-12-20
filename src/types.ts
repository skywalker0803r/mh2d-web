// 共用型別與介面定義
export type GamePhase = 'CAMP' | 'HUNT' | 'RESULT';

export type PlayerState = 'IDLE' | 'MOVE' | 'CHARGE' | 'ATTACK' | 'DODGE' | 'HEAL';

export type MonsterState = 'IDLE' | 'CHASE' | 'TELEGRAPH' | 'ATTACK' | 'RECOVER';

export interface MaterialDef {
  id: string;
  name: string;
  rarity: 1 | 2 | 3 | 4;
  color: string;
}

export interface WeaponDef {
  id: string;
  name: string;
  tier: number;
  baseDamage: number; // 1 段蓄力基礎傷害
  chargeMultipliers: [number, number, number]; // [1段, 2段, 3段] 倍率
  swingArcRad: number; // 揮擊扇形弧度
  swingRange: number; // 揮擊距離 (px)
  cost: Record<string, number>; // 鍛造所需素材 { materialId: count }
  requires?: string; // 升級樹：需先擁有的前置武器
  color: string; // 劍身顏色
}

export interface MonsterDef {
  id: string;
  name: string;
  baseHp: number;
  baseDamage: number;
  radius: number;
  speed: number;
  drops: {
    materialId: string;
    min: number;
    max: number;
    chance: number; // 0.0 ~ 1.0
    chancePerRank?: number; // 每升 1 階額外增加的掉落率（Rank 2+）
  }[];
}

export interface SaveData {
  unlockedRank: number;
  currentRank: number;
  equippedWeaponId: string;
  ownedWeaponIds: string[];
  inventory: Record<string, number>;
}

export interface Vec2 {
  x: number;
  y: number;
}

/** 可被大劍砍中的目標（魔物 / 木樁） */
export interface HitTarget {
  pos: Vec2;
  radius: number;
  hp: number;
  maxHp: number;
  /** 是否處於破綻（弱點命中 1.35x） */
  isExposed(): boolean;
  takeHit(dmg: number): void;
  readonly name: string;
}

export interface HuntResult {
  victory: boolean;
  rank: number;
  training: boolean;
  drops: Record<string, number>;
  newlyUnlockedRank: number | null;
  timeSec: number;
}
