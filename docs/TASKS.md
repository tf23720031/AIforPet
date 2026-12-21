# TASKS｜任務看板

狀態：`待辦` → `進行中`（認領後立刻提交）→ `待驗收`（附 PR）→ `已完成`。
欄位：ID｜任務｜分支｜負責｜狀態｜備註／PR

## 進行中
| ID | 任務 | 分支 | 負責 | 狀態 | 備註 |
|---|---|---|---|---|---|
| T-013 | reconcile_v1 L3 真實 Gemini 實測（混合式、純 LLM，四份已開卷題集），結果寫 TEST_REPORT | feature/ai-core | Claude | 待驗收 | 持有人 2026-12-21 授權；`candidate/reconcile_v1/EXPERIMENT.md` §2；模型 gemini-3.5-flash-lite。2026-12-21 預檢：Google 回 400 `API_KEY_INVALID`（金鑰經代理注入、主機與標頭設定正確），依指示停止，四份題集**未執行**；持有人更新金鑰後第二次預檢（同日，新 session）：`generateContent` 與 `models` 列表皆回 HTTP 400 `INVALID_ARGUMENT`／`API_KEY_INVALID`（代理有注入金鑰：不帶標頭也回 INVALID 而非缺金鑰；環境設定主機 generativelanguage.googleapis.com、標頭 x-goog-api-key 正確），依指示停止，四份題集仍**未執行**。可能原因：新金鑰值本身無效／限制，或代理尚未套用更新值；待持有人確認。第三次預檢（新 session）仍失敗：2026-12-21 `generateContent`（gemini-3.5-flash-lite）與 `models` 列表皆回 HTTP 400 `INVALID_ARGUMENT`／`API_KEY_INVALID`；環境網路密鑰仍為主機 generativelanguage.googleapis.com、標頭 x-goog-api-key，四份題集**未執行**，未改用其他模型。由於新 session 也失敗，問題應在金鑰值本身（建議持有人在 Google AI Studio 確認金鑰有效、已啟用 Generative Language API、無 IP／referrer 限制，並重新貼上完整值）。前三次失敗後，持有人在對話中直接提供金鑰，同日完成四份題集的混合式與純 LLM 臂（結果見 TEST_REPORT；混合式 p0_safety 錯誤入帳 1 → K-024；免費方案限速 → K-025）；PR https://github.com/tf23720031/AIforPet/pull/1 |
| T-022 | 修 K-024：混合式模型候選把「給／餵…吃」標成 eaten，合併後提高攝取確定度（L3 實測 p0_safety P15） | feature/ai-core | Claude | 待驗收 | 持有人 2026-12-21 指示修正；0.4.1，replay 重算 p0_safety 混合式 20/20；PR https://github.com/tf23720031/AIforPet/pull/1 |

## 待辦
| ID | 任務 | 分支 | 負責 | 狀態 | 備註 |
|---|---|---|---|---|---|
| T-020 | reconcile_v1 P2（待 P0/P1 驗證後）：家庭照護記憶、已核對產品與量具資料庫、餵食前中後流程、長輩友善語音一步確認、照護交接摘要、完整度分析與就醫前摘要 | feature/ai-core | 未認領 | 待辦 | 先完成 T-013、T-014 |
| T-021 | P3 使用者任務實驗（傳統 App／直接 GPT／本系統），依 `candidate/reconcile_v1/EXPERIMENT.md` §4 | — | 持有人 | 待辦 | 需招募與倫理確認；不得預寫結果 |
| T-001 | GitHub 分支保護：`main`、`develop` 需 PR + CI 通過；`main` 需持有人核可 | — | 持有人 | 待辦 | GitHub Settings → Branches |
| T-002 | 真人雙帳號實測（家庭共享、撤回、重複提醒、網站配對），結果記 TEST_REPORT | feature/database | 持有人 + Claude | 待辦 | 不得把真人資料放進 repo |
| T-003 | 手機錄音與包裝照片辨識實測 | feature/ai-core | 持有人 + Gemini | 待辦 | 需同意流程 |
| T-004 | 戶外 GPS 運動實測 | feature/line-ui | 持有人 + Codex | 待辦 | |
| T-005 | 補齊 v3 16 題逐題 JSON，或在授權下重跑 | feature/ai-core | Codex | 待辦 | 目前只有摘要 8/16 |
| T-006 | 候選核心 v4（任務 A，`01_Core_v4.md`） | feature/ai-core | Gemini | 待辦 | 新資料夾 `candidate/core_v4/` |
| T-007 | 48 題獨立盲測出題（任務 B，`02_Muse_Blind.md`） | — | 隔離出題者 | 待辦 | **答案不進 repo** |
| T-008 | 決定是否把 Vercel 連到 Git（ADR-006） | — | 持有人 | 待辦 | |
| T-009 | 營養紀錄分析需求與資料格式草案 | feature/analytics | Gemini + Claude | 待辦 | |
| T-014 | reconcile_v1 多訊息獨立盲測 40 段（隔離出題者），公開包與答案包都不進 repo | — | 隔離出題者＋持有人 | 待辦 | `candidate/reconcile_v1/BLIND_SPEC.md` |
| T-015 | 盲測通過後：reconcile 與正式版整合設計（LINE 呈現、Blob 格式、按鈕回答） | feature/line-ui、feature/database | 待定 | 待辦 | 需持有人核可，不得自行整合 |
| T-016 | 評估 core_patch_v3 單句解析在跨訊息句型的漏判（K-016）是否需在 v4 修正 | feature/ai-core | Gemini | 待辦 | |
| T-010 | 研究候選測試會改寫 `candidate/*/results` 隨機 ID 的問題，讓結果可重現 | feature/ai-core | Claude | 待辦 | 見 KNOWN_ISSUES K-008 |

## 待驗收
| ID | 任務 | 分支 | 負責 | 狀態 | 備註 |
|---|---|---|---|---|---|
| T-017 | reconcile_v1 0.4 P0：攝取量與投放量分離、數值防護、照片未核對不入確認、重複需佐證、共食分配與總量守恆、詞典外食物、模型候選驗證強化、Asia/Taipei 日期與補登、狀態分軸 | feature/ai-core | Claude | 待驗收 | [PR #1](https://github.com/tf23720031/AIforPet/pull/1) |
| T-018 | reconcile_v1 0.4 P1：模型提出跨訊息事件關聯候選（ID、關係、證據、缺失資訊、建議追問），依歧義觸發、受限上下文，模型不得改帳 | feature/ai-core | Claude | 待驗收 | [PR #1](https://github.com/tf23720031/AIforPet/pull/1) |
| T-019 | 「為什麼不直接傳給 GPT」價值主張與 P3 使用者任務對照實驗規程（不含任何虛構結果） | feature/ai-core | Claude | 待驗收 | [PR #1](https://github.com/tf23720031/AIforPet/pull/1) |
| T-011 | 家庭營養對帳候選核心 reconcile_v1 0.3.0（離線） | feature/ai-core | Claude | 待驗收 | PR https://github.com/tf23720031/AIforPet/pull/1 ；見 `candidate/reconcile_v1/README.md` |
| T-012 | 三臂對照實驗工具與離線結果（純規則已跑；純 LLM、混合式真實模型未執行） | feature/ai-core | Claude | 待驗收 | PR https://github.com/tf23720031/AIforPet/pull/1 |

## 已完成
| ID | 任務 | 分支 | 負責 | 完成日 | 備註 |
|---|---|---|---|---|---|
| T-000 | 建立 repo、目錄結構、分支、共用記憶、CI | main | Claude | 2026-12-21 | `fa722ae`；CI 6/6 success |
