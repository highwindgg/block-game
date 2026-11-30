# 2D 方塊生存遊戲（Block Game）執行企畫書

> Status: Proposed／版本 1.0／2026-12-01。目前為完整企畫與驗收設計階段；待使用者確認技術路線與玩法細節後，依 docs/status/current.md 推進實作。

## 目標與取捨

打造一款可在玩家電腦直接流暢遊玩、具備完整「探索 → 挖掘 → 合成 → 建造 → 夜間防禦 → 地底深淵探索」核心迴圈的 2D 橫向卷軸方塊沙盒生存遊戲（類似 Terraria / 2D Minecraft 核心體驗）。強調**邏輯與渲染分離**，讓世界生成、物理碰撞、背包合成、怪物 AI 與存檔都能在不啟動畫面的情況下執行 100% 確定性（Deterministic）自動化單元測試。

比較三種技術做法：

| 做法 | 優點 | 代價 | 建議 |
|---|---|---|---|
| Web 原生技術（TypeScript + Vite + HTML5 Canvas 2D + Vitest） | 零額外引擎安裝、跨平台即開即玩、像素渲染精準可控、Vitest 跑 headless 核心測試極快、LocalStorage／JSON 匯出存檔直覺 | 需自行實作 Tilemap 視錐剔除（Culling）與 AABB 碰撞 | **採此提案** |
| Python + Pygame-ce + Pytest | 語言單純、本機已有 Python 環境 | 瀏覽器分享不易、UI 排版與背包拖曳介面需手刻大量元件、高解析度縮放較繁瑣 | 備選（若偏好純 Python 可切換） |
| 大型遊戲引擎（Unity / Godot） | 內建物理與光照系統 | 專案體積龐大、二進位資源難做純文字 diff 與輕量自動化 CI 驗收 | 不採用 |

預設提案採 **TypeScript + Vite + HTML5 Canvas 2D**（無重型黑盒物理框架，純手寫確定性 AABB 與 Tile 網格引擎），所有美術採**程式化像素紋理生成（Procedural Pixel Art）＋離屏 Canvas 快取**，確保零外部版權素材依賴、開箱即用且視覺風格統一。數值預設與介面仍是待實作驗證的設計，不冒充已通過測試。

## 依據與輸入

- [核心遊戲規格](../specs/game-v1.md)：世界尺寸、Chunk 結構、方塊定義、物理碰撞、挖掘／放置與角色生存屬性。
- [合成、戰鬥與存檔擴充規格](../specs/combat-crafting-persistence.md)：背包資料契約、合成配方、熔爐／工作台、日夜光照、怪物生成／AI、存檔格式與效能預算。
- [驗收清單](../verification/acceptance.md)：M0–M7 各階段交付的自動化與手動判定條件（A01–A35）。
- 文件按責任區分 Proposal／Spec／Plan／Status；未執行之測試不寫為已驗證。

## 分期與可交付成果

| 階段 | 工作與輸出 | 相依 | 完成條件 |
|---|---|---|---|
| M0：確定性核心與資料層 | 專案骨架、PRNG 種子亂數器、方塊／物品註冊表、Chunk 二維陣列結構、座標轉換、Vitest 測試環境 | 開工授權 | 不開瀏覽器即可跑通座標、種子亂數與方塊讀寫測試；非法座標不崩潰 |
| M1：程序化地形生成 | 1D 柏林／Simplex 雜訊地表高度、生態系（平原／森林／沙漠／雪地）、地底洞穴（Cellular Automata）、礦脈分層與樹木生成 | M0 | 相同 Seed 100% 產出相同地形；出生點必在安全地表且無卡死；基岩不可破 |
| M2：物理引擎與玩家移動 | 固定時步（Fixed Timestep 60 TPS）迴圈、AABB 對 Tile 掃描碰撞、重力、跳躍、土狼時間（Coyote Time）、斜坡／單格跨越或梯子攀爬、掉落傷害 | M0、M1 | 高速墜落不穿牆（Tunneling 防護）；跳躍高度與掉落扣血符合公式 |
| M3：挖掘、放置與環境更新 | 射線／距離判定、工具等級與挖掘進度、方塊掉落物實體、放置合法性（不可與實體重疊、須有鄰接或背景牆）、重力方塊（沙／礫石） | M1、M2 | 工具等級不足不可挖高階礦；沙子懸空會下墜；掉落物可磁吸拾取 |
| M4：背包、工具與合成系統 | 快捷欄（Hotbar 9 格）＋背包（27 格）、堆疊上限、耐久度消耗、徒手合成、工作台鄰近判定、熔爐燃料與燒煉計時器 | M0、M3 | 合成扣料與產出原子化；滿背包不吃掉產物；耐久歸零工具銷毀；工作台離開自動收起進階配方 |
| M5：日夜循環、光照與生存狀態 | 20 分鐘日夜時鐘（可調倍率）、簡易 BFS 網格光照（天光＋火把點光源）、生命／飽食度消耗、食物食用回血、死亡掉落／重生點（床／初始點） | M2、M4 | 地下封閉空間全黑、插火把即亮；飢餓歸零持續扣血；死亡與重生狀態正確恢復 |
| M6：怪物生成與戰鬥系統 | 夜間／暗處生怪規則、安全距離與上限、史萊姆（跳躍追擊）、殭屍（地面尋路＋破門／跳障）、骷髏（遠程拋物線箭矢）、近戰揮砍弧度、擊退與無敵幀（I-frames） | M2、M5 | 光照足夠處（火把保護區）不生怪；無敵幀期間不重複扣血；擊殺掉落戰利品 |
| M7：HUD 介面、存檔恢復與整體驗收 | Canvas 渲染器＋視錐剔除、小地圖／座標 HUD、音效合成（Web Audio API 零外部音檔）、LocalStorage 自動存檔＋JSON 匯出／匯入、損壞存檔防護與 60 FPS 效能壓測 | M3–M6 | 重整網頁或匯入 JSON 完全還原世界差量（Delta）與玩家狀態；壞檔不白畫面；同屏 50 實體維持 60 FPS |
| 選配 M8 | 地底 Boss 祭壇、液體模擬（水／岩漿流動）、紅石／簡易邏輯電路、多人連線同步 | 明確後續擴充授權 | 另立精確範圍，不算首版必交 |

