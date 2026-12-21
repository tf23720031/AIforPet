# BLIND_SPEC｜多訊息家庭對帳獨立盲測出題規格

只交給出題者。不要附本 repo、解析核心、現有題集或任何測試結果。全部使用自行撰寫的虛構台灣家庭對話，並標示為合成資料。

## 出題
- 共 40 段對話，每段 1–4 則訊息，訊息來自 1–3 位家人；寵物 1–2 隻，名字自訂。
- 下列 8 類各 5 段：
  1. 新增
  2. 重複回報（同一人重送或轉述）
  3. 可能重複（無法判斷）
  4. 補充（熱量、份量、剩食、比例）
  5. 更正（份量、品項、對象）
  6. 矛盾
  7. 打算與撤回
  8. 非餵食與干擾（閒聊、體重、購物）
- 至少 12 段要追問、至少 12 段可以直接確認。至少 6 段包含語音轉字的停頓或省略，至少 3 段包含包裝照片辨識結果（`label` 物件）。
- 品牌與熱量標示一律虛構。不要隱含密度，也不要把未知當成零。
- 不要使用「更正」「同一次」「重複」這類提示詞超過 3 次，以免變成考關鍵字。

## 檔案
- 公開包 `blind_inputs.json`：`{"scenarios":[{"id","pets","messages":[{"id","sender","ts","text","source?","label?"}]}]}`。順序要打亂，id 隨機，不能透露類別。
- 答案包 `blind_key.json`：每段的 `expected` 包含 `actions`（每則訊息的動作陣列）、`events`（`pet`、`item`、`status`；已確認者另附 `eaten{value,unit}` 與 `kcal`）、`confirmedKcal`、`openQuestions`、`alerts`，再加一欄 `rationale`。
- 動作、狀態、追問代碼、品項代碼只能從下列清單中選：
  - 動作：new、duplicate、possible_duplicate、supplement、correction、conflict、retraction、planned、answer、label_info
  - 狀態：confirmed、pending、conflict、quantity_unknown
  - 追問代碼：possible_duplicate、conflict、served_or_eaten、target_ambiguous、pet_unknown、allocation_unknown、quantity_unknown、label_basis、label_unknown
  - 品項代碼：dry、can、jerky、puree、freeze_dried、treat、meat、milk、other
- 提供 manifest，記錄兩包的 SHA-256、題數、日期與覆核狀態，不含答案。

## 覆核
- 請第二人獨立覆核。若沒有第二人，請註明「單人自檢」，不要虛構覆核。
- 若出題者曾看過本專案任何題目，請註明接觸範圍。
