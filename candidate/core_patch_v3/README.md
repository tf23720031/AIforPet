# 《牠吃對了嗎？》V6 解析核心修補版 v3（core_patch_v3）

只改離線核心副本（`feeding_parser.js` 1.4.2、`review_core.js` 3.3.2），未改 LINE／網站／帳號／雲端，未呼叫付費服務，未執行任何 live 腳本。V6 原檔與原始答案保留未動；本包為副本修補。v2 舊結果保留於 `results_v2_舊/`，v1 舊結果保留於 `results_v1_舊/`。

## 一條測試命令

```bash
node tests/run_all_patch.cjs
```

跑 V6 原有 14 套 + `core_patch` 新驗收（36 題、七題正式路由／強制重播／隔離合併、16 題最小對照變體、冪等換序、Web/LINE 一致）+ v2 具名各吃變體 16 題 + v3 逐子句壓力測試/變體 35 項。共 17 套，任一失敗 exit 非零。結果在 `results/`，失敗清單 `results/failures.md`。

## v3：逐子句實吃／打算／取消／更正（8 句壓力測試）

修正 v2 驗收 8 句（已吃與打算混在一句、多寵分食歸屬、更正、剩下沒吃、同款指涉），以結構/詞彙類別判定，不硬編碼題號、姓名或完整句子。預期改碼前凍結於 `tests/variants_v3_expected.json`（8 句 + 多寵帳號對照 + 23 題最小對照變體：換名換數、打算後取消、實吃後打算、更正份量/品項、剩下沒吃兩種問法與明示投放、各半條換品、分食二分之一/四分之三、同款半包/同樣的、可能再給取消、打算全未餵、更正後取消等），`tests/variants_v3.test.cjs` 驗證 total/perPet/status/canWrite/追問類型/情境/Web-LINE 一致/降級標題，結果 `results/variants_v3.json`。合成壓力測試，非盲測。

- **實吃覆蓋打算**：本來要餵兩條、最後只吃一條 → 只算實吃一條，開頭「本來要」不蓋掉後面實吃，被取代打算份量留稽核（`corrections: planned_outcome`）、不列預計。
- **打算不計入**：吃了半罐、剩下半罐打算晚上餵 → 只算半罐，剩下半罐列預計未計入。打算/準備與動詞間可隔時間詞（打算晚上餵、打算明天餵）；可能/或許＋再給餵吃為未確定打算（晚點可能再給一塊 → 實吃照算、預計分列）；可能再給後取消只取消打算、不抹實吃；打算後全取消 → 確認沒有。
- **更正**：更正，是20克 → 取代舊30克（72 kcal），舊值與證據留 `corrections` 稽核；更正品項（是雞肉乾，每條20大卡）取代品名與標示、份量沿用；更正後又確認沒餵 → 確認沒有，稽核保留。
- **剩下沒吃追問**：吃30克、剩下10克沒吃 → 追問30克是投放量或吃下量（`served_or_eaten_unknown`），列情境（投放→實吃20克=72；吃下→108），`canWrite=false`，標題待確認不標當天合計。明示投放（碗裡放了40克、吃剩10克）才相減。
- **同一單位分給兩隻**：A吃了半條、B吃了剩下半條 → 各10共20，`perPetBreakdown` 分寵、`scope=shared_split`、`pets` 與證據位置保留；分食分數（分食一罐90、A三分之一、其他B吃完）→ A30/B60。單寵帳號（未傳 `options.pets` 或未涵蓋）先問 `record_target` 阻止寫入單寵，多寵帳號涵蓋才 `ready`。分配不明不均分、不指派不明個體。各自獨立份量維持原行為。
- **同款繼承**：又餵半條同款/一塊同樣的 → 繼承前項品名與單位熱量與寵物，不把同款當未知項；需單一同單位先行詞。
- **降級標題**：模型不可用/降級/待確認時 headline 不標「當天合計」，改已知小計/待確認措辭；`renderWeb`/`renderLine` 共用同一 headline。

