# DEVELOPMENT_BLUEPRINT.md — 2D 魔物獵人無限刷寶原型 (Web Canvas)

> 本文件與程式碼同步（M1～M7 已完成）。數值以 `src/core/player.ts`、`src/core/monster.ts`、`src/data/` 為準，修改時請兩邊一起更新。

## 1. 專案願景與核心循環
打造一款純網頁（Vite + TypeScript + HTML5 Canvas）的 **2D 俯視角魔物獵人動作刷寶遊戲**，16-bit 像素風。
專注於最純粹的 MH 核心循環，並針對「手殘黨」強化容錯率與打擊回饋：

`進入鬥技場討伐 Rank N 魔物` → `結算獲取素材（無死亡懲罰）` → `鍛造台強化/解鎖高階武器` → `數值提升後挑戰 Rank N+1（無限升階）`

### 設計原則
- **零引擎依賴**：原生 TypeScript + HTML5 Canvas 2D，禁止引入 Phaser 等重型引擎；所有美術由程式產生，不使用外部圖檔。
- **手殘黨友善**：超寬容翻滾無敵幀、明確的紅框前搖預警（Telegraph）、強制破綻窗口、血量歸零不掉已獲得素材。
- **極致打擊感**：蓄力大劍手感、Hitstop（頓幀）、Screen Shake（鏡頭震動）、弱點/破綻金色大數字。
- **資料驅動**：所有素材、武器、魔物皆透過 `src/data/` 設定，支援無限升階。

---

## 2. 技術棧與目錄結構
- **環境**：Node.js 18+ + Vite 5 + TypeScript 5（無需後端，存檔使用 `localStorage`，key：`mh2d-web.save.v1`）
- **相依套件**：僅 `@fontsource/fusion-pixel-12px-proportional-tc`（像素字型，SIL OFL 1.1）
- **部署**：GitHub Pages，`.github/workflows/deploy.yml` 於 push 到 `main` 時自動打包部署；`vite.config.ts` 設 `base: './'` 以支援子路徑。
- **目錄結構**：
```text
mh2d-web/
├── index.html                  # Canvas 容器 + HUD/營地/鍛造台/結算/暫停 DOM Overlay（像素風 CSS）
├── sprites.html / arena.html   # 開發用：預覽所有像素素材 / 鬥技場背景（不進正式打包）
├── vite.config.ts              # base: './'
├── package.json
├── DEVELOPMENT_BLUEPRINT.md
├── .github/workflows/deploy.yml
└── src/
    ├── main.ts                 # 主迴圈 (rAF + fixed step 1/120s, dt 上限 0.1s)、遊戲流程、渲染管線
    ├── types.ts                # 共用型別與介面定義
    ├── data/
    │   ├── materials.ts        # 素材定義表
    │   ├── weapons.ts          # 武器類型、升級樹與數值
    │   ├── armor.ts            # 防具（4 套 × 頭/身/腳）、套裝技能、強化費用
    │   └── monsters.ts         # 魔物原型、招式表 (AttackDef)、Rank 指數成長公式、掉落結算
    ├── core/
    │   ├── engine.ts           # Hitstop、ScreenShake、粒子、刀光、衝擊波、火星、浮動傷害字
    │   ├── input.ts            # 鍵盤 + 滑鼠輸入（邏輯座標換算、瞄準模式）
    │   ├── player.ts           # 玩家狀態機、移動、三種武器動作（大劍/雙劍/大錘）、翻滾無敵幀、耐力、藥水
    │   └── monster.ts          # 資料驅動的魔物 AI 狀態機、5 種預警形狀、判定框、暈眩；訓練木樁
    ├── art/
    │   ├── pixel.ts            # 點陣畫布（橢圓/多邊形/線段/自動描邊）、Bayer 抖色、光影色階、雜訊
    │   ├── sprites.ts          # 獵人、武器、木樁、藥水、素材圖示、影子
    │   ├── monsters.ts         # 三隻魔物的像素圖產生器（各 8 種姿態）
    │   ├── arena.ts            # 火山鬥技場背景（地磚、刻紋、岩牆、岩漿調色盤循環、火盆）
    │   └── draw.ts             # 世界座標像素繪製（blit）、抖色圖樣、像素描邊文字
    ├── systems/
    │   ├── crafting.ts         # 素材扣除、裝備鍛造/切換邏輯
    │   ├── armor.ts            # 防具鍛造/強化/裝備、總防禦與套裝技能計算（Loadout）
    │   └── save.ts             # localStorage 讀寫、存檔驗證修復、重置
    └── ui/
        └── hud.ts              # 血條、耐力條、藥水數、營地/鍛造台/結算 Modal 更新、像素圖示
```

