# mh2d-web

2D 俯視角魔物獵人「無限刷寶」原型（Vite + TypeScript + HTML5 Canvas，零遊戲引擎依賴），16-bit 像素風。
完整規格、數值與里程碑見 [`DEVELOPMENT_BLUEPRINT.md`](./DEVELOPMENT_BLUEPRINT.md)（與程式碼同步維護）。

## 執行

```bash
npm install
npm run dev        # 開發伺服器，開啟終端機顯示的網址（預設 http://localhost:5173）
npm run build      # 型別檢查 + 打包到 dist/
npm run preview    # 預覽打包結果
```

需要 Node.js 18 以上。

## 線上遊玩

https://skywalker0803r.github.io/mh2d-web/

每次 push 到 `main`，GitHub Actions（`.github/workflows/deploy.yml`）會自動打包並部署到 GitHub Pages。

## 操作

| 按鍵 | 動作 |
| --- | --- |
| `WASD` / 方向鍵 | 8 方向移動 |
| 按住 `滑鼠左鍵` / `J` | 大劍蓄力（白 → 黃 → 紅），放開揮擊 |
| `Space` | 翻滾（0.35s 無敵幀、耗耐力 20，可取消蓄力 / 喝藥 / 攻擊後搖，可穿過魔物） |
| `Q` | 回復藥（每場 5 瓶，回復 50%） |
| `Esc` | 暫停 / 撤退（視窗失焦時自動暫停） |

用滑鼠左鍵蓄力時，角色朝向跟著滑鼠；用 `J` 蓄力時則跟著移動方向。

## 遊戲循環

營地選擇 Rank → 討伐熔岩鬥獸 → 結算素材（撤退不扣任何東西）→ 鍛造台做新大劍 → 挑戰更高 Rank（無上限）。
營地另有「木樁訓練場」可測試蓄力手感與傷害。存檔在瀏覽器 `localStorage`（key：`mh2d-web.save.v1`），營地右下角可重置。

## 目錄

```text
src/
├── main.ts            主迴圈（fixed step 1/120s、dt 上限 0.1s）、遊戲流程
├── types.ts           共用型別
├── data/              素材 / 武器 / 魔物資料與 Rank 成長公式
├── art/               像素美術：pixel（點陣工具）、sprites（角色/魔物/圖示）、arena（場景）、draw（繪製輔助）
├── core/              engine（頓幀、震動、粒子、傷害字）、input、player、monster（含木樁）
├── systems/           crafting（鍛造/裝備）、save（localStorage 讀寫、存檔修復）
└── ui/hud.ts          HUD 與營地 / 鍛造台 / 結算 / 暫停面板
```

## 開發進度

| 里程碑 | 內容 | 狀態 |
| --- | --- | --- |
| M1 | 白盒鬥技場、移動、大劍 1/2/3 段蓄力、翻滾無敵幀、Hitstop、ScreenShake、木樁 | ✅ 完成 |
| M2 | 魔物狀態機、直線衝撞 / 圓形震地紅框預警、破綻窗口、血條與藥水、勝負結算 | ✅ 完成 |
| M3 | 素材掉落、鍛造台、武器升級樹、localStorage 存檔 | ✅ 完成 |
| M4 | Rank 選擇器、無限升階公式、受擊閃白、火花粒子 | ✅ 完成 |
| M5 | 像素美術：角色 / 魔物 / 火山鬥技場 / 特效 / UI 全面翻新 | ✅ 完成 |

所有驗收標準皆已用 Chrome 自動化測試確認（翻滾在紅條填滿瞬間按下可 13/13 迴避、傷害只在 ATTACK 階段發生、Rank 1~5 數值與公式一致）。

### 已知待調整

- 魔物攻擊力隨 Rank 指數成長，但玩家體力固定 100、武器只到 Tier 4：Rank 8 一招 64、Rank 10 一招 88，約 Rank 8～10 起循環難以延續。可考慮防具、武器附帶體力加成或可無限強化的裝備（詳見藍圖第 7 節）。

## 美術

所有圖像都由程式在載入時產生，沒有外部圖檔：世界畫在 640×360 的像素緩衝再放大 2 倍，文字用 [Fusion Pixel](https://github.com/TakWolf/fusion-pixel-font)（SIL OFL 1.1）。
開發時可開 `http://localhost:5173/sprites.html` 與 `arena.html` 預覽全部素材。

## 數值摘要

- 蓄力段數：0.45s 前 1 段 ×1.0、0.95s 前 2 段 ×1.8、之後 3 段 ×3.0；頓幀 40/60/90ms、震動 4/7/12px。
- 翻滾：0.30s、速度 ×2.4、無敵 0.35s、冷卻 0.25s；耐力 100，每秒回 38。
- 魔物出招：追擊 → 紅框預警 0.85~1.1s（進度條填滿才判定）→ 衝撞（420px / 0.25s）或震地（半徑 165px）→ 破綻 1.5s（弱點 ×1.35，金色大字）。紅條填滿瞬間翻滾即可躲過。
- Rank N：體力 `450 × 1.45^(N-1)`、攻擊 `20 × 1.18^(N-1)`、素材量 `× (1 + 0.25(N-1))`；魔爪掉率每階 +10%、逆鱗每階 +30%。
- 武器：鐵製 40 → 龍骨 75 → 蒼火龍 140 → 滅盡 260（須依序鍛造）。
- 除錯：瀏覽器主控台可用 `__mh` 取得遊戲物件（例如 `__mh.hunt.monster.hp = 1`）。