結果：8 句全數符合期待（逐句 total/perPet/status/canWrite 見 `results/variants_v3.json`）；36 題維持 36/36 主要結論、退步 0、錯誤可寫 0（已開卷回歸集）；全部 17 套通過。模型路由仍待線上測試。

## v2：具名「A 和 B 各吃」範圍修正

複驗發現「小黃和小白各吃乾糧30克，包裝3500 kcal/kg」舊版只算 105 且允許確認（漏一隻、未分寵）。以結構判定修正，不用姓名白名單（`conjunctionScope`：連接詞主詞＋動詞範圍）：

- **A和B各吃**：主詞是進食者，份量為每隻份量。每隻 30 克 × 3.5 = 105 kcal，兩隻合計 210，`perPetBreakdown` 分寵列（小黃 105、小白 105），事件 `scope=each`、`pets=[...]`、`petEvidences` 保留原文位置。
- **單寵帳號記錄對象**：`options.pets` 為帳號寵物清單。未提供或未涵蓋全部具名寵物時，`status=needs_confirmation`、`canWrite=false`，追問 `record_target`「要記錄到哪一隻？」，不可把兩隻合計直接寫入單寵；清單涵蓋全部具名寵物（多寵帳號）才 `ready`。帳號清單已明示但敘述主詞不在清單內（A吃了、B沒吃而帳號只有 B）同樣先問記錄對象。
- **A和B合吃**（對照）：全體份量、分配未知，只列全體合計（30 克合吃 = 105，不乘二、不平分），`perPet=null`，追問 `allocation_unknown`，不可寫入。即使未寫「不知道各吃多少」亦然。
- **哥哥和阿姨各餵**（對照）：主詞是餵食者，不把寵物乘二。各餵一塊（每塊 12）分列兩筆餵食者事件、合計 24；各餵了一次但每次份量未明示時，次是場合不是份量，追問 `feeder_portion_unknown`、不假定一塊、不可寫入。通用稱謂（叔叔和姑姑各餵一條）同樣成立，非姓名白名單。
- **A吃了，B沒吃**（對照）：只計 A（105），B 列 `negatedPets` 未計入、不列分寵列。
- 時間主詞（小寶早晚各吃）與數量片語（兩隻狗各吃）維持原行為，不誤判具名多寵。

新變體預期於改碼前凍結於 `tests/variants_each_expected.json`（16 題），`tests/variants_each.test.cjs` 驗證 status/canWrite/合計/全體/分寵列/餵食者/未吃寵物/追問類型/Web-LINE 一致，結果 `results/variants_each.json`。v1 舊結果保留於 `results_v1_舊/`，`diff_patch_v1_to_v2.patch` 為 v1→v2 差異（原 `diff_v6_to_patch.patch` 保留）。

## P0 先決定什麼可以算

- 子句時態：計畫／還沒吃列 planned 不計入已吃；後續吃完覆蓋計畫；最終否定（後來沒餵）覆蓋計畫，模型候選強制注入也拒絕（`tense_negated_not_eaten`）。合併前後各檢查一次（postMergeResidual）。
- 欄位證據：人名／品名／份量／時間／單位熱量保留原文位置；缺姓名不補造（who=null），寵物名不能變食物（`pet_as_item`），餵食者與寵物分開（`pet`/`petEvidence`）。
- 多寵：共食分配未知只列全體不均分；各吃同時驗證每隻與全體（`scope=each`、`perPetBreakdown`）；未能唯一對應一隻禁止寫入單寵。
- 合併建副本：核對引句位置／食物／單位／時間／餵食人／寵物／事件相容；同一證據只計一次（證據鍵去重，換序重送不重計）；優先補齊或替換對應未知，不默默覆蓋已確認數量（衝突呈現問人）；不同時間或「另外」子句不按名稱去重；多個先行詞保留情境問人（`antecedent_ambiguous`），單一明確先行詞才繼承品名並保存兩段證據。
- 候選欄位驗證：有限正數、量詞、單位基準、包重、吃下比例、上下限；每份熱量與本次總量分清（半包總量標示只乘一次）；程式重算明細／小計／情境／未計入／追問／status／canWrite；衝突、未知分配、額外份量缺漏、降級疑點不得直接寫入；ready 仍需本人確認（confirmation_card_only）。
- 不合格候選逐筆拒絕留原因；模型無回應／429／503／超時／格式錯誤／引句不存在保留本地項目明示未解，不把未知填零，不無限重試。

