# 牠吃對了嗎？（AIforPet）

家庭共同記錄寵物餵食的 LINE Bot + 網站。家人在 LINE 按按鈕或說一句話就能記錄，系統計算熱量、提醒 30 分鐘內可能重複餵食，網站與 LIFF 讀寫同一本家庭手帳。

> 🐾 **正式版：** `2.3-family-walk`（交接 commit `f70150b`），原樣放在 `app/`。
> 🧪 **候選 AI 核心：** `candidate/core_patch_v3`（未上線，不得部署）。
> 🤖 **多 AI 協作：** 開工前一定先讀 [`AGENTS.md`](AGENTS.md)。

## 線上服務（請勿更改設定）

| 服務 | 位置 |
|---|---|
| 網站 | https://three-wheat-86.vercel.app/ |
| 家庭手帳 | https://three-wheat-86.vercel.app/family.html |
| 運動頁 | https://three-wheat-86.vercel.app/walk.html |
| 運動手帳 LIFF | https://liff.line.me/2013321591-5JaSlUGA |
| LINE 官方帳號 | `@600pbdih`（傳「選單」開主卡片、傳「運動」進 LIFF） |

## 功能

- LINE 大按鈕記錄餵食、邀請家人、查看當日、撤回自己最後一筆、30 分鐘相似項目提醒
- 個人手帳、家庭手帳、網站示範資料完全分開
- 語音與包裝熱量掃描（使用者同意後才送 Gemini，辨識後需核對）
- 網站 5 分鐘一次性碼配對（單裝置、24 小時）；LIFF 以 OpenID 由後端向 LINE 驗證
- 運動計時：本機或家庭保存（家庭保留最新 30 筆），不上傳座標，快走不抵扣飲食熱量

## 技術架構

Vercel Functions（`app/api/line.js`、`app/api/parse.js`）＋ 私有 Vercel Blob ＋ LINE Messaging API / LINE Login（LIFF）＋ Gemini（`gemini-3.5-flash-lite`）。前端為純 HTML/JS，無建置步驟。詳見 [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md)。

## 快速開始（本機測試，不需任何金鑰）

需要 Node.js 22 以上。

```bash
npm run setup          # 安裝 app/ 相依（npm ci）
npm test               # 正式版 8 支離線整合測試
npm run test:candidate # 候選核心 17 套回歸
npm run check:syntax
npm run check:secrets
```

所有測試都用模擬的 LINE、Blob 與 Gemini，**不會**連到正式服務。只開 HTML 無法執行後端功能。

## 部署（只有專案持有人可以執行）

部署根目錄是 `app/`。正式站環境變數 `LINE_CHANNEL_SECRET`、`GEMINI_API_KEY`、`DEMO_CODE` 只設定在 Vercel（名稱見 `.env.example`）。Vercel 目前未連動此 repo（見 `docs/DECISIONS.md` ADR-006）。換站前務必檢查程式內固定網域、官方帳號、頻道 ID、LIFF ID、Webhook、LIFF Endpoint 與圖文選單。

## 目錄結構

```
AIforPet/
├── AGENTS.md / CLAUDE.md / GEMINI.md   多 AI 共同規範與各自分工
├── README.md
├── package.json        只有 npm scripts，無相依
├── .env.example        環境變數名稱（值留空）
├── .github/
│   ├── workflows/ci.yml           PR 自動測試
│   └── pull_request_template.md
├── app/                正式部署版本（= 交接包 work/site，f70150b）
│   ├── api/line.js     LINE Webhook + 同步 API + 解析核心 1.0.0 + 媒體辨識
│   ├── api/parse.js    網站示範 Gemini 解析
│   ├── index.html, review31.js, bench.js       網站
│   ├── family.html, family.js                  家庭手帳
│   ├── walk.html, walk.js, walk-init.js, activities.js   運動 / LIFF
│   └── *.png           圖文選單（diary20.png）與卡片圖
├── candidate/core_patch_v3/   候選解析核心 3.3.2（未上線）＋ 17 套測試與歷次結果
├── tests/
│   ├── run_production.cjs     正式版測試執行器（可依類別）
│   └── integration/           8 支離線整合測試
├── scripts/            check-syntax.cjs、check-secrets.cjs
├── tools/draw20.ps1    圖文選單繪製腳本
├── design/             01_UI_prototype 早期雛形、02_Art 美術原稿
├── research/           歷史實驗、提案、參考資料（唯讀封存，均已開卷）
│   ├── experiments/V6, v2
│   ├── proposals/      原 outputs/（含 01_Core_v4.md、02_Muse_Blind.md 規格）
│   └── reference/muse8
└── docs/
    ├── PROJECT_MEMORY.md   共用長期記憶（唯一事實來源）
    ├── ARCHITECTURE.md  ROADMAP.md  TASKS.md  DECISIONS.md
    ├── CHANGELOG.md  KNOWN_ISSUES.md  TEST_REPORT.md
    └── handover/       原交接包說明、交接時測試結果、SHA-256 清單
```

## 分支

`main`（正式穩定）← `develop`（整合）← `feature/ai-core`、`feature/line-ui`、`feature/database`、`feature/analytics`。規則見 [`AGENTS.md`](AGENTS.md) §2。

## 測試誠信

歷史 36 題、holdout、variants 都是**已開卷回歸**，不是準確率。目前沒有任何獨立盲測結果。分級與流程見 [`docs/TEST_REPORT.md`](docs/TEST_REPORT.md)。
