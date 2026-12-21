# KNOWN_ISSUES｜已知錯誤、限制與待驗證

| ID | 類型 | 說明 | 影響 | 狀態 |
|---|---|---|---|---|
| K-001 | 待驗證 | 真人雙帳號（家庭共享、撤回、網站配對）尚未實機測試，目前只有模擬測試 | 家庭功能 | 待實測（T-002） |
| K-002 | 待驗證 | 手機錄音與包裝照片辨識尚未完整實測；辨識後需人工核對 | 語音／照片 | 待實測（T-003） |
| K-003 | 待驗證 | 戶外 GPS 運動未實測 | 運動 | 待實測（T-004） |
| K-004 | 限制 | Gemini 36 題重測只通過 18/36，2 題無有效回答；且題目已開卷 | 模型路由可靠度 | 已知 |
| K-005 | 資料缺口 | v3 16 題 8/16（錯誤可寫入 #2、#4、#5、#13）只有對話摘要，無逐題 JSON | 無法重現 | 待補（T-005） |
| K-006 | 限制 | 候選核心 `residual_reference`／`compound_overlap` 模型路由只以 mock 與舊候選重播驗證 | 候選核心 | 待線上測試 |
| K-007 | 限制 | 沒有任何獨立盲測結果；所有成績都是已開卷回歸或實測 | 對外宣稱 | 待 T-007 |
| K-008 | 測試 | `candidate/core_patch_v3/tests` 執行時會改寫 `results/*.json`（事件 ID 為隨機值），本機跑完會出現 Git 差異；結論不變 | 開發體驗 | 本機跑完可 `git checkout -- candidate/core_patch_v3/results`（T-010） |
| K-009 | 限制 | `research/experiments/*` 內歷史腳本（如 `live36.cjs`）依賴當時工作目錄與 API 設定，CI 不執行；`live36.cjs` 會呼叫真實 Gemini | 歷史重現 | 封存 |
| K-010 | 架構 | `app/api/line.js` 約 84 KB 單檔，承擔 Webhook、同步 API、解析、媒體；暫不重構 | 維護性 | 見 ROADMAP P4 |
| K-011 | 部署 | Vercel 非 Git 連動，repo `main` 與線上可能逐漸不一致；需持有人每次部署後在 CHANGELOG 記錄 | 版本一致性 | ADR-006 |
| K-012 | 安全設定 | 尚未啟用 GitHub 分支保護（需持有人在 GitHub 設定；公開 repo 可免費使用分支保護） | 流程 | T-001 |
| K-014 | 公開性 | Repo 由持有人建立為**公開**（原需求為 Private）。任何人可讀取全部程式、研究文件與已開卷題集；因此盲測公開包也不能放進本 repo，否則出題前就已曝光。改回 Private：GitHub Settings → Danger Zone → Change visibility | 安全／盲測 | 持有人決定 |
| K-015 | 格式 | `app/` 部分檔案為 CRLF／LF 混合行尾（交接包原樣），線上版為 LF；內容相同。暫不轉換，避免無功能差異的大範圍改動 | 差異比對 | 已知 |
| K-013 | 文件 | `research/proposals` 內部分早期規格已被正式版取代，引用前請對照 `docs/PROJECT_MEMORY.md` | 研究資料 | 已知 |
