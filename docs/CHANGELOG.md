# CHANGELOG

格式參考 Keep a Changelog。正式版本號以 LINE 介面版本（`X-Pet-UI`）＋交接 commit 標示。

## [Unreleased]
### Fixed（feature/ai-core，未合併、未上線）
- `candidate/reconcile_v1` 0.4.1：混合式模型候選的 `eaten` 角色改與規則同一判斷（子句有「吃」且無「餵／給」），「給小橘吃了」不再被模型提高為已確認吃下（K-024，L3 實測 p0_safety P15）。

### Added（feature/ai-core，未合併、未上線）
- `candidate/reconcile_v1` 0.4.0（P0）：狀態分軸（紀錄×攝取×熱量）、投放只算估計、數值合理性、照片標示核對、同人重送只列可能重複、共食分配與總量守恆、詞典外食物、模型候選五項驗證、Asia/Taipei 補登與分日；P0 安全題集 `p0_safety.json`。
- `candidate/reconcile_v1` 0.4.0（P1）：依歧義觸發的跨訊息關係候選，只附在問題上當 AI 建議（ADR-013、ADR-014）。
- 「為什麼不直接傳給 GPT」價值假設（candidate README）與 P3 使用者任務實驗規程（EXPERIMENT.md §4，未執行）。
- `candidate/reconcile_v1` 0.3.0：家庭營養對帳候選核心（跨成員跨訊息事件比對、五類關係、原文證據、投放／實吃、最少追問、四狀態手帳、規則優先＋受限 Gemini、三臂對照實驗工具、離線示範頁）。
- 三份合成題集（開發集、兩份同作者保留集）與首跑原始結果；多訊息盲測出題規格。
- CI 新增 `reconcile-candidate` job；`npm run test:reconcile`。
### Docs
- 產品定位升級為「AI 家庭營養對帳系統」（ADR-008～012）；KNOWN_ISSUES K-016～K-019。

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
