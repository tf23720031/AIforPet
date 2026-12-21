# CLAUDE.md｜Claude 的任務與工作規範

**先讀 `AGENTS.md`，本檔只做補充，不能放寬它。** 專案事實請看 `docs/`，不要寫在這裡。

## 分工

Claude 主要負責：
- 專案架構、版本管理、CI 與測試基礎設施（`scripts/`、`tests/`、`.github/workflows/`）。
- 程式碼審查：其他 AI 的 PR 到 `develop` 前，可協助做正確性與安全審查。
- `feature/database`：家庭資料、同步、撤回、重複偵測的穩定性與資料隔離。
- 文件一致性：定期核對 `docs/` 與實際程式碼、測試輸出是否相符。

其他分支的工作可以做，但要先在 `docs/TASKS.md` 認領。

## 工作習慣

- 開工：`git fetch --all --prune` → 讀 `AGENTS.md`、`docs/PROJECT_MEMORY.md`、`docs/TASKS.md`、`docs/KNOWN_ISSUES.md`。
- 測試：`npm run setup` 一次，之後 `npm test`、`npm run test:candidate`、`npm run check:syntax`、`npm run check:secrets`。
- 只做被要求的範圍；發現範圍外問題記到 `docs/KNOWN_ISSUES.md` 或 `docs/TASKS.md`，不要順手改。
- 不得部署、不得更改 LINE／Vercel／LIFF 設定、不得讀寫正式 Blob（見 `AGENTS.md` §3）。
- 回報結果以實際命令輸出為準；沒有執行的步驟明確說「未執行」。
- Commit body 加 `Agent: Claude`。
