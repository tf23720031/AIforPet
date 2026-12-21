# D 競品與 LINE QA 摘要

- alternatives.csv：9 方案（6 競品 PetCal/PawBuddy AI/PetKira/RC計算器/SMART RECO/PETLIBRO智慧餵食器 + 3 低成本替代 量杯刻度/共享試算表/通用聊天AI）× 8 功能 = 72 列。verdict 僅 yes/no/unknown/not_applicable，未查到標 unknown 不猜。來源依 2026-12-20 既有彙編官方頁查核（source_id 對應彙編第4節來源清單），PETLIBRO 依第三方整理原廠規格，低成本替代為通用評估已註明。
- line_qa.csv：12 腳本，expected 依 01_UI 原型邏輯（乾糧一份150、半份75、半條12.5），actual 為 HTML 模擬結果（Node DOM stub，非真機/LINE官方），LQ02 半份未實跑標 not_run。

## 三個最接近替代與本案仍輸的地方
1. PetKira/PetCal：家庭共享、多寵、零食預算、獸醫報告已具備且成熟，本案輸在產品完整度與上架狀態；本案差異僅 LINE 入口、繁中、長輩零打字、未知保留與主動追問（競品公開頁未見，非斷定沒有）。
2. PETLIBRO 智慧餵食器：自動出餐加日誌真正免輸入，本案仍需家人點按；本案贏在零食/手餵/共食紀錄與未知處理，輸在自動化。
3. 通用聊天 AI：理解口語強、零安裝，本案輸在自由敘述理解；本案贏在持久帳本、程式加總、撤回與確認流程。

勿寫全球首創。