---

## 3. 核心資料結構 (`src/types.ts`)

```ts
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
  type: WeaponType;         // 武器類型，決定操作方式
  tier: number;
  baseDamage: number;       // 1 段蓄力基礎傷害
  chargeMultipliers: [number, number, number]; // 大劍/大錘：[1段, 2段, 3段] 蓄力倍率；雙劍：[1, 2, 3] 連段倍率
  swingArcRad: number;      // 揮擊扇形弧度
  swingRange: number;       // 揮擊距離 (px)
  cost: Record<string, number>; // 鍛造所需素材 { materialId: count }
  requires?: string;        // 升級樹：需先擁有的前置武器
  color: string;            // 代表色
}

/** 魔物招式：所有招式都走 TELEGRAPH（填滿進度條）→ ATTACK → RECOVER */
export interface AttackDef {
  id: string;
  name: string;
  shape: 'line' | 'circle' | 'cone' | 'rain'; // 直線 / 圓形 / 扇形 / 多重落點
  anchor: 'self' | 'target';                  // 預警中心：魔物自身 / 鎖定玩家位置
  motion: 'none' | 'dash' | 'leap' | 'projectile';
  minRange: number;  maxRange: number;        // 出招距離條件
  weight: number;                             // 隨機權重
  dmgMul: number;                             // 傷害倍率（乘上 Rank 攻擊力）
  active: number;                             // ATTACK 判定持續秒數
  length?: number; width?: number;            // line
  radius?: number; arc?: number;              // circle / cone / rain 單點半徑
  count?: number; spread?: number;            // rain：落點數量 / 散佈半徑
}

export interface MonsterDef {
  id: string;
  name: string;
  title: string;            // 稱號（營地顯示）
  unlockRank: number;       // 已解鎖 Rank 達到此值才能挑戰
  baseHp: number;
  baseDamage: number;
  radius: number;
  speed: number;
  attacks: AttackDef[];
  drops: {
    materialId: string;
    min: number;
    max: number;
    chance: number;         // 0.0 ~ 1.0
    chancePerRank?: number; // Rank 2+ 每升 1 階額外增加的掉落率
  }[];
}

export type ArmorSlot = 'head' | 'chest' | 'legs';

export interface ArmorDef {
  id: string;
  name: string;
  slot: ArmorSlot;
  setId: string;            // 所屬套裝（iron / lava / thunder / azure）
  defense: number;          // +0 時防禦
  defensePerLevel: number;  // 每強化 1 級增加的防禦
  cost: Record<string, number>;
}

export interface ArmorSetDef {
  id: string;
  name: string;
  skillName: string;
  /** 依穿戴件數（2 / 3）提供的效果；未列出代表無 */
  bonus2?: Partial<SkillEffect>;
  bonus3?: Partial<SkillEffect>;
  upgradeMats: [string, string?, string?]; // 強化用：[常見, 中階, 稀有]
}

export interface SkillEffect {
  maxHp: number;        // 體力上限加值
  iframeBonus: number;  // 翻滾無敵時間加值（秒）
  staminaMul: number;   // 耐力回復倍率
  weakMul: number;      // 破綻倍率（取代 1.35）
}

export interface SaveData {
  unlockedRank: number;
  currentRank: number;
  selectedMonsterId: string; // 營地選擇的討伐對象
  ownedArmor: Record<string, number>;               // 防具 id → 強化等級 (0~5)
  equippedArmor: Record<ArmorSlot, string>;          // 各部位裝備中的防具 id
  equippedWeaponId: string;
  ownedWeaponIds: string[];
  inventory: Record<string, number>;
}

export interface Vec2 { x: number; y: number }

/** 可被大劍砍中的目標（魔物 / 木樁） */
export interface HitTarget {
  pos: Vec2; radius: number; hp: number; maxHp: number;
  isExposed(): boolean;     // 是否處於破綻（弱點命中 1.35x）
  takeHit(dmg: number): void;
  readonly name: string;
}

export interface HuntResult {
  victory: boolean; rank: number; training: boolean;
  drops: Record<string, number>;
  newlyUnlockedRank: number | null;
  timeSec: number;
}
```

