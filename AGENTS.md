# AGENTS.md｜所有 AI 共同開發規範

適用於 Claude、ChatGPT／Codex、Gemini 及任何參與本專案的 AI 或人類開發者。各 AI 專屬檔（`CLAUDE.md`、`GEMINI.md`）只能**補充**本檔，不得放寬本檔規則。本檔與其他文件衝突時，以本檔為準；本檔與專案持有人當下指示衝突時，以持有人為準。

## 1. 開工前（每次都要做）

1. `git fetch --all --prune`，切到自己的工作分支並 `git rebase origin/develop`（或 merge），確認是最新版本。
2. 依序閱讀：`AGENTS.md` → 自己的 AI 檔 → `docs/PROJECT_MEMORY.md` → `docs/TASKS.md` → `docs/KNOWN_ISSUES.md`。
3. 在 `docs/TASKS.md` 找到要做的任務，確認「負責」欄沒有其他 AI 正在做；把狀態改成「進行中」並填上自己的名字與分支，**先單獨提交並推送這次認領**，避免兩個 AI 改同一處。
4. 用 `git log --oneline -20 origin/develop` 與 `docs/CHANGELOG.md` 了解其他 AI 最近改了什麼。若你的任務會碰到別人「進行中」任務的檔案，先在 `docs/TASKS.md` 留言協調，不要直接改。

## 2. 分支制度

| 分支 | 用途 | 誰可以直接推 |
|---|---|---|
| `main` | 正式穩定版本，對應目前線上服務 | 無人。只接受來自 `develop` 且經持有人核可的 PR |
| `develop` | 開發與功能整合 | 無人。只接受來自 feature 分支、CI 全綠的 PR |
| `feature/ai-core` | AI 解析與推論核心（`candidate/`、未來 `app/` 內解析邏輯） | 負責 AI |
| `feature/line-ui` | LINE Bot、LIFF、網站介面（`app/` 前端與 `app/api/line.js` 的介面層） | 負責 AI |
| `feature/database` | 家庭資料、歷史紀錄、同步機制（Blob 儲存與 sync API） | 負責 AI |
| `feature/analytics` | 營養紀錄分析與個人化洞察 | 負責 AI |

- 小任務可從上述分支再開子分支：`feature/ai-core/<簡短描述>`，完成後 PR 回該 feature 分支或 `develop`。
- 合併順序固定：`feature/*` → `develop` → `main`。**禁止**跳過 `develop` 直接進 `main`。
- 合併前 CI 必須全綠；PR 描述必須寫明「改了什麼、怎麼測、影響哪些正式功能」。
- 進 `main` 前需專案持有人在 PR 上明確核可。AI 不得自行合併到 `main`。

## 3. 正式服務保護（紅線）

以下動作 **AI 一律不得自行執行**，必須由專案持有人親自操作或在對話中逐項明確授權：

- 部署到正式 Vercel 專案（`three-wheat-86.vercel.app`），或把 Vercel 專案連到 Git 自動部署。
- 更改 LINE Webhook URL、LIFF Endpoint、圖文選單、LINE 官方帳號或頻道設定。
- 更換正式網域；刪除或重建 Vercel 專案。
- 讀寫正式 Vercel Blob 資料（家庭手帳、個人手帳）。
- 把 `candidate/` 內的候選核心換進 `app/`。這需要：獨立盲測通過 + 持有人核可 + 單獨 PR。
- 重構已正常運作的功能。修 bug 要最小改動並附回歸測試。

`app/` 內固定的網域、頻道 ID（`2013321591`）、LIFF ID、官方帳號 ID（`@600pbdih`）是公開識別碼，不是秘密，但**不得更改**。

## 4. 安全與隱私

- 禁止提交任何實際金鑰或憑證：`LINE_CHANNEL_SECRET`、Channel Access Token、`GEMINI_API_KEY`、`DEMO_CODE`、Vercel Token、Blob Token、私人測試碼、私鑰。私人 repo 也不行。
- 只用 `.env.example`（值留空）說明需要的變數；實際值只存在 Vercel 環境變數。
- 每次提交前執行 `node scripts/check-secrets.cjs`。**若發現金鑰曾被提交（含歷史）：立即停止推送、不要嘗試自行改寫歷史了事，回報持有人輪替（revoke）該金鑰。** 只刪除目前檔案不算處理完成。
- 不得把真人使用者資料（LINE userId、聊天內容、家庭紀錄、照片、錄音）放進 repo、測試、issue、PR 或 AI 對話。所有測試只用合成資料，並標示「合成」。
- **本 repo 目前是公開的**：任何內容推上去就等於公開發布。不確定能否公開的資料（含未發表研究、盲測題目）先問持有人。
- 不得把獨立盲測的答案（`BLIND_KEY`、`key.jsonl`、rubric 答案）放進 repo 或任何開發 AI 可讀取的位置。盲測流程見 `docs/TEST_REPORT.md` §4。
- 真實 API 實測（呼叫 Gemini）只能由持有人授權後在本機或受控環境執行，原始回傳放 `live_runs/`（已 gitignore），去識別整理後才可摘要進 `docs/TEST_REPORT.md`。

