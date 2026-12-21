# EXPERIMENT｜純規則／純 LLM／混合式 三臂對照實驗規程

目的：用數字回答「Gemini 有沒有讓家庭對帳變得更好」，而不是只展示它會動。

## 1. 公平性規則

| 項目 | 規則 |
|---|---|
| 輸入 | 三臂讀同一份題集檔，檔案 SHA-256 寫進輸出 |
| 輸出格式 | schema 2：`{actions, events[{pet,item,status,intake,qty,kcal}], confirmedKcal, estimatedKcal, confirmedKcalByDate, estimatedKcalByDate, openQuestions, alerts}`（`src/predict.js`、`src/llm_only.js`）。按鈕回答步驟：規則與混合式直接套用，純 LLM 臂寫進對話（「按鈕回答：code = 值」）。照片標示是否經使用者核對，照實寫進提示 |
| 評分 | 同一個 `experiment/score.js` |
| 上下文 | 純 LLM：整段對話加規則說明（不限制）。混合式：每則 ≤1500 字元、≤1 次呼叫。兩者的字元數與呼叫次數都要記錄並一起報告 |
| 模型 | 同一個模型名稱（預設 `gemini-3.5-flash-lite`，與正式版相同），temperature 0 |
| 無效回答 | 格式錯誤、逾時、HTTP 錯誤都記為失敗，**保留在分母**，另外列出有效回答率 |
| 重現 | 真實回傳存在 `live_runs/<日期>_<臂>/replay.json`（已 gitignore）。之後可以用 `--model replay --replay 該檔` 離線重算 |

### 指標（分開報告，不合併成單一分數）

- **主要結論通過數**：已確認熱量、事件狀態、追問、提醒全部正確，而且沒有錯誤入帳。
- **錯誤入帳**：預測為已確認、但預期中沒有的事件（例如重複計算、份量錯了還確認、把估計攝取當成已確認吃下），以及涉及的情境數。
- **熱量**：已確認熱量、估計熱量、有分日時的分日熱量，三者都要對。
- **漏記**：預期已確認、但預測沒有確認的事件。
- **多問**與**漏問**：各自的數量。
- **動作分類**：正確的訊息數 / 總訊息數。
- **模型呼叫次數**與**上下文總字元數**。

判斷「AI 有改善」的門檻（建議，持有人可以調整）：混合式的錯誤入帳**不得多於**純規則；而且至少要滿足以下其中一項：主要結論通過數增加，或多問與漏問合計減少。若純 LLM 的錯誤入帳較多，即使通過數較高，也不能採用。

## 2. L3 真實 API 實測（持有人授權後由持有人執行）

使用已開卷題集時，結果只能說明「模型在這些題目上的行為」，不能當準確率。

```bash
export GEMINI_API_KEY=...   # 只在持有人自己的終端機設定，不寫入任何檔案
```
```bash
node candidate/reconcile_v1/experiment/run.cjs --arm hybrid --model live --authorized --data candidate/reconcile_v1/data/holdout2.json --out live_runs/h2_hybrid.json
```
```bash
node candidate/reconcile_v1/experiment/run.cjs --arm llm --model live --authorized --data candidate/reconcile_v1/data/holdout2.json --out live_runs/h2_llm.json
```
```bash
node candidate/reconcile_v1/experiment/run.cjs --arm rules --data candidate/reconcile_v1/data/holdout2.json --out live_runs/h2_rules.json
```

結果摘要（不含原始回傳）寫入 `docs/TEST_REPORT.md`，並附上日期、模型名稱、題集雜湊與 replay 檔雜湊。

## 3. L4 獨立盲測（多訊息版）

這次的出題規格另外寫在 `BLIND_SPEC.md`，交給**沒有看過本 repo 的出題者**。