---

## 4. 玩法與數值規格

### 4.1 操作配置（`PLAYER_TUNING`；以下攻擊說明為大劍，其他武器見 4.5）
- **移動**：`WASD` 或方向鍵（8 方向正規化移動），速度 `230 px/s`。
- **大劍攻擊**：按住 `滑鼠左鍵` 或 `J` 鍵蓄力，放開揮擊。
  - **1 段（0.0s ~ 0.45s）**：輕斬 ×1.0（白光），Hitstop `40ms`，Shake `4px`。
  - **2 段（0.45s ~ 0.95s）**：強斬 ×1.8（黃光），Hitstop `60ms`，Shake `7px`。
  - **3 段（0.95s 以上）**：真・蓄力斬 ×3.0（紅光脈衝），Hitstop `90ms`，Shake `12px`。
  - 揮擊時間 `0.30 / 0.34 / 0.42s`，判定於揮擊開始後 `0.05s`，揮擊初段有微幅前衝。
  - 傷害有 ±5% 浮動；命中魔物破綻時再 ×1.35。
  - *防手殘緩衝*：蓄力期間允許極慢速微調（`38 px/s`）。以滑鼠蓄力時朝向鎖定滑鼠位置，以 `J` 蓄力時（鍵盤模式）鎖定移動方向。
- **翻滾閃避**：`Space` 鍵。
  - 位移速度提升 2.4 倍，持續 `0.30s`。
  - **無敵幀（i-frame）**：`0.35s`（略大於翻滾視覺時間，大幅提升閃避成功體感）。
  - 翻滾冷卻：`0.25s`；消耗耐力 `20`（上限 100，每秒回復 38）。
  - 可取消 `IDLE / MOVE / CHARGE / HEAL`，以及攻擊判定後的後搖。
  - 翻滾期間可穿過魔物身體；其餘時間玩家會被魔物身體推開。
- **回復藥水**：`Q` 鍵（每場限 5 瓶，立即回復 `50%` 最大生命值，`IDLE / MOVE` 時可用）。
- **受擊**：擊退並獲得 `0.6s` 受擊無敵，中斷蓄力 / 攻擊 / 喝藥。
- **暫停**：`Esc`（視窗失焦時自動暫停）；暫停選單可撤退（無懲罰）。

### 4.2 魔物 AI 狀態機與紅框預警（`MONSTER_TUNING`）
開場 `IDLE 1.2s`，之後所有招式遵守 `CHASE → TELEGRAPH → ATTACK → RECOVER` 循環（招式內容由 `MonsterDef.attacks` 資料驅動，見 4.6）：
1. **CHASE**：依權重預選下一招，朝玩家移動直到距離落在該招 `minRange ~ maxRange`；太近時改選其他符合距離的招式；追擊超過 `2.6s` 直接出招。
2. **TELEGRAPH（前搖預警）**：固定停留 `0.85s ~ 1.1s`，在地面繪製**半透明紅色危險區**，內部有一條由 0% 填滿至 100% 的亮紅進度條，填滿瞬間轉入 `ATTACK`。
   - 5 種預警形狀：**直線**（衝撞 / 火球）、**自身圓形**（震地 / 甩尾）、**目標圓形**（飛撲落點）、**多重落點**（落雷）、**扇形**（吐息 / 掃尾）。
   - 預警方向與目標位置在 TELEGRAPH 開始時鎖定，之後不再追蹤玩家。
   - 所有招式的 ATTACK 判定時間 ≤ `0.28s`，確保「紅條填滿瞬間翻滾」的 0.35s 無敵幀能完整覆蓋。
