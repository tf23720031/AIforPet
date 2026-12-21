# 《牠吃對了嗎？》01 UI 可點雛形

離線雙擊 `index.html` 即可使用，無 CDN、無外部請求、不用安裝。資料只存瀏覽器 `petDemo8` key；瀏覽器禁止儲存時提示本次暫存。

這是 HTML 模擬，不是 LINE 官方畫面，未經真人或 LINE 官方驗證。只模擬一個帳號一隻狗，不顯示「已通知全家」。虛構展示資料（乾糧一份 40g、3750 kcal/kg＝150 大卡；雞肉乾 25/條；小餅乾 12/塊）不是推薦份量。

## 操作
底部四格：餵過飯了／給了零食／今天吃了啥／我按錯了。已設定平常一份兩次點按完成（餵過飯了→平常一份），無須打字拍照輸數字。

## 介面與資料層
`dispatch(action,payload)`，action：meal、snack、today、undo、record、same、another、unsure、revoke、home。紀錄欄位 id、time（毫秒）、food、qty、unit、kcal、void。每次操作可帶獨立 opId 防連點重複。卡片有效 10 分鐘，跨台灣午夜舊卡不可寫入。五分鐘內同品項先問同一次／又餵了一次／不確定。

展示設定（聊天框外折疊）：切換有無設定、模擬儲存失敗、清空展示資料。無設定 kcal=null 只記份量描述，不自行換算。儲存失敗提示「還沒記好，先看看今天的紀錄」，不假成功。

## 轉 LINE 對應
- 底部四格 → Rich Menu（四區）
- 問答卡／成功卡／今天清單／撤回卡 → Flex Message（bubble＋button action）
- dispatch action → postback data（action=meal 等）
- 小狗插圖為內嵌 SVG 佔位，保留替換位置

## 預覽
`preview.html` 為首屏與成功卡靜態預覽（HTML 內嵌說明），實際互動以 index.html 為準。
