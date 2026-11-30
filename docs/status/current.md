# 目前狀態

日期：2026-12-01（Asia/Taipei）。

## 交付進度

已完成 **2D 方塊生存遊戲（Block Game）** 的完整企畫與規格文件體系建立：

- [文件入口](../README.md)：定義文件分工與閱讀順序。
- [執行企畫書](../plans/implementation-plan.md)：確立 TypeScript + Vite + HTML5 Canvas 2D + Vitest 雙層分離架構（Headless Core ＋ Client Shell），規劃 M0–M7 八個可交付階段與工作單。
- [核心玩法與世界架構規格](../specs/game-v1.md)：定義 `1200 × 400` 世界尺度、4 大生態系與垂直分層程序化地形生成、24 種核心方塊屬性、60 TPS 固定時步 AABB 防穿牆物理引擎、挖掘／放置／沙子重力與掉落物磁吸規則。
- [背包合成、光照、戰鬥與存檔規格](../specs/combat-crafting-persistence.md)：定義 36 格背包契約、工具耐久與等級、環境感應式合成配方、熔爐獨立狀態機、20 分鐘日夜循環與 BFS 光照演算法、3 種差異化怪物 AI（史萊姆／殭屍／骷髏）、無敵幀擊退戰鬥，以及差量壓縮存檔（Delta Save）與 60 FPS 效能預算。
- [驗收清單](../verification/acceptance.md)：制定 A01–A35 共 35 項自動化核心測試與瀏覽器互動驗收案例，以及物品守恆、空間互斥與確定性重現三大不變量。

狀態：**PLANNED（企畫書已完成，等待使用者審閱與授權開工）**。

## 下一步

1. 請使用者檢視目前企畫的技術棧（TypeScript + Vite + Canvas 2D）與遊戲風格（Terraria 式 2D 橫向卷軸挖掘生存）是否符合預期。
2. 獲得開工指示後，立即依 `M0 → M1 → M2 → M3 → M4 → M5 → M6 → M7` 順序開始實作，並在每階段完成時同步執行 Vitest 自動化測試與更新本狀態檔。