3. **ATTACK（判定）**：僅在 `ATTACK` 期間開啟 Hurtbox，每招最多命中一次；若玩家不在 `i-frame` 內則扣血並給予擊退。衝撞以本幀掃過的線段判定，避免高速穿隧。
4. **RECOVER（破綻喘氣）**：強制原地發呆 `1.5s`（頭上顯示「破綻！」、剩餘時間條、蒸氣），此期間玩家攻擊視為**弱點命中（1.35x 傷害，金色大字）**。之後短暫 `IDLE 0.25s` 再追擊。
5. **暈眩**：大錘命中會累積暈眩值，達門檻（初始 100，每次暈眩後 ×1.6）時魔物立即進入 `2.5s` 的 RECOVER（顯示「暈眩！」），同樣視為破綻。
- 衝撞速度刻意設快：**在紅條填滿瞬間按翻滾即可完整躲過**（自動化測試 13/13）。

### 4.3 無限升階公式（Rank N, N ≥ 1）
```ts
const monsterHp = Math.round(def.baseHp * Math.pow(1.45, rank - 1));
const monsterDmg = Math.round(def.baseDamage * Math.pow(1.18, rank - 1));
const dropBonusMultiplier = 1 + (rank - 1) * 0.25; // 高階素材掉落量增加
// 掉落率：chance + chancePerRank × (rank - 1)（Rank 2+），上限 100%
// 掉落數量：max(1, round(randInt(min, max) × dropBonusMultiplier))
```
- 擊敗當前最高 Rank 時解鎖下一階；勝負確定當下立即存檔。
- 營地可自由選擇任一已解鎖 Rank。

### 4.4 初始資料表
- **素材 (`materials.ts`)**：每隻魔物 3 種（常見 / 中階 / 稀有）。

  | 魔物 | 常見 | 中階 | 稀有 |
  | --- | --- | --- | --- |
  | 熔岩鬥獸 | `scale` 魔物鱗片 | `claw` 銳利魔爪 | `plate` 逆鱗 |
  | 迅雷牙獸 | `fur` 雷狼毛 | `shell` 蓄電殼 | `jewel` 雷光玉 |
  | 蒼火龍 | `wscale` 火龍鱗 | `sac` 火炎袋 | `ruby` 火龍紅玉 |

- **武器 (`weapons.ts`)**：三種類型各有一把初始武器（`iron_*`），其餘須依升級樹鍛造。

  | id | 類型 | 名稱 | 基礎傷害 | 射程 | 鍛造素材 | 前置 |
  | --- | --- | --- | --- | --- | --- | --- |
  | `iron_gs` | 大劍 | 鐵製大劍 | 40 | 120px | 初始擁有 | — |
  | `bone_gs` | 大劍 | 龍骨大劍 | 75 | 125px | 鱗片×3、魔爪×1 | `iron_gs` |
  | `rath_gs` | 大劍 | 蒼火龍大劍 | 140 | 130px | 火龍鱗×4、火炎袋×2、逆鱗×1 | `bone_gs` |
  | `elder_gs` | 大劍 | 滅盡大劍 | 260 | 138px | 鱗片×10、逆鱗×3、雷光玉×2、火龍紅玉×2 | `rath_gs` |
  | `iron_db` | 雙劍 | 鐵製雙劍 | 14 | 95px | 初始擁有 | — |
  | `thunder_db` | 雙劍 | 迅雷雙刃 | 30 | 100px | 雷狼毛×4、蓄電殼×2 | `iron_db` |
  | `blaze_db` | 雙劍 | 蒼焰雙牙 | 56 | 105px | 火龍鱗×4、火炎袋×2、雷光玉×1 | `thunder_db` |
  | `iron_hm` | 大錘 | 鐵製大錘 | 45 | 105px | 初始擁有 | — |
  | `magma_hm` | 大錘 | 熔岩碎錘 | 88 | 110px | 鱗片×4、魔爪×2、逆鱗×1 | `iron_hm` |
  | `thunder_hm` | 大錘 | 雷鳴巨錘 | 160 | 115px | 雷狼毛×5、蓄電殼×3、雷光玉×2 | `magma_hm` |

- **魔物 (`monsters.ts`)**：見 4.6。
- **玩家**：體力 100、耐力 100、藥水 5。

