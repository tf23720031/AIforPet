# ARCHITECTURE｜系統架構、資料流與模組關係

## 1. 總覽

```
 使用者（家人們）
   │  LINE App                     │ 瀏覽器                         │ LINE 內 LIFF
   ▼                               ▼                                ▼
 LINE Messaging API ──Webhook──▶ Vercel Function  ◀── fetch ── index.html / family.html / walk.html
 (官方帳號 @600pbdih)           app/api/line.js       /api/line  （x-pet-sync: 1 + Cookie / LIFF id_token）
                                   │   │   │
                 Gemini API ◀──────┘   │   └──────▶ LINE OAuth（Channel Access Token v3、id_token 驗證）
       (語音／包裝熱量，需同意)         ▼
                               Vercel Blob（private，ifMatch 樂觀鎖）
                               個人手帳 / 家庭手帳 / 網站示範 / 運動紀錄 / 連結碼

 網站示範解析：index.html + review31.js ──POST /api/parse（DEMO_CODE）──▶ app/api/parse.js ──▶ Gemini
```

## 2. 模組

| 檔案 | 角色 |
|---|---|
| `app/api/line.js` | 單一 Vercel Function。①LINE Webhook（驗章、事件處理、Flex 卡片回覆）②網站／LIFF 同步 API（`x-pet-sync`）③內嵌規則解析核心 `VERSION 1.0.0`（`parseFeedingText`、`calculateReview`、`reviewHeadline`）④Gemini 語音與包裝辨識 ⑤家庭成員、連結碼、撤回、重複提醒、運動紀錄 |
| `app/api/parse.js` | 網站示範用 Gemini 候選解析，需 `DEMO_CODE` |
| `app/index.html` + `review31.js` + `bench.js` | 網站首頁與示範解析介面 |
| `app/family.html` + `family.js` | 家庭手帳（配對後讀寫） |
| `app/walk.html` + `walk.js` + `walk-init.js` + `activities.js` | 運動計時（網站與 LIFF 共用），GPS 僅前景 |
| `app/*.png` | 圖文選單與卡片圖（正式選單 `diary20.png`） |
| `candidate/core_patch_v3/` | 候選解析核心（`review_core.js` 3.3.2、`feeding_parser.js` 1.4.2），**未被 app 引用** |

## 3. 主要資料流

1. **LINE 記錄餵食**：Webhook → 驗 `x-line-signature` → 依 userId 找個人或家庭手帳 → 解析（規則；必要時 Gemini 候選）→ 重複偵測（30 分鐘相似項）→ 回覆確認卡 → 使用者確認才寫入 Blob。
2. **撤回**：只能撤回自己的最後一筆；寫入用 `ifMatch` etag，避免併發覆蓋。
3. **網站配對**：LINE 產生 5 分鐘一次性碼 → 網站 `connect` → Set-Cookie（24 小時、單裝置）→ `view`／`add`／`undo` 與 LINE 讀寫同一份家庭資料。
4. **LIFF 運動**：`liff.init` → id_token → 後端向 LINE 驗證 → `walkView`／`walkUndo`；家庭保存最新 30 筆；不上傳座標。
5. **語音／照片**：使用者同意 → 送 Gemini → 預覽 → 使用者核對後才寫入；未知或無效值不入帳。

## 4. 資料隔離原則

- 個人手帳、家庭手帳、網站示範各自獨立鍵空間；離開家庭或撤銷後不可再讀。
- 測試全部以 `new Function` 注入模擬 `@vercel/blob` 與 `fetch`，不觸及正式 Blob。

## 5. Repo 與部署關係

- 部署根目錄只有 `app/`。其他目錄（tests、candidate、research、design、docs）不部署。
- 目前 Vercel 專案非 Git 連動；若未來連動，必須設 Root Directory = `app` 且只由 `main` 部署（ADR-006，待持有人決定）。

## 6. 家庭營養對帳候選層 reconcile_v1（未上線）

```
訊息（文字／語音轉字／照片辨識 label）
 → extract.js（規則抽取，附原文位置）
 → [殘留或詞典外食物] hybrid.js → Gemini 抽取候選（逐欄驗證）
 → reconcile.js（事件比對：新增／重複／可能重複／補充／更正／矛盾／撤回／打算／共食分配；狀態三軸；最少追問）
 → [關係不明] hybrid.js → Gemini 關係候選（只附在問題上，不改事件）；兩種呼叫合計 ≤1 次／則、≤1500 字元
 → ledger.js（已確認吃下／熱量未知或待核／估計攝取／份量未知／待確認／矛盾；Asia/Taipei 分日；LINE 文字與網頁共用 view）
```

事件資料：`pet, item{key,brand,noun,unknown?}, feeder, reporters[], feedDate, backfilled, given, served, eatenStated, leftover, ratio, eaten, estimate, eatenBasis, intake, label{…,source,userChecked}, kcal, kcalStatus, status, flags, evidence[{msgId,sender,quote,start,end,role}], relations[], history[]`。
與正式版的關係：目前無任何連接。未來整合點預定在 `app/api/line.js` 寫入家庭手帳之前（盲測通過且持有人核可後另案設計）。

## 7. 候選核心介面（供未來整合）

`reviewInput(text, options)`，`options.pets`（帳號寵物清單）、`options.modelCall`（依賴注入的模型呼叫）；輸出 `renderWeb`／`renderLine` 共用 headline。路由：非餵食→多寵／重述追問→本地正規化→缺欄追問→本地計算；殘留才交模型，每題最多一次。詳見 `candidate/core_patch_v3/README.md`。