## P1 路由順序

1. 非餵食／全句未餵／已取消 → 本地結束（`non_feeding_or_cancelled`）
2. 多寵分配不明／多人重述 → 本地追問（`multi_pet_or_duplicate_ask`）
3. 未歸屬數量／人物、複合品名殘片、未知食物子句 → 先本地正規化（中文數字、公克、包裝標示、量詞前置、品牌前綴、複合品名合併、省略指涉），仍有殘留才交模型（`residual_reference`／`compound_overlap`，每題最多一次）；無模型降級，ready 也攔截
4. 資訊明確缺失 → 只問缺欄位（`missing_info_ask`）
5. 算式證據完整 → 本地計算（`complete_local`／`normalized_local`）

audit 記錄路由理由、待解子句、殘留掃描、候選來源、採納／拒絕／衝突／移除碎片、變更前後小計；不記錄金鑰或真實聊天。

## 結果（已開卷回歸集，不得宣稱獨立準確率）

36 題合成回歸集：舊本地 18/36、舊混合 19/36；修補後正式路由 36/36 主要結論通過，新增正確 17 題（6,9,10,11,12,15,20,21,22,23,24,28,29,30,33,35,36），退步 0、仍錯 0、錯誤可寫 0、漏觸發 0、不必要呼叫 0。正式路由未觸發模型（本地正規化結案或本地追問）；七題舊抽取候選強制重播全達標（#5 45、#6 已吃 0、#15 30、#22 90、#29 已知 90+單一未知、#30 130、#36 120+羊奶未知），隔離合併亦通過，證明合併本身而非本地掩蓋。

`residual_reference`／`compound_overlap` 模型路由僅以 mock 與舊候選強制重播驗證，無新線上抽取紀錄，**待線上測試**，不可冒充實測。

## 檔案

- `feeding_parser.js`、`review_core.js`：新版兩 JS（輸出相容 reviewInput／renderWeb／renderLine；核心同步入口不吞 Promise，模型依賴注入）
- `diff_v6_to_patch.patch`：與 V6 原檔差異（保留）；`diff_patch_v1_to_v2.patch`：v1→v2 差異（保留）；`diff_patch_v2_to_v3.patch`：v2→v3 差異
- `tests/`：原 14 套 + `core_patch.test.cjs` + `variants_each.test.cjs` + `variants_v3.test.cjs` + `data36.json` + `variants_expected.json` + `variants_each_expected.json` + `variants_v3_expected.json`（預期先凍結）+ `run_all_patch.cjs`
- `results/`：各套結果（含 `variants_each.json`、`variants_v3.json`）、`results_v2_舊/`：v2 舊結果保留、`results_v1_舊/`：v1 舊結果保留、`core_patch.json`（分列新增正確／退步／仍錯／錯誤可寫／漏觸發／不必要呼叫／模型無資料／格式拒絕／事件重複／熱量差異）、`failures.md`
- `holdout4_預期凍結.json`、`holdout5_預期凍結.json`：原測試相依，保留

不得依題號、寵物名或完整句子硬編碼：修正皆為通用機制（品牌前綴數量、相鄰複合品名、容器複合品名、省略指涉、多寵各吃、時態覆蓋、殘留掃描、證據合併）。