### 4.5 武器類型
| 類型 | 操作 | 特色 |
| --- | --- | --- |
| **大劍** | 按住蓄力（移動極慢）、放開揮擊；1/2/3 段 ×1.0 / 1.8 / 3.0 | 單發最高、需抓破綻蓄滿；頓幀 40/60/90ms |
| **雙劍** | 點擊或按住連擊：第 1、2 段 100° 快斬（各 0.2s）、第 3 段 360° 迴旋（0.32s）；倍率 ×1.0 / 1.0 / 1.6 | 出手最快、可邊攻擊邊移動（50% 速度）；頓幀短（25ms） |
| **大錘** | 按住蓄力時可用 70% 速度移動；1 段上撈、2 段下砸、3 段**範圍重擊**（前方半徑 110px 圓形）；倍率 ×1.0 / 1.6 / 2.6 | 每擊累積暈眩值（15 / 25 / 50），可讓魔物暈眩；3 段頓幀 100ms、震動 14px |

- 翻滾、藥水、耐力、受擊規則三種武器共用；攻擊判定後的後搖皆可用翻滾取消。
- HUD 底部操作提示依裝備的武器類型切換。

### 4.6 魔物圖鑑（Rank 公式同 4.3）
| 魔物 | 解鎖 | 體力 / 攻擊 | 半徑 / 速度 | 招式 |
| --- | --- | --- | --- | --- |
| **熔岩鬥獸** `wyvern_alpha` | Rank 1 | 450 / 20 | 46 / 120 | 直線衝撞（長 420、0.25s）、自身震地（半徑 165） |
| **迅雷牙獸** `thunder_wolf` | Rank 3 | 380 / 16 | 38 / 190 | 飛撲（距離 140～380、鎖定玩家位置、半徑 85 落點）、落雷（任意距離、5 個半徑 55 落點，其中 1 個在玩家腳下）、掃尾（近身、220° 扇形、半徑 150） |
| **蒼火龍** `azure_rath` | Rank 5 | 520 / 22 | 50 / 110 | 火球（直線長 620、寬 44，0.28s 飛完）、火焰吐息（70° 扇形、半徑 320、0.28s）、低空衝撞（長 420）、甩尾（自身半徑 130） |

- 掉落：常見素材 2～4（100%）；中階 1～2（55～60%，每階 +10%）；稀有 1（8～15%，每階 +20～30%）。實際數值見 `monsters.ts`。
- 營地可在已解鎖的魔物之間選擇討伐對象；擊敗任一魔物的當前最高 Rank 都會解鎖下一階。

### 4.7 防具與套裝技能（M7）
- **部位**：頭、身、腳 3 格；3 隻魔物各一套，另有初始鐵甲（開局擁有並裝備），共 12 件。
- **減傷公式**：`實際傷害 = max(1, round(魔物傷害 × 100 ÷ (100 + 總防禦)))`。防禦越高越耐打，但永遠不會完全免傷。
- **強化**：每件可強化 +1～+5；防禦 = 基礎 + 每級加值 × 等級。等級 L → L+1 的費用：該套常見素材 `2 + 2L`、中階素材 `1 + L`，L ≥ 3 時再加稀有素材 ×1（鐵甲只需魔物鱗片 `2 + 2L`）。

| 套裝 | 來源 | 頭 / 身 / 腳 | 防禦（+0 → +5）| 鍛造素材（頭 / 身 / 腳）|
| --- | --- | --- | --- | --- |
| 鐵甲 `iron` | 初始 | 鐵製頭盔 / 鐵製鎧甲 / 鐵製護腿 | 每件 5 → 15 | 初始擁有 |
| 岩甲 `lava` | 熔岩鬥獸 | 岩甲頭盔 / 岩甲胸甲 / 岩甲護腿 | 每件 12 → 27 | 鱗片3魔爪1 / 鱗片4魔爪2逆鱗1 / 鱗片3魔爪2 |
| 雷狼 `thunder` | 迅雷牙獸 | 雷狼頭盔 / 雷狼胸甲 / 雷狼護腿 | 每件 16 → 36 | 雷狼毛3蓄電殼1 / 雷狼毛4蓄電殼2雷光玉1 / 雷狼毛3蓄電殼2 |
| 蒼火 `azure` | 蒼火龍 | 蒼火頭盔 / 蒼火胸甲 / 蒼火護腿 | 每件 20 → 45 | 火龍鱗3火炎袋1 / 火龍鱗4火炎袋2火龍紅玉1 / 火龍鱗3火炎袋2 |

