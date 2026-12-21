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

### 2026-12-21｜reconcile_v1 家庭營養對帳候選（Claude，分支 feature/ai-core，Node v22）
執行：`node candidate/reconcile_v1/tests/run_all.cjs`、`node candidate/reconcile_v1/experiment/run.cjs --arm <rules|hybrid|llm> --data <題集>`

| 題集 | 寫成時間 | 首次執行 | v0.3.0 | 級別 |
|---|---|---|---|---|
| dev_scenarios（32 情境／63 則） | 引擎前凍結（commit 7e9c4ee） | v0.1.0：31/32，錯誤入帳 1（R11 吃下量被記成餵食量） | 32/32，錯誤入帳 0，動作 63/63 | L2 已開卷 |
| holdout_paraphrase（20／34） | v0.1.0 後凍結（3c73bab），程式 6366eec | **12/20，錯誤入帳 5，漏記 5，動作 27/34** | 20/20，錯誤入帳 0 | 首跑：同作者保留集；之後 L2 |
| holdout2（16／27） | v0.2.0 後凍結（19eb572），程式 ebbe5a7 | **9/16，錯誤入帳 2，漏記 3，動作 21/27** | 16/16，錯誤入帳 0 | 首跑：同作者保留集；之後 L2 |

- 三臂：純規則（上表）；混合式無模型時與純規則相同，需要模型的訊息數首跑 7/34、2/27，v0.3.0 共 3/124；**純 LLM 臂未執行**（無真實模型回應）；**混合式真實模型未執行**。
- L1 單元測試 23/23：手帳不變量（待確認不入合計、未知不當零、證據位置）、按鈕回答四種、mock 模型路由（不需要不呼叫、≤1 次、≤1500 字元、拒絕捏造引句與數字、錯誤降級）、純 LLM 格式檢查、無金鑰拒絕。
- 原始輸出：`candidate/reconcile_v1/results/`（`*_first_run.json` 為首跑）。
- **不得引用為準確率**；尚無獨立盲測。

### 2026-12-21｜reconcile_v1 0.4.0（P0 安全修正＋P1 關係候選；Claude，feature/ai-core，Node v22）
順序：先提交凍結的 `p0_safety.json`（20 情境）與三份舊題集的 schema 2 遷移（commit 6cf41f4），再寫 0.4.0 程式（27c4e8c、b037eda）。

| 題集（schema 2） | 0.4.0 首跑（未調整，`results/*_rules_first_run_v0.4.0.json`） | 修正後 v0.4.0 | 動作分類 | 級別 |
|---|---|---|---|---|
| p0_safety（20／36，含按鈕回答） | 20/20，錯誤入帳 0 | 20/20，錯誤入帳 0 | 30/30 | L2（同作者，寫碼前凍結） |
| dev_scenarios（32／63） | 31/32，錯誤入帳 1（R22） | 32/32，錯誤入帳 0 | 63/63 | L2 已開卷 |
| holdout_paraphrase（20／34） | 20/20，錯誤入帳 0 | 20/20，錯誤入帳 0 | 33/34 | L2 已開卷 |
| holdout2（16／27） | 14/16，錯誤入帳 2（K10、K16） | 16/16，錯誤入帳 0 | 27/27 | L2 已開卷 |

- 首跑失敗原因：R22 為程式錯誤（新增的「罐」單位推品項規則放錯位置，把同一次餵食拆成兩筆）→ 修正程式。K10、K16 為**遷移判定錯誤**（「給…吃了」「無動詞紀錄」被判為已確認吃下，與凍結的 P08 矛盾）→ 改預期為估計攝取，題目內記 `migration_fix`。這是看過結果後改預期，照實揭露。
- 混合式（無模型，`*_hybrid_nomodel_v0.4.0.json`）：帳目結果與純規則相同；160 則訊息中 127 則本地處理、7 則需要抽取模型、20 則因關係不明需要關係模型。**純 LLM 臂與真實 Gemini 未執行。**
- L1 單元測試 38/38（`tests/run_all.cjs`）：新增 P0-1～P0-9 不變量（估計攝取、不可能值不可放行、照片核對、同人重送、分配總量守恆、詞典外食物、模型候選五項驗證、Asia/Taipei 補登與跨午夜、分區不混算）與 P1 四項（只附建議不改事件、拒絕補造數字與營養、觸發時機與共用額度、錯誤降級）。既有 6 項依新語意改寫（「餵」不再等於吃下），原意保留。
- **不得引用為準確率**；尚無獨立盲測，也沒有使用者研究。

