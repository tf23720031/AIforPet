# EXPERIMENT｜純規則／純 LLM／混合式 三臂對照實驗規程

目的：用數字回答「Gemini 有沒有讓家庭對帳變得更好」，而不是只展示它會動。

## 1. 公平性規則

| 項目 | 規則 |
|---|---|
| 輸入 | 三臂讀同一份題集檔，檔案 SHA-256 寫進輸出 |
| 輸出格式 | 統一為 `{actions, events, confirmedKcal, openQuestions, alerts}`（`src/predict.js`、`src/llm_only.js`） |
| 評分 | 同一個 `experiment/score.js` |
| 上下文 | 純 LLM：整段對話加規則說明（不限制）。混合式：每則 ≤1500 字元、≤1 次呼叫。兩者的字元數與呼叫次數都要記錄並一起報告 |
| 模型 | 同一個模型名稱（預設 `gemini-3.5-flash-lite`，與正式版相同），temperature 0 |
| 無效回答 | 格式錯誤、逾時、HTTP 錯誤都記為失敗，**保留在分母**，另外列出有效回答率 |
| 重現 | 真實回傳存在 `live_runs/<日期>_<臂>/replay.json`（已 gitignore）。之後可以用 `--model replay --replay 該檔` 離線重算 |

### 指標（分開報告，不合併成單一分數）

- **主要結論通過數**：已確認熱量、事件狀態、追問、提醒全部正確，而且沒有錯誤入帳。
- **錯誤入帳**：預測為已確認、但預期中沒有的事件（例如重複計算、份量錯了還確認），以及涉及的情境數。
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