| 套裝技能 | 2 件 | 3 件 |
| --- | --- | --- |
| 岩甲「鬥獸之軀」 | 體力上限 +15 | 體力上限 +30 |
| 雷狼「雷狼迅捷」 | 翻滾無敵 +0.05s、耐力回復 ×1.25 | 翻滾無敵 +0.10s、耐力回復 ×1.5 |
| 蒼火「火龍之怒」 | 破綻倍率 1.35 → 1.45 | 破綻倍率 1.35 → 1.6 |

- 可混搭不同套裝（例如 2 件雷狼 + 1 件蒼火只觸發雷狼 2 件效果）。
- 獵人外觀依頭 / 身 / 腳的套裝換色。

---

## 5. 視覺與回饋規格（M5 像素美術）
- **渲染管線**：世界畫在 `640×360` 像素緩衝（1 像素 = 2 世界單位），最近鄰放大到 `1280×720`；浮動傷害字與魔物頭頂文字在全解析度層以像素字型繪製。整個畫面再以 CSS 等比縮放並 `image-rendering: pixelated`。
- **素材產生**：全部在載入時以程式產生（`src/art/`），色階之間只在交界處做 4×4 Bayer 抖色，形狀自動加深色描邊。
- **鬥技場**：火山玄武岩地磚（錯縫）、刻在地上的同心圓參考線（半徑 80 / 160 / 240px）與十字線、中央熔岩紋章、外圈岩牆（受岩漿照亮的暖色邊光）、四座火盆動畫；場外為 8 格調色盤循環的流動岩漿與飄起的火星。
- **獵人**：上下左右 4 向 × 3 格走路；蓄力時舉劍過肩、揮擊時劍掃過整個弧；翻滾時整體旋轉；i-frame 期間留下青色殘影；受擊閃白。
- **大劍**：4 種配色（鐵灰 / 骨白 / 藍火 / 紫黑）。
- **魔物姿態**：站立、走路 ×2、預警（壓低、張嘴、紅眼、抖動）、衝撞、震地、破綻（低頭閉眼、蒸氣、金色虛線圈）、倒地（灰化）。
- **受擊閃白**：魔物 / 木樁命中時以純白剪影顯示 `80ms`。
- **紅框預警**：抖色紅色區域 + 外框 + 填滿進度條（衝撞含箭頭），只畫在鬥技場範圍內。
- **粒子刀光**：揮擊時繪製像素弧形刀光（白 / 黃 / 紅依段數，含白芯與殘影），命中時爆出 8～14 個橘紅色火花粒子。
- **浮動傷害字**：向上飄移並淡出，普通為白色 `24px`，破綻 / 3 段蓄力為金色 `36px`（出現瞬間放大）。像素字型需整數倍尺寸，故由原規格 18 / 28px 調整。
- **UI**：Fusion Pixel 12px 繁中字型（24 / 36 / 48 / 72px）、像素外框與切角、立體按鈕、分段血條、素材 / 武器 / 魔物圖示與遊戲內圖相同。
- **無縫循環**：每場討伐結束先慢動作 + 橫幅，再彈出結算面板（顯示獲得素材），提供「返回鍛造台」「再戰本階」「挑戰下一階」按鈕。
- **除錯**：瀏覽器主控台可用 `__mh` 取得遊戲物件（例如 `__mh.hunt.monster.hp = 1`）。

---

## 6. 分階段實作里程碑與驗收標準 (Acceptance Criteria)

> **開發規範**：請嚴格按照 Milestone 依序實作，每完成一階段確認驗收標準通過後再進入下一階段。

### Milestone 1：白盒鬥技場與大劍手感 ✅
- **任務**：建置 Vite + TS 專案、Canvas 主迴圈、玩家移動、大劍 1/2/3 段蓄力斬、寬容翻滾無敵幀、Hitstop 與 ScreenShake，並放置一個不會動的木樁供測試。
- **驗收標準**：
  - [x] `WASD` 移動與 `Space` 翻滾流暢無卡頓，翻滾期間角色有半透明殘影表示無敵。
  - [x] 按住滑鼠左鍵蓄力可見白 → 黃 → 紅 3 段光圈變化。
  - [x] 3 段蓄力命中木樁時，畫面明顯頓幀（約 90ms）、鏡頭震動、並跳出金色傷害字。

