const fs=require('fs'),rows=require('./rows.json'),extra=require('./extra.json')
const t=fs.readFileSync('new.jsonl','utf8').trim().split('\n').map(JSON.parse)
const good=t.filter(x=>x.status===200&&x.data?.answer)
const local=[1,2,3,4,7,8,13,14,16,17,18,19,25,26,27,31,32,34],old=[...local,5]
const g=require('./scores.json')
const ok=rows.filter(r=>g.includes(r.n))
if(new Set(g).size!==g.length||ok.some(r=>!good.some(x=>x.id===r.e.id)))throw Error('scores')
const get=n=>good.find(x=>x.id===rows[n-1].e.id)?.data.answer
const missing=rows.filter(x=>!get(x.n)).map(x=>x.n)
let md=`# 《牠吃對了嗎？》核心 v2 驗收與 Gemini 36 題重測

**建議保留現行正式版，先修「已吃與打算混在一句」再換核心。** 原題回歸全部通過，但新例「小橘吃了半罐月亮罐，每罐90大卡，剩下半罐打算晚上餵。」應只算 45，v2 卻算 90，沒有追問、沒有呼叫模型，且 canWrite 為 true。這是寫入資格判斷錯誤，實驗沒有寫入任何家庭手帳。

## 三方對照

|方法|上次主要結論通過|本次主要結論通過|本次模型使用|
|---|---:|---:|---|
|本地解析|18/36|36/36|無|
|正式路由混合解析|19/36|36/36|0 題觸發，輸出與本地相同|
|Gemini 直接回答|21/36|${g.length}/36|${good.length} 題取得新回答|

- 以原題 ID 和全文核對 36 題，沿用舊版逐題編號與 rubric36.md。正式站 /api/parse 的 control 模式回傳 ${[...new Set(good.map(x=>x.data.model))].join('、')}。共 ${t.length} 次請求，其中 ${t.filter(x=>x.status===429).length} 次限流。未取得有效答案的題號為 ${missing.join('、')||'無'}。沒有用歷史答案補空缺。
- ${fs.readFileSync('rubric36.md','utf8').trim()} 由本次助理依原規則判讀，沒有第二位盲評者。原題已用於修補，結果只能說明回歸測試表現。單次模型輸出有波動，兩次分差不代表模型能力趨勢。
- v2 本地比 V6 多通過 18 題，混合多通過 17 題，無退步。路由分布為本地正規化 21 題、未餵或取消 3 題、多寵或重複 5 題、缺資料 7 題。兩條路徑同分，未觀察到 AI 額外增益。36 題中 21 題具備寫入資格，36 題資格均與原答案一致，仍需使用者確認。
- 原先觸發的第 5、6、15、22、29、30、36 題另以舊候選強制重播，依序得到 45、0、30、90、90 加濕糧未知、130、120 加羊奶未知。第 29 題仍有一筆候選格式遭拒，核對時應保留未知項。這組只檢查合併流程，沒有重新抽取。

## 新增壓力測試

以下 8 句為本次設計，獨立列出。離線測試有觸發的題目以模型不可用處理，顯示降級輸出，不計入三方分數。

|輸入|期待|實際首句|觸發模型|可寫入|
|---|---|---|---|---|
${extra.map(x=>'|'+[x.text,x.expected,x.r.headline,x.called?'是':'否',x.r.canWrite?'是':'否'].join('|')+'|').join('\n')}

### 兩個漏觸發點

- 第一句走 non_feeding_or_cancelled，開頭的「本來要」蓋掉後面「最後只吃一條」。
- 第二句走 complete_local，事件引證分別是「小橘吃了半罐月亮罐，」和「剩下半罐打算晚上餵。」。兩段都算入已吃，代表只檢查份量與算式完整性仍不夠。

### 修正與發布條件

1. 逐子句判斷實吃、打算、取消與更正。第一句要保留最後吃下的一條，第二句須排除留待晚上的半罐。無法確定時先追問，阻止寫入。
2. 多寵分配須保留個體歸屬。第六句雖算對總量，仍須核對小黑與小橘分別為 30、60。模型無法回應時，避免把待確認的數值標成當天合計。
3. 修正後回跑原題及新例，再以未參與修補的家庭口語句盲測。發布前至少確認上述錯誤不會再被標為可寫入，並分開報告模型新增正確、改錯與未觸發題數。

## Gemini 判讀例子

第 2 題沿用前測嚴格口徑，合計仍寫 180，未明列已吃為零或排除計入。第 5 題雖算出 45，卻聲稱另含未知項目。第 21 題列出兩犬均分的 45，原句未確認分配。第 23 題雖無單隻答案，但明列兩貓總和 216，符合群體判準。第 30 題雖算到 130，卻又把同一份半包濕糧列為未知。第 3 題遇限流，重試未取得 HTTP 回覆。第 6 題兩次 HTTP 502。排除缺答後，直答在有效回答中通過 18/34。同樣只取這 34 題，v2 兩組皆為 34/34。第 25 題表格有肉乾 20，但已知小計明列未知，依主結論判未過。

## 逐題核對

單位為 kcal。點開下方對照內容可查出題原文和本輪回答。

|題|V6 本地|V6 混合|v2 本地與混合共同輸出|本輪 Gemini|
|---:|---|---|---|---|
${rows.map(({n,h})=>'|'+[n,local.includes(n)?'通過':'未過',old.includes(n)?'通過':'未過',h.headline,g.includes(n)?'通過':get(n)?'未過':'缺答'].join('|')+'|').join('\n')}

${rows.map(({n,e,text})=>'<details><summary>第 '+n+' 題 · '+text+'</summary>\n\n原答案依據 · '+e.rationale+'\n\n'+(get(n)||'未取得回覆')+'\n\n</details>').join('\n\n')}
`
fs.writeFileSync('../../outputs/Gemini36_v2_驗收.md',md)
console.log(g.length,good.length,missing)
