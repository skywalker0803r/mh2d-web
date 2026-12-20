# DEVELOPMENT_BLUEPRINT.md — 2D 魔物獵人無限刷寶原型 (Web Canvas)

## 1. 專案願景與核心循環
打造一款純網頁（Vite + TypeScript + HTML5 Canvas）的 **2D 俯視角魔物獵人動作刷寶遊戲**。
專注於最純粹的 MH 核心循環，並針對「手殘黨」強化容錯率與打擊回饋：

`進入鬥技場討伐 Rank N 魔物` → `結算獲取素材（無死亡懲罰）` → `鍛造台強化/解鎖高階武器` → `數值提升後挑戰 Rank N+1（無限升階）`

### 設計原則
- **零引擎依賴**：原生 TypeScript + HTML5 Canvas 2D，禁止引入 Phaser 等重型引擎。
- **手殘黨友善**：超寬容翻滾無敵幀、明確的紅框前搖預警（Telegraph）、強制破綻窗口、血量歸零不掉已獲得素材。
- **極致打擊感**：蓄力大劍手感、Hitstop（頓幀）、Screen Shake（鏡頭震動）、弱點/破綻金色大數字。
- **資料驅動**：所有素材、武器、魔物皆透過 `src/data/` 設定，支援無限升階。

---

## 2. 技術棧與目錄結構
- **環境**：Node.js + Vite + TypeScript（無需後端，存檔使用 `localStorage`）
- **目錄結構**：
```text
mh2d-web/
├── index.html                  # Canvas 容器 + HUD/鍛造台/結算 DOM Overlay
├── package.json
├── DEVELOPMENT_BLUEPRINT.md
└── src/
    ├── main.ts                 # 主迴圈 (requestAnimationFrame + fixed/clamped dt)
    ├── types.ts                # 共用型別與介面定義
    ├── data/
    │   ├── materials.ts        # 素材定義表
    │   ├── weapons.ts          # 武器升級樹與數值
    │   └── monsters.ts         # 魔物原型與 Rank 指數成長公式
    ├── core/
    │   ├── engine.ts           # Hitstop、ScreenShake、粒子效果、浮動傷害字
    │   ├── player.ts           # 玩家狀態機、移動、蓄力大劍、翻滾無敵幀
    │   └── monster.ts          # 魔物 AI 狀態機、紅框預警、判定框
    ├── systems/
    │   ├── crafting.ts         # 素材扣除、裝備鍛造/切換邏輯
    │   └── save.ts             # localStorage 讀寫與重置
    └── ui/
        └── hud.ts              # 血條、耐力條、藥水數、鍛造台 Modal 更新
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

export interface WeaponDef {
  id: string;
  name: string;
  tier: number;
  baseDamage: number;       // 1 段蓄力基礎傷害
  chargeMultipliers: [number, number, number]; // [1段, 2段, 3段] 倍率
  swingArcRad: number;      // 揮擊扇形弧度
  swingRange: number;       // 揮擊距離 (px)
  cost: Record<string, number>; // 鍛造所需素材 { materialId: count }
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
    chance: number;         // 0.0 ~ 1.0
  }[];
}

export interface SaveData {
  unlockedRank: number;
  currentRank: number;
  equippedWeaponId: string;
  ownedWeaponIds: string[];
  inventory: Record<string, number>;
}
```

---

## 4. 玩法與數值規格

### 4.1 操作配置
- **移動**：`WASD` 或方向鍵（8 方向正規化移動）。
- **大劍攻擊**：按住 `滑鼠左鍵` 或 `J` 鍵蓄力，放開揮擊。
  - **1 段（0.0s ~ 0.45s）**：輕斬（白光），Hitstop `40ms`，Shake `4px`。
  - **2 段（0.45s ~ 0.95s）**：強斬（黃光），Hitstop `60ms`，Shake `7px`。
  - **3 段（0.95s 以上）**：真・蓄力斬（紅光脈衝），Hitstop `90ms`，Shake `12px`。
  - *防手殘緩衝*：蓄力期間允許極慢速微調方向，朝向自動鎖定滑鼠位置（鍵盤模式則鎖定移動方向）。