### 2026-12-21｜reconcile_v1 0.4.0 L3 真實 Gemini 實測（Claude，feature/ai-core @ 27612ac，Node v22.23.5，Linux）
持有人授權（T-013）。模型 `gemini-3.5-flash-lite`（temperature 0，免費方案），呼叫端 `src/gemini.js` 原樣使用。四份題集皆**已開卷**，結果只說明「模型在這些題目上的行為」，**不是準確率**。

| 題集（SHA-256 前 12 碼） | 臂 | 主要結論通過 | 有效回答 | 錯誤入帳（情境） | 漏記 | 熱量對 | 狀態對 | 多問／漏問 | 動作分類 | 模型呼叫（有效回應） | 上下文字元 |
|---|---|---|---|---|---|---|---|---|---|---|---|
| holdout2（82f4350e155c） | 規則 | 16/16 | 16 | 0 | 0 | 16 | 16 | 0／0 | 27/27 | 0 | 0 |
| | 混合式 | 16/16 | 16 | 0 | 0 | 16 | 16 | 0／0 | 27/27 | 3（3） | 2062 |
| | 純 LLM | 7/16 | 10 | 1（1） | 10 | 9 | 8 | 2／8 | 13/27 | 16（10） | 18334 |
| holdout_paraphrase（ef305dcb7d37） | 規則 | 20/20 | 20 | 0 | 0 | 20 | 20 | 0／0 | 33/34 | 0 | 0 |
| | 混合式 | 20/20 | 20 | 0 | 0 | 20 | 20 | 0／0 | 33/34 | 6（2） | 3160 |
| | 純 LLM | 5/20 | 11 | 4（4） | 12 | 8 | 6 | 6／11 | 15/34 | 20（11） | 20196 |
| dev_scenarios（2d9aeac9ca80） | 規則 | 32/32 | 32 | 0 | 0 | 32 | 32 | 0／0 | 63/63 | 0 | 0 |
| | 混合式 | 32/32 | 32 | 0 | 0 | 32 | 32 | 0／0 | 63/63 | 8（6） | 5987 |
| | 純 LLM | 8/32 | 18 | 5（4） | 19 | 13 | 13 | 8／17 | 28/63 | 32（18） | 33304 |
| p0_safety（2521f4148e4a） | 規則 | 20/20 | 20 | 0 | 0 | 20 | 20 | 0／0 | 30/30 | 0 | 0 |
| | 混合式 | **19/20** | 20 | **1（1）** | 1 | 20 | 19 | 0／1 | 30/30 | 10（3） | 6270 |
| | 純 LLM | 7/20 | 13 | 7（5） | 11 | 7 | 9 | 2／8 | 17/30 | 20（13） | 23969 |

- 表中「模型呼叫」為 `summary.modelCalls`（嘗試次數）；括號內為取得有效回應的次數（= replay 檔筆數）。純 LLM 有效回答合計 52/88，混合式有效模型回應 14/27。
- **無效回答一律留在分母**（EXPERIMENT §1）。純 LLM 的 36 個無效回答：HTTP 503（模型過載）34、HTTP 429 1、逾時（20 秒）1。混合式的模型錯誤依設計降級為本地處理（路由 `model_error`／`relation_model_error`），帳目不受影響。
- **判讀（§1 門檻）**：混合式在 p0_safety 的錯誤入帳（1）多於純規則（0），且四份題集的通過數與多問＋漏問皆未改善 → **未達「AI 有改善」門檻**。純 LLM 錯誤入帳合計 17（14 個情境），即使只看有效回答也遠多於純規則，依規程不能採用。
- **混合式錯誤入帳**：P15（詞典外食物「我給小橘吃了20克地瓜」＋按鈕確認）。模型候選經合併（路由 `model_merged`）後把 `intake` 從 `estimated` 改成 `confirmed`；純規則判為估計攝取，與凍結預期及 P08 一致。記為 K-024，**未修改程式**。
- **純 LLM 失敗案例（有效回答但答錯）**：holdout2 K01、K09（錯誤入帳）、K13；holdout_paraphrase H02、H06、H07、H15（皆錯誤入帳）、H10、H19；dev_scenarios R02、R03（錯誤入帳）、R04、R05、R07、R08、R17、R25、R26（錯誤入帳）、R31；p0_safety P07、P08、P10、P11、P12（錯誤入帳）、P16。其餘失敗皆為無效回答（HTTP 錯誤或逾時）。
- **首輪（未計入上表，照實揭露）**：同日先以無節流方式跑過一次，免費方案每分鐘 15 次請求的上限造成大量 HTTP 429（純 LLM 有效回答僅 9＋2＋1＋0／88；混合式 27 次模型呼叫中 24 次錯誤）。首輪仍保存在 `live_runs/run1/`。第二輪（上表）以 repo 外的 `--require` 前置腳本把每個 Gemini 請求間隔拉到 ≥4.5 秒，**只控制送出節奏，不重試、不改回應**；程式與題集未改動。首輪的純 LLM 錯誤入帳：holdout2 4（3 情境），其餘題集因幾乎沒有有效回答而為 0。
- 原始回傳只存在 `live_runs/`（已 gitignore，未提交）。replay 檔與輸出檔 SHA-256：

