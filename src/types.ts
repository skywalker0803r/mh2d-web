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

export type WeaponType = 'greatsword' | 'dual' | 'hammer';

export interface WeaponDef {
  id: string;
  name: string;
  type: WeaponType; // 武器類型，決定操作方式
  tier: number;
  baseDamage: number; // 1 段蓄力基礎傷害
  chargeMultipliers: [number, number, number]; // 大劍/大錘：蓄力 1/2/3 段倍率；雙劍：連段 1/2/3 倍率
  swingArcRad: number; // 揮擊扇形弧度
  swingRange: number; // 揮擊距離 (px)
  cost: Record<string, number>; // 鍛造所需素材 { materialId: count }
  requires?: string; // 升級樹：需先擁有的前置武器
  color: string; // 劍身顏色
}

/** 魔物招式：所有招式都走 TELEGRAPH（填滿進度條）→ ATTACK → RECOVER */
export interface AttackDef {
  id: string;
  name: string;
  shape: 'line' | 'circle' | 'cone' | 'rain'; // 直線 / 圓形 / 扇形 / 多重落點
  anchor: 'self' | 'target'; // 預警中心：魔物自身 / 鎖定玩家位置
  motion: 'none' | 'dash' | 'leap' | 'projectile';
  minRange: number;
  maxRange: number;
  weight: number;
  dmgMul: number;
  active: number; // ATTACK 判定持續秒數
  length?: number;
  width?: number;
  radius?: number;
  arc?: number;
  count?: number;
  spread?: number;
}

export interface MonsterDef {
  id: string;
  name: string;
  title: string;
  unlockRank: number;
  baseHp: number;
  baseDamage: number;
  radius: number;
  speed: number;
  attacks: AttackDef[];
  drops: {
    materialId: string;
    min: number;
    max: number;
    chance: number; // 0.0 ~ 1.0
    chancePerRank?: number; // 每升 1 階額外增加的掉落率（Rank 2+）
  }[];
}

export type ArmorSlot = 'head' | 'chest' | 'legs';

export interface ArmorDef {
  id: string;
  name: string;
  slot: ArmorSlot;
  setId: string;
  defense: number; // +0 時防禦
  defensePerLevel: number; // 每強化 1 級增加的防禦
  cost: Record<string, number>;
}

export interface SkillEffect {
  maxHp: number; // 體力上限加值
  iframeBonus: number; // 翻滾無敵時間加值（秒）
  staminaMul: number; // 耐力回復倍率
  weakMul: number; // 破綻倍率（取代 1.35）
}

export interface ArmorSetDef {
  id: string;
  name: string;
  skillName: string;
  bonus2?: Partial<SkillEffect>;
  bonus3?: Partial<SkillEffect>;
  upgradeMats: [string, string?, string?]; // 強化用：[常見, 中階, 稀有]
  /** 獵人換色用的色票 */
  palette: { helm: [string, string, string]; body: [string, string, string]; legs: [string, string]; boots: [string, string]; scarf: [string, string] };
}

/** 依裝備計算出的玩家數值 */
export interface Loadout extends SkillEffect {
  defense: number;
  skills: string[]; // 啟動中的技能說明
  sets: Record<ArmorSlot, string>; // 各部位的套裝 id（換色用）
}

export interface SaveData {
  unlockedRank: number;
  currentRank: number;
  selectedMonsterId: string;
  ownedArmor: Record<string, number>; // 防具 id → 強化等級 0~5
  equippedArmor: Record<ArmorSlot, string>;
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
  /** 大錘暈眩值（木樁可忽略） */
  addStun?(v: number): boolean;
}

export interface HuntResult {
  /** 討伐成功；開放世界中代表「平安回到營地」 */
  victory: boolean;
  /** 出發的 Rank（決鬥模式為魔物 Rank） */
  rank: number;
  monsterId: string;
  training: boolean;
  drops: Record<string, number>;
  newlyUnlockedRank: number | null;
  timeSec: number;
  /** 開放世界遠征的摘要（決鬥測試模式為 undefined） */
  expedition?: {
    /** return：走進帳篷返回；retreat：暫停選單返回；faint：力盡被送回 */
    end: 'return' | 'retreat' | 'faint';
    deepestRank: number;
    bigKills: string[];
    mobKills: number;
    gathered: number;
  };
}