- **翻滾閃避**：`Space` 鍵。
  - 位移速度提升 2.4 倍，持續 `0.30s`。
  - **無敵幀（i-frame）**：`0.35s`（略大於翻滾視覺時間，大幅提升閃避成功體感）。
  - 翻滾冷卻：`0.25s`，可隨時取消 `IDLE / MOVE / CHARGE / RECOVER` 後搖。
- **回復藥水**：`Q` 鍵（每場限 5 瓶，立即回復 `50%` 最大生命值）。

### 4.2 魔物 AI 狀態機與紅框預警
所有招式必須遵守 `CHASE → TELEGRAPH → ATTACK → RECOVER` 循環：
1. **CHASE**：朝玩家移動至攻擊觸發距離。
2. **TELEGRAPH（前搖預警）**：固定停留 `0.85s ~ 1.1s`，在地面繪製**半透明紅色危險區（矩形衝撞或圓形重砸）**，內部有一條由 0% 填滿至 100% 的亮紅進度條，填滿瞬間轉入 `ATTACK`。
3. **ATTACK（判定）**：僅在 `ATTACK` 期間開啟 Hurtbox，若玩家不在 `i-frame` 內則扣血並給予短暫擊退。
4. **RECOVER（破綻喘氣）**：強制原地發呆 `1.5s`（頭上顯示呼吸/疲憊標記），此期間玩家攻擊視為**弱點命中（1.35x 傷害，金色大字）**。

### 4.3 無限升階公式（Rank N, N ≥ 1）
```ts
const monsterHp = Math.round(def.baseHp * Math.pow(1.45, rank - 1));
const monsterDmg = Math.round(def.baseDamage * Math.pow(1.18, rank - 1));
const dropBonusMultiplier = 1 + (rank - 1) * 0.25; // 高階素材掉落量增加
```

### 4.4 初始資料表（MVP 最低內容）
- **素材 (`materials.ts`)**：
  1. `scale` — 魔物鱗片（白，常見）
  2. `claw` — 銳利魔爪（綠，中階）
  3. `plate` — 逆鱗（金，稀有，Rank 2+ 掉落率提升）
- **武器 (`weapons.ts`)**：
  1. `iron_gs` — 鐵製大劍（初始擁有，`baseDamage: 40`）
  2. `bone_gs` — 龍骨大劍（`baseDamage: 75`，需 鱗片×3、魔爪×1）
  3. `rath_gs` — 蒼火龍大劍（`baseDamage: 140`，需 鱗片×5、魔爪×3、逆鱗×1）
  4. `elder_gs` — 滅盡大劍（`baseDamage: 260`，需 鱗片×10、魔爪×6、逆鱗×3）
- **魔物 (`monsters.ts`)**：
  1. `wyvern_alpha` — 熔岩鬥獸（`baseHp: 450`, `baseDamage: 20`，招式 A：直線紅框衝撞；招式 B：自身周圍圓形震地）。

---

## 5. 視覺與回饋規格 (`src/core/engine.ts`)
- **鬥技場**：深石板色背景 (`#1e222a`) + 淡色同心圓/網格參考線，方便玩家判斷距離與翻滾長度。
- **受擊閃白**：魔物命中時，本體閃爍純白 `80ms`。
- **粒子刀光**：揮擊時繪製漸層弧形斬擊殘影，命中時爆出 8~14 個橘紅色火花粒子。
- **浮動傷害字**：向上飄移並淡出，普通為白色 (`18px`)，破綻/3段蓄力為金色粗體 (`28px`)。
- **無縫循環**：每場討伐結束彈出結算面板（顯示獲得素材），提供「返回鍛造台」與「直接挑戰下一階 / 再戰本階」按鈕。

---

## 6. 分階段實作里程碑與驗收標準 (Acceptance Criteria)

> **開發規範**：請嚴格按照 Milestone 1 → 4 依序實作，每完成一階段確認驗收標準通過後再進入下一階段。

