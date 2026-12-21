# CHANGELOG

格式參考 Keep a Changelog。正式版本號以 LINE 介面版本（`X-Pet-UI`）＋交接 commit 標示。

## [Unreleased]

## [repo-init] - 2026-12-21
### Added
- 在持有人建立的公開 repository tf23720031/AIforPet（保留其 Initial commit）上建立內容與分支：`main`、`develop`、`feature/ai-core`、`feature/line-ui`、`feature/database`、`feature/analytics`。
- 多 AI 協作文件：`AGENTS.md`、`CLAUDE.md`、`GEMINI.md`、`README.md`、`docs/*`。
- `tests/run_production.cjs`：正式版 8 支離線整合測試，可依類別執行。
- `scripts/check-syntax.cjs`、`scripts/check-secrets.cjs`（含 `--history` 歷史掃描、盲測答案與真人資料路徑阻擋）。
- GitHub Actions `ci.yml`：hygiene、production、candidate-core 三個 job。
- `.gitignore`、`.env.example`、根目錄 `package.json`（只有 scripts，無相依）。

### Changed（不影響正式行為）
- 交接包目錄重整：`work/site` → `app/`；`work/*.cjs` → `tests/integration/`（只改檔案路徑字串）；`results/` → `research/experiments/`；`outputs/` → `research/proposals/`；`reference/` → `research/reference/`；`work/01_UI`、`work/02_Art` → `design/`；`work/draw20.ps1` → `tools/`。
- 刪除與 `research/experiments/` 位元組相同的 3 個重複檔（`outputs/Gemini36_v2_驗收.md`、`outputs/Gemini36_三方對照.md`、`outputs/V6_答案與預測.json`）。
- 刪除只有 3 bytes 的空白 `work/site/README.md`。

### 正式版
- `app/` 內容與交接包 `work/site` 位元組相同（README 除外）；未部署、未改任何線上設定。

## [2.3-family-walk / f70150b] - 交接時正式版
- 見 `docs/handover/00_先讀我.md`。