## 5. 測試誠信

- 測試分四級，報告時**必須標明級別**，不得混用：
  1. **離線模擬**：模擬 LINE／Blob／Gemini，CI 每次跑。
  2. **歷史回歸（已開卷）**：開發時看過題目或答案的題集（36 題、holdout1–5、variants）。只能說明「沒有退步」，**不能當成準確率**。
  3. **真實 API 實測**：實際呼叫 Gemini，需持有人授權，結果附日期、模型名、題數、原始檔雜湊。
  4. **獨立盲測**：出題者與開發 AI 隔離、答案由持有人保管、預測先凍結雜湊後才開答案。只有這一級可以稱為「準確率」。
- 不得虛構、推測或「預期會通過」來填測試結果。沒跑就寫「未執行」，跑失敗就照實記錄在 `docs/TEST_REPORT.md`。
- 不得為了讓測試通過而依題號、寵物名、完整句子或關鍵詞硬編碼。

## 6. 完成任務後（每次都要做）

1. 本機跑 `npm test`、`npm run test:candidate`（若動到核心）、`npm run check:syntax`、`npm run check:secrets`，全部通過。
2. 更新文件（只改與本次有關的段落，不要整份重寫別人寫的內容）：
   - `docs/TASKS.md`：狀態改「待驗收」，附 PR 連結。
   - `docs/CHANGELOG.md`：在 `[Unreleased]` 下加一行。
   - `docs/TEST_REPORT.md`：新增或更新的測試與結果（含級別）。
   - `docs/DECISIONS.md`：若做了技術選擇，新增一條 ADR。
   - `docs/KNOWN_ISSUES.md`：新發現或已解決的問題。
   - `docs/PROJECT_MEMORY.md`：只有「長期有效的事實」改變時才更新。
3. Commit 訊息格式：`<type>(<scope>): <摘要>`，例如 `fix(line-ui): 撤回按鈕在跨日後失效`。type：feat / fix / test / docs / chore / refactor / ci。body 註明作者 AI（例：`Agent: Gemini`）。
4. 推送自己的分支並開 PR 到 `develop`。

## 7. 共用記憶的規則（避免三套互相矛盾的記憶）

- **唯一事實來源是 repo 內的 `docs/`。** 各 AI 自己的對話記憶、外部筆記都不算數；若與 `docs/` 不一致，以 `docs/` 為準並回報。
- `CLAUDE.md`、`GEMINI.md` 只寫「該 AI 的分工與操作習慣」，**不得**寫專案事實（版本、架構、測試結果、決策），那些只能寫在 `docs/`。
- 發現 `docs/` 內容過時或錯誤：修正並在 commit 說明依據（程式碼、測試輸出），不要另開一份新文件。
- 不新增與既有文件主題重疊的 `.md`。需要新主題時先在 `docs/TASKS.md` 提出。

## 8. 目錄責任

| 目錄 | 內容 | 規則 |
|---|---|---|
| `app/` | 正式部署版本（= 交接包 `work/site`，f70150b） | 唯一可部署根目錄。只能經 PR 修改 |
| `candidate/` | 候選 AI 核心（未上線） | 不得被 `app/` 引用 |
| `tests/` | 正式版離線整合測試 | 只用模擬服務與合成資料 |
| `scripts/` | 品質與安全檢查 | — |
| `research/` | 歷史實驗、提案、參考資料 | 唯讀封存；新研究另開子資料夾 |
| `design/` | UI 雛形與美術原稿 | 正式圖檔以 `app/` 內為準 |
| `docs/` | 共用專案記憶與規範 | 見 §6、§7 |

## 9. ChatGPT／Codex 補充

Codex 會直接讀本檔，沒有專屬檔。預設分工：`feature/line-ui`（LINE Bot 卡片、LIFF、網站介面）、在持有人授權下執行真實 Gemini 實驗（L3）、準備部署所需的變更說明（部署本身由持有人執行）。Commit body 加 `Agent: Codex`。

## 10. 新 AI 加入時

1. 讀本檔 → `README.md` → `docs/PROJECT_MEMORY.md` → `docs/ARCHITECTURE.md` → `docs/TASKS.md` → `docs/KNOWN_ISSUES.md` → `docs/TEST_REPORT.md`。
2. `npm run setup && npm test && npm run test:candidate`，確認本機全綠再動手。
3. 在 `docs/TASKS.md` 認領任務並推送，之後才開始改程式。
