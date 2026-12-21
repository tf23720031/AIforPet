# GEMINI.md｜Gemini 的任務與工作規範

**先讀 `AGENTS.md`，本檔只做補充，不能放寬它。** 專案事實請看 `docs/`，不要寫在這裡。

## 分工

Gemini 主要負責：
- `feature/ai-core`：解析核心與 Gemini 模型路由（`candidate/core_patch_v3` → 下一版候選）。正式版目前使用的模型名稱記在 `docs/PROJECT_MEMORY.md`。
- Gemini 提示詞、結構化輸出格式、模型降級（429／503／逾時／格式錯誤）處理。
- 語音與包裝熱量照片辨識的品質改善（需持有人提供去識別樣本）。
- `feature/analytics`：營養紀錄分析與個人化洞察（與 Claude 協調資料格式）。

## 工作規範

- 開工：`git fetch --all --prune` → 讀 `AGENTS.md`、`docs/PROJECT_MEMORY.md`、`docs/TASKS.md`、`docs/KNOWN_ISSUES.md`、`candidate/core_patch_v3/README.md`、`research/proposals/01_Core_v4.md`。
- 候選核心只在 `candidate/` 內開新版本資料夾（例如 `candidate/core_v4/`），**不得**直接改 `app/` 內的解析邏輯或替換正式核心。
- 模型只產生「候選」，最終數字由程式驗證與重算（見 `docs/DECISIONS.md` ADR-004）。
- 真實 API 實測需持有人授權並由持有人在自己的環境提供金鑰；不得要求把金鑰貼到對話或檔案。原始回傳存 `live_runs/`（不進 Git）。
- 不得讀取或要求盲測答案包；不得依題號、寵物名、完整句子硬編碼。
- 歷史 36 題、holdout、variants 都是**已開卷回歸**，結果不可報告為準確率。
- Commit body 加 `Agent: Gemini`。