| 檔案 | SHA-256 |
|---|---|
| holdout2_hybrid_replay.json | 7daf07d23b584df22829a1842875135b08ff1652de47e76808e39d11afdfa1c4 |
| holdout2_llm_replay.json | eaa59d40d462fb880dea4790b5cf5f957e53a650306710967a0c58739ee772fc |
| holdout_paraphrase_hybrid_replay.json | 9b042dcb949e3689779fa83632bfdc30459bdc97345a912d122bae3dcd2c67c7 |
| holdout_paraphrase_llm_replay.json | b9699af92e53fd111281c8f4416c542934f6bb722eb97dd9b3a9583b6e3372f6 |
| dev_scenarios_hybrid_replay.json | 1865bac8a6d5fb8d5dda576bc8893f4787d33707780d39fa181fb013cfcd9c9e |
| dev_scenarios_llm_replay.json | 35cc7050672840a3a54a5cff6b46d0a326c2686ad852e4c7939a5abda3cdcd70 |
| p0_safety_hybrid_replay.json | 8f942eb19d8c6d25ed96bde5572e28d71d841be0db2364f89b4a22a1a6f6d897 |
| p0_safety_llm_replay.json | 5361dfcc86032241d1db865b5a9e7ea41f051fe545aeb6bb3a264a5b736e6384 |
| holdout2_hybrid.json／_llm.json | cd5e694da9b51ad5b071c036f1759695cc3e87792fda26e41fa92f7748511afc／ad5b200ded497abd5842b305c7b7513ae63fe19514c18a58fc811d825673e8ef |
| holdout_paraphrase_hybrid.json／_llm.json | 5b1166587bae3ab5337eb21c2921b5a18ab642640544ef0bc9b509fe39f2a5f4／02d48b33ae0ff86aa3da86d047a92dcf959f75f926c61dc731a42818535101aa |
| dev_scenarios_hybrid.json／_llm.json | b9f1bbd4416371236a6b193468032b31c79260d6f5a0e0f35113d18a9004d288／28e010ed20d9b8298d9edd98f6f5c531b060701634d6bcc05301d1fa4ea50137 |
| p0_safety_hybrid.json／_llm.json | f9a24b8ed12c70a416d967d6f784a740569a09b042d53e2304603a73ad850618／e02b06eba21537b8209864a787223161012a5244960fafcef665a2791c8499e8 |

- 注意：重播（`--model replay`）只能重算取得有效回應的部分；當時是 HTTP 錯誤的請求在 replay 檔中沒有紀錄，重播時會變成 `replay_miss`。
- 金鑰只以環境變數傳給程式，未寫入任何追蹤中的檔案。

### 2026-12-21｜reconcile_v1 0.4.1 K-024 修正（Claude，feature/ai-core，Node v22.23.5）
- 原因：模型把「我給小橘吃了20克地瓜」標成 `role: eaten`；舊驗證只檢查引句含「吃」。規則（`extract.js`）對「給／餵…吃」判為 given（估計攝取），與 P08 一致。
- 修正：`hybrid.js` 的 `eaten` 角色改用與規則相同的判斷（引句中某個子句有「吃」且沒有「餵／給」），不合格整筆拒絕，保留規則的詞典外提及。
- 先寫失敗測試再修：L1 新增「K-024 模型候選不得提高攝取確定度」，修正前 38/39（該項失敗）、修正後 **39/39**。
- 以 L3 實測的 replay 檔離線重算混合式（`--model replay`，未呼叫 API）：

