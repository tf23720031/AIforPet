# QA 驗收

## 失敗與缺值
- 產品熱量 12/12 缺值（status=missing），見 issues.csv I01–I12；停止擴抓條件成立（明示熱量 <3），不以其他市場/處方糧補。
- line_qa LQ02 半份未實跑標 not_run；其餘為 HTML 模擬，非真機/LINE 官方。
- contest 評分/資格/智財未查明，待隊長登入核對。
- 盲測可能污染（已知專案脈絡），不稱完全盲測。

## 重複與孤立 ID
- `python3 scripts/validate.py`：products=12、verified=0、blind=36、errors=[]，退出碼 0。
- product_id 無重複；products.source_id 皆存在於 sources.csv，無孤立 ID。
- lookup.json 無 allowed_for_demo 的非 verified 品項。

## 熱量第二遍驗算
- 可用熱量 0 筆，無換算可驗；腳本已含 kcal/100g×10=kcal/kg 檢查，未來 verified 品項自動驗算。
- 展示設定驗算：40g×3750/1000=150、半份 75、半條肉乾 12.5，合計 162.5，與 line_qa 一致。

## 抽查 5 筆來源定位
1. S00 robots.txt：產品路徑未列禁，人工讀取。
2. S01 幼貓乾糧頁：營養分析與餵食表，未見 kcal/代謝能。
3. S02 F32 頁：同上，guides G01/G02 體態列對照。
4. E01 量杯誤差：-47.83% 至 +152.17%，皇家資助揭露。
5. E02 57.7%：原措辭「減肥空間」，不可稱全國肥胖率。
