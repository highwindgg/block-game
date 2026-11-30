# 文件入口

日期：2026-12-01。文件以單機 2D 方塊生存遊戲（Block Game）為尺度，按建議規格、執行計畫、驗收清單與現況分工。

| 文件 | 用途與權威 |
|---|---|
| [specs/game-v1.md](specs/game-v1.md) | Active：核心範圍、架構、方塊世界、物理移動、挖掘放置與基礎生存規格 |
| [specs/combat-crafting-persistence.md](specs/combat-crafting-persistence.md) | Active：背包合成、工作台／熔爐、日夜怪物 AI、存檔恢復與效能預算 |
| [plans/implementation-plan.md](plans/implementation-plan.md) | Proposed：技術選型取捨、M0–M7 分期交付、執行邊界與停止條件 |
| [verification/acceptance.md](verification/acceptance.md) | Planned：自動化核心測試與瀏覽器／UI 驗收案例（A01–A35），尚未執行 |
| [status/current.md](status/current.md) | 當前成果、驗證進度與下一步的唯一狀態入口 |

閱讀順序：現況 → 企畫 → 對應規格與驗收。需求變更先更新規格，計畫再引用；不能只改計畫就宣稱行為已生效。企畫核准與正式開工實作為不同階段。