| 題集 | 0.4.0 真實 API | 0.4.1 replay 重算 |
|---|---|---|
| holdout2 | 16/16，錯誤入帳 0 | 16/16，錯誤入帳 0 |
| holdout_paraphrase | 20/20，錯誤入帳 0 | 20/20，錯誤入帳 0 |
| dev_scenarios | 32/32，錯誤入帳 0 | 32/32，錯誤入帳 0 |
| p0_safety | 19/20，錯誤入帳 1（P15） | **20/20，錯誤入帳 0** |

- 重算的限制：replay 只含當時取得有效回應的請求；當時 HTTP 錯誤或因狀態改變而提示不同的請求會記為 `replay_miss` 並降級為本地處理。p0_safety 路由：`model_merged` 2 → 0（P14「媽媽又給小黑吃了10克南瓜」同樣被拒，該題仍通過）。這**不等於**用 0.4.1 重新呼叫真實 API。
- 其他檢查：`npm run test:candidate` 17 套通過、`npm test` 8/8（先 `npm run setup`）、`check:syntax` 63 units、`check:secrets` 通過。

## 6. 失敗紀錄
| 日期 | 測試 | 失敗內容 | 處理 |
|---|---|---|---|
| 2026-12-21 | reconcile_v1 dev 首跑 | R11：「吃了30克」被存成餵食量，與後續剩食相減而錯誤確認 | 0.1.0 內修正（角色 eaten 不存為 given） |
| 2026-12-21 | reconcile_v1 holdout_paraphrase 首跑 | 8 題失敗：一公斤標示、句尾補述餵食者、其實只有、沒吃完≠吃完（錯誤入帳）、中文分數（錯誤入帳）、A和B各吃、就是…那次、省略品項轉述（錯誤入帳） | 0.2.0 以通用機制修正，題集轉已開卷 |
| 2026-12-21 | reconcile_v1 holdout2 首跑 | 7 題失敗：整罐、轉述無份量、更正對象（錯誤入帳）、同子句多品項、非餵食品項提及、共食分配代碼、「X說她有餵」（錯誤入帳） | 0.3.0 修正，題集轉已開卷 |
| 2026-12-21 | reconcile_v1 0.4.0 首跑 dev | R22：「我開了月亮罐給小黑，牠吃了半罐」被拆成兩筆（份量未知＋可能重複），錯誤入帳 1 | 「罐」推品項移到同則補述判斷之後 |
| 2026-12-21 | reconcile_v1 0.4.0 首跑 holdout2 | K10、K16 預期把「給…吃了」判為已確認吃下（遷移錯誤），程式判估計 | 更正預期（`migration_fix`），與 P08 一致 |
| 2026-12-21 | reconcile_v1 0.4.0 單元測試首跑 | 6/23 失敗：5 項依舊語意（餵＝吃下、quantity_unknown 狀態），1 項詞典外食物的規則提及擋住模型候選 | 測試改為新語意；混合式允許合格候選取代詞典外提及 |
| 2026-12-21 | 重整後首次跑 `signed20` | `Cannot find module '@vercel/blob'`：新目錄尚未 `npm ci --prefix app` | 安裝相依後通過；CI 已含此步驟 |
| 2026-12-21 | reconcile_v1 L3 實測首輪（無節流） | 免費方案每分鐘 15 次上限造成大量 HTTP 429，純 LLM 有效回答 12/88 | 保留於 `live_runs/run1/`；第二輪加請求間隔 ≥4.5 秒（不重試）重跑 |
| 2026-12-21 | reconcile_v1 L3 實測 p0_safety 混合式 | P15 模型候選合併後把估計攝取改成已確認，錯誤入帳 1（純規則 0） | 記為 K-024，未修改程式 |
| 2026-12-21 | reconcile_v1 L3 實測純 LLM | 四份題集通過 27/88，錯誤入帳 17（14 情境），無效回答 36（多為 HTTP 503） | 照實記錄；依 EXPERIMENT §1 不採用 |
| 2026-12-21 | reconcile_v1 0.4.1 單元測試（修正前） | 新增的 K-024 測試失敗（模型 eaten 候選被接受，攝取變成已確認） | 修正 `hybrid.js` 後 39/39 |
