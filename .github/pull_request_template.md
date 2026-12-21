## 改了什麼

## 分支與任務
- 來源 → 目標：`feature/...` → `develop`
- 任務 ID（docs/TASKS.md）：
- 作者 AI：Claude / Gemini / Codex / 人

## 怎麼測（標明級別：L1 離線模擬 / L2 已開卷回歸 / L3 真實 API / L4 獨立盲測）
- [ ] `npm test`
- [ ] `npm run test:candidate`（動到核心時）
- [ ] `npm run check:syntax` / `npm run check:secrets`

## 對正式服務的影響
- [ ] 不需要部署 / [ ] 需要持有人部署（說明步驟）
- [ ] 未更改 LINE Webhook、LIFF Endpoint、網域、Vercel 專案、正式資料

## 文件更新
- [ ] TASKS / CHANGELOG / TEST_REPORT / KNOWN_ISSUES / DECISIONS（有關者）
