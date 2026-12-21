# Muse 交付｜牠吃對了嗎？資料蒐集、批次整理與盲測

繁體中文交付。盲測答案不在本包，獨立 `KEY.zip` 由隊長保留，勿給調校 AI。

## 內容
- A 產品：`products.csv`（12 品項）、`guides.csv`、`sources.csv`、`issues.csv`、`lookup.json`
- B 證據：`contest.md`、`evidence.csv`（8 筆）、`slides.md`
- C 盲測題目：`blind/inputs.jsonl`（36 題，僅 id/text）
- D 競品與 QA：`alternatives.csv`（9 方案×8 功能）、`alternatives_summary.md`、`line_qa.csv`（12 腳本）
- 驗收：`summary.md`、`qa.md`、`run_log.csv`、`scripts/validate.py`

## 重跑驗證
```bash
python3 scripts/validate.py
```
需 Python 3，無第三方依賴。退出碼 0 為通過。

## 守則
遵守網站存取規則（robots 先行、每網域並行 1、間隔至少 5 秒、401/403/429 停止、不繞過）；只存事實與來源索引，不複製整頁/圖片/文案；缺值留空不填 0；搜尋摘要僅找連結；授權未明僅內部核驗。
