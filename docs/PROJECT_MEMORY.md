# PROJECT_MEMORY｜共用長期專案記憶

> 所有 AI 共用的唯一事實來源。只記「長期有效、經程式碼或測試確認」的事實。每條盡量附依據。
> 最後核對：2026-12-21（由交接包 f70150b 建立 repo 時，依交接包程式碼與 `docs/handover/00_先讀我.md`）。

## 1. 產品

- 名稱：《牠吃對了嗎？》（repo：tf23720031/AIforPet，**公開 repository**）。家庭共同記錄寵物餵食，計算熱量，避免家人重複餵食。
- 使用者入口：LINE 官方帳號 `@600pbdih`（傳「選單」開主卡片、傳「運動」進 LIFF）、網站、家庭手帳、運動手帳 LIFF。
- Repo 公開性：**Public**（持有人 2026-12-21 自行建立為公開）。推送即公開，禁止任何秘密與真人資料。
- 定位（2026-12-21 起，持有人指示）：**AI 家庭營養對帳系統**。核心是解決多人共同照護時飲食資訊分散、重複回報、實際攝取量不明、紀錄可信度不足的問題；不以新增一般寵物管理功能為目標。
- 仍是記錄與提醒工具，非獸醫診斷，不提供營養建議。快走估計**不**抵扣飲食熱量。

## 2. 正式版本（線上）

| 項目 | 值 | 依據 |
|---|---|---|
| 正式版 commit（交接包） | `f70150b` | 交接包名稱、`docs/handover/00_先讀我.md` |
| LINE 介面版本 | `2.3-family-walk`（回應標頭 `X-Pet-UI`） | `app/api/line.js` |
| 內嵌解析核心版本 | `1.0.0`（`app/api/line.js` 內 `VERSION`） | 程式碼 |
| 網站 | https://three-wheat-86.vercel.app/ | 交接包 |
| 家庭手帳 | https://three-wheat-86.vercel.app/family.html | 交接包 |
| 網頁運動頁 | https://three-wheat-86.vercel.app/walk.html | 交接包 |
| 運動手帳 LIFF | https://liff.line.me/2013321591-5JaSlUGA | `app/walk-init.js` |
| LINE Login 頻道 ID | `2013321591`（已公開） | `app/api/line.js` |
| Gemini 模型 | `gemini-3.5-flash-lite` | `app/api/parse.js`、`app/api/line.js` |
| 部署 | Vercel Functions + 私有 Vercel Blob（部署環境身分），部署根目錄 = `app/` | 交接包 |
| 圖文選單 | 已在 LINE 平台設定，正式圖為 `app/diary20.png`；repo 不含安裝程式 | 交接包 |

以上公開識別碼不是秘密，但**不得更改**（AGENTS.md §3）。
Vercel 專案目前**未連接本 Git repo**（交接包無 Git 歷史、非 Git 部署）；連接前需持有人決定，見 DECISIONS ADR-006。

## 3. 正式功能（f70150b）

- LINE 大按鈕記錄餵食、邀請家人、查看當日、撤回自己最後一筆、30 分鐘內相似項目提醒。
- 個人手帳、網站示範、家庭資料三者分開儲存。
- 語音與包裝熱量掃描：需使用者先同意送 Gemini；辨識後仍需人工核對。
- 網站配對：5 分鐘一次性連結碼，單人一台裝置、效期 24 小時。
- LIFF：OpenID，後端向 LINE 驗證 id_token（`/oauth2/v2.1/verify`）。
- 運動：可存本機或家庭；家庭保存最新 30 筆；連線時每 30 秒更新；位置僅前景計算、不上傳座標。
- Webhook：HMAC-SHA256 驗章（`x-line-signature`）、1 MB 上限；`x-pet-sync` 標頭走網站同步 API（actions：add／connect／signout／undo／view／walkUndo／walkView）。

## 4. 環境變數（值只在 Vercel）

`LINE_CHANNEL_SECRET`、`GEMINI_API_KEY`、`DEMO_CODE`。Blob 使用部署環境身分，無需 Token。見 `.env.example`。

## 5. 候選 AI 核心（未上線）

- `candidate/core_patch_v3`：`review_core.js` 3.3.2、`feeding_parser.js` 1.4.2。17 套離線測試通過。
- 只在 mock 與舊候選重播驗證模型路由；**無新的線上實測、無獨立盲測**。不得部署。
- 下一步規格：`research/proposals/01_Core_v4.md`（任務 A）、`research/proposals/02_Muse_Blind.md`（任務 B，48 題盲測）。兩者目前是工作規格，尚非成果。

- `candidate/reconcile_v1`（0.4.0，分支 `feature/ai-core`）：跨成員跨訊息對帳層；0.4.0 起「已確認熱量」只算明說吃下＋熱量已知（照片標示須核對），投放量只算估計（ADR-013）；模型關係候選只當建議（ADR-014）。獨立於 core_patch_v3、不修改它。說明見 `candidate/reconcile_v1/README.md`。未上線、未經盲測與真實 API 實測。

## 6. 已知的測試成績（注意級別）

| 題集 | 結果 | 級別 |
|---|---|---|
| 36 題合成集，v2 本地／混合 | 36/36，無模型觸發 | 已開卷回歸 |
| 36 題 Gemini 重測 | 18/36（其中 2 題無有效回答） | 真實 API 實測（已開卷題目） |
| v3 另一次 16 題 | 8/16，錯誤可寫入題號 2、4、5、13 | 對話摘要，**無逐題 JSON**，不可引用為正式結果 |
| core_patch_v3 全套 | 17/17 套通過 | 已開卷回歸 + 合成變體 |
| reconcile_v1 改寫保留集 20 題，v0.1.0 首次 | 12/20，錯誤入帳 5 | 同作者保留集首跑（非盲測） |
| reconcile_v1 第二保留集 16 題，v0.2.0 首次 | 9/16，錯誤入帳 2 | 同作者保留集首跑（非盲測） |
| reconcile_v1 0.3.0 三份題集 | 32/32、20/20、16/16，錯誤入帳 0 | 已開卷回歸（修正後） |
| reconcile_v1 0.4.0 首跑（schema 2） | p0 20/20、dev 31/32、h1 20/20、h2 14/16 | 同作者／已開卷；h2 兩題為遷移判定錯誤 |
| reconcile_v1 0.4.0 四份題集 | 20/20、32/32、20/20、16/16，錯誤入帳 0 | 已開卷回歸（修正後） |
| reconcile_v1 純 LLM／混合式真實模型 | 未執行 | — |

`research/reference/muse8/blind/inputs.jsonl` 的 36 題與 `research/experiments/V6`、`v2` 用的 36 題**完全相同**（已用雜湊比對），答案與預測已公開在 `research/experiments/V6/V6_答案與預測.json`，因此**已不是盲測**。至今沒有任何獨立盲測準確率。

## 7. 協作分工（預設）

- Claude：架構、CI／測試基礎設施、審查、`feature/database`。
- Gemini：`feature/ai-core`、模型路由、`feature/analytics`。
- ChatGPT／Codex：`feature/line-ui`、正式 Gemini 實驗執行（需持有人授權）、介面與部署準備（部署本身仍由持有人執行）。
- 專案持有人：所有正式部署、LINE／Vercel 設定、金鑰、盲測答案保管、合併到 `main` 的核可。
