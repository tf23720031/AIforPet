# TEST_REPORT｜測試方式、結果與失敗紀錄

## 1. 測試分級（報告時必須標明）

| 級別 | 說明 | 在哪裡跑 | 可否稱「準確率」 |
|---|---|---|---|
| L1 離線模擬 | 模擬 LINE、Vercel Blob、Gemini、fetch；假憑證 | CI 每次 PR | 否 |
| L2 歷史回歸（已開卷） | 36 題、holdout1–5、variants 等開發時看過的題 | CI 每次 PR | **否**，只代表沒退步 |
| L3 真實 API 實測 | 實際呼叫 Gemini，需持有人授權與金鑰 | 持有人本機，不進 CI | 否（題目已開卷時） |
| L4 獨立盲測 | 隔離出題、答案持有人保管、預測先凍結雜湊 | 持有人主持 | 是 |

## 2. 執行方式

```bash
npm run setup            # npm ci --prefix app
npm run check:syntax     # 語法
npm run check:secrets    # 敏感資訊（追蹤中檔案）；--history 掃 Git 歷史
npm test                 # 正式版 8 支整合測試（L1）
node tests/run_production.cjs family   # 只跑某類別
npm run test:candidate   # 候選核心 17 套（L1 + L2）
```

## 3. CI 檢查對照

| 需求 | CI job／step | 腳本 | 級別 |
|---|---|---|---|
| 程式語法 | hygiene／語法檢查 | `scripts/check-syntax.cjs` | — |
| 相依套件 | hygiene／`npm ci` + `npm audit --audit-level=high` | `app/package-lock.json` | — |
| 敏感資訊與資料隔離 | hygiene／check-secrets --history | `scripts/check-secrets.cjs` | — |
| AI 解析核心回歸 | candidate-core；production／calorie-units | `candidate/core_patch_v3/tests/run_all_patch.cjs`；`signed20`、`mediaWalk` | L1+L2 |
| LINE Bot 功能 | production／line | `linktest`、`lineWalkTest`、`mediaWalk`、`signed20` | L1 |
| 家庭共享與資料隔離 | production／family | `linktest`、`sync-test`、`familyWalkTest`、`uiWalkTest` | L1 |
| 重複餵食及撤回 | production／duplicate-undo | `linktest`、`sync-test`、`familyWalkTest` | L1 |
| 熱量單位與計算 | production／calorie-units | `mediaWalk`、`signed20` | L1 |
| 未知資料與錯誤入帳防護 | production／unknown-guard；candidate-core（錯誤可寫 0） | `linktest`、`mediaWalk`；候選全套 | L1+L2 |
| Web 與 LINE 一致性 | production／web-line；candidate-core（renderWeb/renderLine） | `sync-test`、`familyWalkTest`、`uiWalkTest`；`feeding_parser.integration` | L1 |

類別對應依各腳本自身的 PASS 說明整理（見 `tests/run_production.cjs`）。一支腳本可能涵蓋多個類別，因此 CI 中部分腳本會在不同 step 重跑，這是刻意的。

## 4. 獨立盲測流程（L4）

1. 出題者只拿 `research/proposals/02_Muse_Blind.md`，不得存取本 repo。
2. 公開包（只有 id、text、pets）可交給開發者；**答案包只由持有人保管，永不進 repo**（`.gitignore` 與 `check-secrets` 會阻擋 `BLIND_KEY*`、`KEY.zip`、`key.jsonl`）。
3. 開發 AI 對公開包產生預測 → 計算 SHA-256 → 提交預測與雜湊（凍結）。
4. 持有人在 repo 外評分，只把彙總分數與題號層級的錯誤類型寫回本檔。
5. 盲測題用過一次即轉為「已開卷」。

## 5. 結果紀錄

### 2026-12-21｜repo 初始化（Claude，本機 Node v22.23.5，Linux）
| 項目 | 結果 | 級別 |
|---|---|---|
| `check-syntax` | PASS，52 個單位（JS/CJS 檔 + HTML 內嵌 script） | — |
| `npm audit`（app） | 0 vulnerabilities | — |
| `check-secrets`（追蹤檔） | PASS | — |
| `check-secrets` 偵測自測 | 故意放入假 Google Key 與 `.env` → 正確 FAIL（測完已移除，未提交） | — |
| `tests/run_production.cjs` | PASS 8/8 | L1 |
| `candidate/core_patch_v3/tests/run_all_patch.cjs` | 17/17 套 PASS（core_patch 76/76、variants_v3 35/35、variants_each 16/16、frozen_original 37/37 等） | L1+L2 |
| GitHub Actions | 見下方「CI 首次執行」 | — |

### 2026-12-21｜CI 首次執行（GitHub Actions，ubuntu-latest，Node 22）
- 觸發：commit `fa722ae` push 到 6 個分支，6 次執行全部 `success`（main run id 50822910330）。
- 3 個 job 的每個 step 都 success：hygiene（npm ci、npm audit、語法、敏感資訊含歷史）、production（7 個類別）、candidate-core（17 套）。
- `pull_request` 觸發尚未實際驗證（本次依持有人指示直接推送，未開 PR）；設定與 push 相同的 jobs。

### 2026-12-21｜正式服務唯讀檢查（只發 GET，未寫入）
- `/`、`/family.html`、`/walk.html` 均 HTTP 200；`GET /api/line` 回 405（預期：只收 POST）且標頭 `X-Pet-UI: 2.3-family-walk`。
- 線上 7 個前端檔與 `app/` 比對：去除行尾差異（CRLF/LF）後內容完全相同；`review31.js` 位元組相同。`api/*.js` 為伺服器端，無法從外部比對。

交接時（交接包 `docs/handover/TEST_RESULTS_交接時.txt`）：`node test.cjs` 8/8 PASS。

### 歷史成績（引用自交接包，未在本次重跑）
- 36 題 v2 本地／混合 36/36（L2，無模型觸發）。
- 36 題 Gemini 重測 18/36，其中 2 題無有效回答（L3，題目已開卷）。
- v3 16 題 8/16（**僅對話摘要，無原始檔**，不可作正式引用）。

## 6. 失敗紀錄
| 日期 | 測試 | 失敗內容 | 處理 |
|---|---|---|---|
| 2026-12-21 | 重整後首次跑 `signed20` | `Cannot find module '@vercel/blob'`：新目錄尚未 `npm ci --prefix app` | 安裝相依後通過；CI 已含此步驟 |