### Milestone 2：第一隻魔物與戰鬥勝負 ✅
- **任務**：實作 `monster.ts` 狀態機、直線衝撞/圓形震地紅框預警、破綻喘氣窗口、玩家血條與 `Q` 鍵喝藥水、勝負結算畫面。
- **驗收標準**：
  - [x] 魔物出招前必定顯示填滿進度條的紅框，在填滿前不造成傷害。
  - [x] 翻滾無敵幀內穿過紅框攻擊不會扣血。
  - [x] 魔物攻擊後有明顯 `1.5s` 發呆窗口，此時砍中跳出金色弱點傷害字。
  - [x] 玩家血量歸零顯示「撤退」畫面且不當機；魔物血量歸零顯示「討伐成功」。

### Milestone 3：素材掉落、鍛造台與存檔 ✅
- **任務**：實作 `materials.ts`、`weapons.ts`、`crafting.ts`、`save.ts` 與營地鍛造台 Modal UI。
- **驗收標準**：
  - [x] 討伐成功後依機率結算掉落素材並存入 `localStorage`。
  - [x] 重新整理瀏覽器後，背包素材與已鍛造武器皆保留不遺失。
  - [x] 在鍛造台消耗素材後能成功解鎖並裝備新武器，進場後實際傷害明顯提升。

### Milestone 4：無限升階循環與打磨 ✅
- **任務**：接上 `unlockedRank` / `currentRank` 選擇器、套用指數成長公式、加入受擊閃白與火花粒子特效。
- **驗收標準**：
  - [x] 擊敗 Rank 1 後自動解鎖 Rank 2，可自由選擇已解鎖的任意 Rank 挑戰。
  - [x] Rank 越高，魔物血量/攻擊與結算素材量皆依公式正確提升。
  - [x] 整個循環（進場 → 砍王 → 拿素材 → 做裝 → 挑更高 Rank）可無錯誤重複執行。

### Milestone 5：像素美術全面翻新 ✅
- **任務**：保持零引擎依賴，以程式產生所有像素素材（無外部圖檔），並建立第 5 節的渲染管線。
  - `src/art/pixel.ts`：點陣畫布（橢圓 / 多邊形 / 線段 / 自動描邊）、4×4 Bayer 有序抖色、光影色階。
  - `src/art/sprites.ts`：獵人 4 向 × 3 格走路、4 把大劍配色、熔岩鬥獸 8 種姿態、木樁、素材與藥水圖示、受擊白色剪影與無敵青色殘影。
  - `src/art/arena.ts`：玄武岩錯縫地磚、刻紋同心圓、岩牆、調色盤循環流動岩漿（8 格）、四座火盆動畫。
  - 特效：抖色紅框預警、像素刀光弧、衝擊波、岩漿火星。
  - UI：像素外框、立體按鈕、分段血條、Fusion Pixel 繁中像素字型（OFL）。
- **驗收標準**：
  - [x] 所有角色、魔物、場景、特效、UI 統一為像素風，沒有平滑漸層或向量圓形本體。
  - [x] 魔物每個 AI 狀態都有可辨識的姿態（預警張嘴紅眼、破綻低頭閉眼冒蒸氣、倒地灰化）。
  - [x] 紅框預警、蓄力光圈、弱點金字在新美術下仍一眼可辨。
  - [x] M1～M4 自動化驗收全部重新通過；單幀繪製 < 2ms。

### Milestone 6：魔物與武器多樣性 ✅
- **任務**：
  - 魔物 AI 改為資料驅動（`AttackDef`），支援 5 種預警形狀與 4 種動作（不動 / 衝刺 / 跳躍 / 飛行彈）。
  - 新增魔物「迅雷牙獸」「蒼火龍」與其 6 種專屬素材；三隻魔物各有獨立像素外觀與 8 種姿態，以及專屬特效（落雷、火球、火焰）。
  - 新增武器類型「雙劍」「大錘」（各 3 把）與暈眩系統；大劍新增依賴新素材的升級路線。
  - 營地新增討伐對象選擇；鍛造台依武器類型分頁；HUD 操作提示依武器切換。
  - 存檔新增 `selectedMonsterId`，舊存檔自動補上新的初始武器與預設魔物。