1. 出題者交出兩個包：公開包（只有 `id`、`pets`、`messages`）和答案包（`expected`）。兩個包**都不要提交到本 repo**。本 repo 是公開的，提交公開包就等於出題前先曝光。
2. 持有人把公開包放在 repo 外的路徑，執行三臂：`--data /repo外/blind_inputs.json --out /repo外/pred_<arm>.json`。題集沒有 `expected` 時，程式只會輸出預測和 SHA-256。
3. 先把三份預測的 SHA-256 記錄到 `docs/TEST_REPORT.md` 並提交（凍結），之後才打開答案包。
4. 評分：`node candidate/reconcile_v1/experiment/run.cjs --score --pred /repo外/pred_rules.json --key /repo外/blind_key.json`
5. 只把彙總指標與錯誤類型寫回 repo。題目和答案在盲測結束、持有人同意後才可以公開，之後一律視為已開卷。

## 4. 使用者任務實驗（P3，規程草案，**尚未執行**）

目的：檢驗 README「為什麼不直接傳給 GPT」裡的 H1～H5，而不是只比題集分數。**在實驗真的執行、資料由持有人確認之前，任何文件都不得寫出受試人數、完成率、偏好或效益數字。**

### 4.1 三種條件（受試者內設計，順序以拉丁方輪替）

| 條件 | 受試者怎麼做 | 準備 |
|---|---|---|
| A 傳統記錄 App | 自己逐筆輸入每次餵食（品項、克數、時間），可看當日清單 | 用一般筆記或試算表樣板模擬，不使用任何 AI |
| B 直接使用通用 GPT | 把同一批家人訊息（可含包裝照片）貼給通用聊天機器人，自己問到滿意為止 | 不給系統提示，只給任務說明 |
| C 本系統（離線候選） | 依序讀入同一批訊息，回答系統提出的按鈕問題 | 使用 `demo` 介面或文字版 LINE 呈現，**不接正式 LINE、不用正式資料** |

### 4.2 任務素材

- 每位受試者 3 組任務、每組一個家庭一天的合成訊息（3～4 位家人、2 隻寵物、8～12 則），**由沒看過本 repo 的人依 `BLIND_SPEC.md` 撰寫**，三個條件用難度相當、內容不同的組別。
- 每組至少包含：一次兩人重複回報、一次事後補剩食、一次更正、一次只說「倒了」沒說吃完、一次共食、一次補登。
- 標準答案由出題者另存，不給受試者與開發者。

### 4.3 量測（事前寫死，分開報告）

| 指標 | 定義 | 對應假設 |
|---|---|---|
| 帳目正確 | 受試者最後交出的「每隻寵物當天已確認吃下熱量」與答案相符（±0.5 kcal） | H1、H2 |
| 錯誤入帳 | 重複計算、把投放當吃下、採用了錯誤更正的筆數 | H2、H5 |
| 需要補問而未發現 | 答案標為「需要家人確認」卻被當成確定的項目數 | H3 |
| 操作負擔 | 完成時間、輸入字數或點擊數、NASA-TLX 簡式 | H3 |
| 追溯能力 | 事後問「這筆是誰說的、根據哪句話」，能否在 1 分鐘內答出 | H4 |
| 主觀偏好 | 三選一與理由（開放題），只做質性整理 | 全部 |

### 4.4 受試者與倫理

- 招募對象、人數與報酬由持有人決定並記錄；若為學術用途，先確認所屬單位的研究倫理要求。
- 只使用合成訊息，**不蒐集受試者自己寵物或家人的真實資料**；紀錄去識別化，原始資料不提交到本 repo（本 repo 是公開的，見 K-014）。
- 受試者可隨時退出；退出者資料保留在分母並註明。

### 4.5 判讀

- 事前宣告：只有當 C 的錯誤入帳**少於** B 與 A，且操作負擔沒有明顯高於 A，才可以說「本系統在這些任務上較好」。
- 未達成也要照實寫入 `docs/TEST_REPORT.md`，包含失敗的任務與原始紀錄雜湊。
- 樣本小時只報告描述統計與個案，不宣稱統計顯著。
