# ROADMAP｜開發路線與優先順序

優先順序原則：**正式服務穩定 > 資料正確（不錯誤入帳）> 可驗證的準確度 > 新功能**。

## P0｜基礎（本次建立）
- [x] GitHub repo（tf23720031/AIforPet，**公開**）、分支制度、共用記憶文件、CI 離線測試。
- [ ] 持有人在 GitHub 設定 `main`、`develop` 分支保護（需 PR、CI 通過、`main` 需核可）。

## P1｜驗證現況（不改正式版）
- 真人雙帳號實測：家庭共享、撤回、重複提醒、網站配對（`feature/database` + 持有人手機）。
- 手機錄音與包裝照片完整實測（`feature/ai-core`）。
- 戶外 GPS 運動實測（`feature/line-ui`）。
- 取得或重跑 v3 16 題的逐題 JSON（目前只有摘要 8/16）。

## P2｜候選核心 v4 與獨立盲測
- 依 `research/proposals/01_Core_v4.md` 開發 `candidate/core_v4`（`feature/ai-core`）。
- 依 `research/proposals/02_Muse_Blind.md` 由隔離出題者產生 48 題；答案只由持有人保管，不進 repo。
- 先凍結預測與雜湊 → 再開答案評分 → 結果寫入 `docs/TEST_REPORT.md`（級別：獨立盲測）。
- 盲測通過 + 持有人核可後，才可開 PR 把候選核心整合進 `app/`。

## P3｜分析與洞察（`feature/analytics`）
- 每日／每週熱量趨勢、各寵物分列、家人餵食分布。
- 個人化提醒（需獸醫建議值或使用者自訂目標，不自行給醫療建議）。

## P4｜工程化（視需要）
- 評估 Vercel 與 Git 連動（ADR-006）、預覽部署、Staging 用獨立 LINE 測試頻道。
- `app/api/line.js` 模組拆分：只有在測試覆蓋足夠且持有人同意後才做。