- **驗收標準**：
  - [x] 三隻魔物外觀與招式明顯不同，所有招式都先顯示填滿進度條的紅框，填滿前不造成傷害。
  - [x] 每一種新招式在紅條填滿瞬間翻滾皆可迴避（自動化測試）。
  - [x] 已解鎖 Rank 3 / 5 時可在營地選擇迅雷牙獸 / 蒼火龍，各自掉落專屬素材。
  - [x] 三種武器手感明顯不同：大劍蓄力、雙劍按住自動連段且第 3 段迴旋、大錘可邊移動邊蓄力且 3 段為範圍重擊。
  - [x] 大錘累積暈眩值後魔物進入 2.5s 暈眩，此時命中為金色弱點傷害。
  - [x] 鍛造台 10 把武器皆可依升級樹鍛造與裝備；舊存檔載入不壞且自動擁有三把初始武器。
  - [x] M1～M5 自動化驗收全部重新通過。
- **驗收結果**（`tests` 自動化）：三隻魔物各 50 秒、共 48 招，玩家受傷 0 次、0 次在 ATTACK 外造成傷害；雙劍按住 1.6s 自動打出 1→2→3 段、攻擊中可移動；大錘蓄力中移動 160px、3 段範圍重擊頓幀 100ms、第 2 次重擊打出暈眩；10 把武器全部鍛造成功並於重新整理後保留；舊存檔自動補上 3 把初始武器。

### Milestone 7：防具系統 ✅
- **任務**：
  - 新增 `ArmorDef` / `ArmorSetDef`、12 件防具資料與 3 種套裝技能。
  - 玩家受傷套用減傷公式；體力上限、翻滾無敵時間、耐力回復、破綻倍率改由裝備計算（Loadout）。
  - 防具鍛造、裝備、強化 +1～+5；存檔新增 `ownedArmor` / `equippedArmor`，舊存檔自動補上並裝備鐵甲。
  - 鍛造台新增「防具」分頁（依套裝切換，顯示套裝技能與強化費用）；營地顯示目前防具、總防禦與啟動中的技能。
  - 防具像素圖示；獵人依頭 / 身 / 腳套裝換色。
- **驗收標準**：
  - [x] 12 件防具都能鍛造、裝備、強化到 +5，重新整理後保留；舊存檔載入不壞且自動穿上鐵甲。
  - [x] 實際受到的傷害符合減傷公式，與營地顯示的總防禦一致。
  - [x] 三種套裝技能的 2 件 / 3 件效果都能量測到（體力上限、無敵時間 / 耐力回復、破綻倍率）。
  - [x] 穿 +5 蒼火套裝時，Rank 10 任何魔物的任何一招都不超過體力的 50%。
  - [x] 獵人外觀隨防具套裝改變。
  - [x] M1～M6 自動化驗收全部重新通過。
- **驗收結果**（自動化）：12 件全部經由鍛造台鍛造並強化到 +5、重新整理後保留；+5 蒼火套裝防禦 135，熔岩鬥獸衝撞原傷害 20 → 實際 9（= 20×100÷235）；岩甲 2/3 件體力上限 115 / 130；雷狼 2/3 件無敵 0.40 / 0.45s、耐力回復 48 / 57（基準 0.35s、38）；蒼火 2/3 件破綻 1 段斬 58 / 64（基準 54）；Rank 10 三隻魔物 9 種招式最重一擊為體力的 50%（蒼火龍火焰吐息 118 → 50）。
- **注意**：初始鐵甲總防禦 15，Rank 1 熔岩鬥獸一招由 20 變為 17。

---

## 7. 已知待調整
- ~~**後期防禦跟不上**~~：已由 M7 防具系統處理（+5 蒼火套裝在 Rank 10 最重一擊為體力 50%）。Rank 12 以上防禦仍會再度不足（例如 Rank 12 火焰吐息約 69% 體力），可考慮防具強化上限隨 Rank 開放。
- **後期攻擊跟不上**：Rank 12 熔岩鬥獸體力約 2.6 萬，最強的滅盡大劍 3 段弱點斬約 1,050，需要 25 次以上；之後可考慮武器強化。
- **音效**：目前完全沒有聲音；可用 Web Audio 即時合成，維持零外部檔案。
- **手機**：目前只支援鍵盤滑鼠，沒有觸控操作。