### Milestone 1：白盒鬥技場與大劍手感
- **任務**：建置 Vite + TS 專案、Canvas 主迴圈、玩家移動、大劍 1/2/3 段蓄力斬、寬容翻滾無敵幀、Hitstop 與 ScreenShake，並放置一個不會動的木樁供測試。
- **驗收標準**：
  - [ ] `WASD` 移動與 `Space` 翻滾流暢無卡頓，翻滾期間角色有半透明殘影表示無敵。
  - [ ] 按住滑鼠左鍵蓄力可見白 → 黃 → 紅 3 段光圈變化。
  - [ ] 3 段蓄力命中木樁時，畫面明顯頓幀（約 90ms）、鏡頭震動、並跳出金色傷害字。

### Milestone 2：第一隻魔物與戰鬥勝負
- **任務**：實作 `monster.ts` 狀態機、直線衝撞/圓形震地紅框預警、破綻喘氣窗口、玩家血條與 `Q` 鍵喝藥水、勝負結算畫面。
- **驗收標準**：
  - [ ] 魔物出招前必定顯示填滿進度條的紅框，在填滿前不造成傷害。
  - [ ] 翻滾無敵幀內穿過紅框攻擊不會扣血。
  - [ ] 魔物攻擊後有明顯 `1.5s` 發呆窗口，此時砍中跳出金色弱點傷害字。
  - [ ] 玩家血量歸零顯示「撤退」畫面且不當機；魔物血量歸零顯示「討伐成功」。

### Milestone 3：素材掉落、鍛造台與存檔
- **任務**：實作 `materials.ts`、`weapons.ts`、`crafting.ts`、`save.ts` 與營地鍛造台 Modal UI。
- **驗收標準**：
  - [ ] 討伐成功後依機率結算掉落素材並存入 `localStorage`。
  - [ ] 重新整理瀏覽器後，背包素材與已鍛造武器皆保留不遺失。
  - [ ] 在鍛造台消耗素材後能成功解鎖並裝備新武器，進場後實際傷害明顯提升。

### Milestone 4：無限升階循環與打磨
- **任務**：接上 `unlockedRank` / `currentRank` 選擇器、套用指數成長公式、加入受擊閃白與火花粒子特效。
- **驗收標準**：
  - [ ] 擊敗 Rank 1 後自動解鎖 Rank 2，可自由選擇已解鎖的任意 Rank 挑戰。
  - [ ] Rank 越高，魔物血量/攻擊與結算素材量皆依公式正確提升。
  - [ ] 整個循環（進場 → 砍王 → 拿素材 → 做裝 → 挑更高 Rank）可無錯誤重複執行。

### Milestone 5：像素美術全面翻新
- **任務**：保持零引擎依賴，以程式產生所有像素素材（無外部圖檔）。世界先畫到 640×360 低解析緩衝，再以最近鄰放大到 1280×720；文字層以像素字型在全解析度繪製。
  - `src/art/pixel.ts`：點陣畫布（橢圓 / 多邊形 / 線段 / 自動描邊）、4×4 Bayer 有序抖色、光影色階。
  - `src/art/sprites.ts`：獵人 4 向 × 3 格走路、4 把大劍配色、熔岩鬥獸 8 種姿態（站立 / 走路 ×2 / 預警 / 衝撞 / 震地 / 破綻 / 倒地）、木樁、素材與藥水圖示、受擊白色剪影與無敵青色殘影。
  - `src/art/arena.ts`：玄武岩錯縫地磚、刻紋同心圓（80 / 160 / 240px）、岩牆、調色盤循環流動岩漿（8 格）、四座火盆動畫。
  - 特效：抖色紅框預警、像素刀光弧、衝擊波、岩漿火星。
  - UI：像素外框、立體按鈕、分段血條、Fusion Pixel 繁中像素字型（OFL）。
- **驗收標準**：
  - [x] 所有角色、魔物、場景、特效、UI 統一為像素風，沒有平滑漸層或向量圓形本體。
  - [x] 魔物每個 AI 狀態都有可辨識的姿態（預警張嘴紅眼、破綻低頭閉眼冒蒸氣、倒地灰化）。
  - [x] 紅框預警、蓄力光圈、弱點金字在新美術下仍一眼可辨。
  - [x] M1～M4 自動化驗收全部重新通過；單幀繪製 < 2ms。