順序採 M0 → M1 → M2 → M3 → M4 → M5 → M6 → M7，先確保純邏輯層（Headless Engine）無懈可擊，再疊加複雜互動與視覺表現。

## 模組執行邊界

- `src/core/`（純邏輯層）：包含 `rng.ts`、`world.ts`、`generator.ts`、`physics.ts`、`inventory.ts`、`crafting.ts`、`combat.ts`、`lighting.ts`、`save.ts`。**嚴禁在 `src/core/` 中引用 `window`、`document`、`HTMLCanvasElement` 或 `AudioContext`**，確保所有核心模組可在 Node.js / Vitest 環境毫秒級執行。
- `src/client/`（表現與輸入層）：包含 `renderer.ts`、`input.ts`、`hud.ts`、`audio.ts`、`textures.ts`。只透過明確的 `GameAction` 介面驅動 `GameState`，不直接塗改背包陣列或玩家血量。
- 背包與合成交易只由 `InventoryService` 與 `CraftingService` 執行原子檢查與扣減；UI 點擊事件只發送 `CraftRequest(recipeId, count)` 或 `SlotMoveRequest(from, to, amount)`。

## 基礎工作單：M0（待授權後執行）

**Goal：** 建立不依賴瀏覽器 DOM 的確定性方塊世界核心與自動化測試基底。

**預計 owned files：** `package.json`、`tsconfig.json`、`vite.config.ts`、`src/core/types.ts`、`src/core/rng.ts`、`src/core/registry.ts`、`src/core/world.ts`、`tests/core/world.test.ts`。

**步驟：**
1. 初始化 TypeScript + Vite + Vitest 環境，設定嚴格型別檢查（`strict: true`）。
2. 實作 Mulberry32 確定性 PRNG，確保跨平台相同 Seed 產出完全一致的浮點數序列。
3. 定義方塊（BlockDef）與物品（ItemDef）靜態註冊表（ID、名稱、硬度、工具需求、光照衰減、發光度、碰撞盒類型、掉落表）。
4. 實作 `WorldGrid`（前景方塊、背景牆、光照值、メタ資料如熔爐狀態），提供安全邊界讀寫 API。
5. 撰寫 M0 單元測試，涵蓋越界存取保護、PRNG 一致性與註冊表完整性。

## 估算與資源

粗略開發估算：M0 0.5 人日、M1 1 人日、M2 1.5 人日、M3 1.5 人日、M4 1.5 人日、M5 1 人日、M6 1.5 人日、M7 1.5 人日，整體約 10 人日（一般工程估算，非代理執行時間承諾）。

執行環境：本機 Node.js + 現代瀏覽器。無後端伺服器、無資料庫安裝需求、零外部付費 API、零版權圖音檔依賴（全程序化生成紋理與 Web Audio 8-bit 合成音效）。

## 尚待開工前確認的假設

| 假設／選擇 | 目前建議 | 最晚確認點 |
|---|---|---|
| 技術棧與執行方式 | TypeScript + Vite + HTML5 Canvas（瀏覽器即開即玩，Vitest 自動化測試） | M0 開工前 |
| 視角與類型 | 2D 橫向卷軸沙盒（Terraria 風格：有重力、地底深淵分層、背景牆與跳躍探索） | M0 開工前（若想要俯視角 Top-Down 如 Factorio/Core Keeper 可切換） |
| 世界尺寸 | 標準世界 `1200 × 400` 格（每格 16×16 px，橫跨約 4 個生態系，深度含地表、石層、深淵岩漿層） | M1 地形生成前 |
| 美術與音效來源 | 100% 程式化像素生成（Procedural Pixel Art）＋ Web Audio API 合成音效，零外部圖檔缺漏風險 | M3／M7 渲染整合前 |
| 存檔方式 | 瀏覽器 `IndexedDB` / `LocalStorage` 自動存檔 ＋ 支援一鍵下載／上傳 `.json` 存檔檔 | M7 實作前 |

## 驗證與停止條件

每階段完成時必須執行 `npm test`（Vitest）、`npm run typecheck`（`tsc --noEmit`）與 `npm run build`，並把實際輸出紀錄寫入 `docs/status/current.md`。

最終合格需 [驗收清單](../verification/acceptance.md) 的 A01–A35 必要案例通過；Headless 核心單元測試與瀏覽器 Canvas 視覺／互動驗收分開標記。目前停在企畫書審查階段，未獲使用者確認前不寫入正式遊戲程式碼。
