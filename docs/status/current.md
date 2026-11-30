# 目前狀態

日期：2026-12-01（Asia/Taipei）。

## 交付進度

**M0–M7 已全數實作完成並通過自動化驗收測試：**

- **M0–M1 核心與程序化世界**：實作 `src/core/rng.ts`（Mulberry32 + 1D/2D 雜訊）、`src/core/registry.ts`（29 種方塊、5 種背景牆、60+ 種物品／工具／武器／護甲、43 組合成與燒煉配方）、`src/core/world.ts` 與 `src/core/generator.ts`（四大生態系、洞穴、礦脈與安全出生點）。
- **M2–M3 物理與挖掘放置**：實作 `src/core/physics.ts`（60 TPS 子步進防穿牆 AABB、土狼時間、單向木平台與掉落傷害）及 `src/core/game.ts`（距離與工具等級判定、火把依附掉落、沙子重力、掉落物合併與磁吸）。
- **M4 背包、合成與熔爐**：實作 `src/core/inventory.ts` 與 `src/core/crafting.ts`（36 格背包、左鍵交換合併、右鍵對半分、工作台距離感應解鎖、熔爐背景燒煉狀態機）。
- **M5–M6 日夜光照與生存戰鬥**：實作 `src/core/lighting.ts`（20 分鐘日夜循環、BFS 天光與火把點光源擴散）與 `src/core/combat.ts`（火把防生怪契約、史萊姆／殭屍／骷髏 AI、長劍揮砍擊退、獵弓拋物線箭矢、護甲減傷與無敵幀）。
- **M7 渲染、HUD、音效與差量存檔**：實作 `src/core/save.ts`、`src/client/renderer.ts`（程式化像素紋理預烘焙＋視錐剔除）、`src/client/audio.ts`（Web Audio API 8-bit 合成音效）、`src/main.ts` 與 `index.html`。

狀態：**IMPLEMENTED & VERIFIED（Vitest 14 項綜合驗收測試全數通過，`vite build` 打包成功）**。詳見 [實作驗證紀錄](../verification/implementation-result.md)。
