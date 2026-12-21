const fs=require('fs'),{rows,tr}=require('./inspect36.cjs')
const local=[1,2,3,4,7,8,13,14,16,17,18,19,25,26,27,31,32,34]
const g=[1,3,4,5,7,8,10,11,12,15,16,18,19,23,25,27,28,29,30,33,34]
const h=[...local,5]
const ok=x=>x?.status===200
const all=rows.filter(x=>ok(x.d)&&(x.r.route!=='fallback'||ok(x.x)))
const stats=a=>[local,g,h].map(b=>a.filter(x=>b.includes(x.n)).length+'/'+a.length).join('|')
const perf=m=>{const v=tr.filter(x=>ok(x)&&x.mode===m).map(x=>x.ms).sort((a,b)=>a-b);return [v.length,(v[Math.floor(v.length/2)]+v[Math.floor((v.length-1)/2)])/2000]}
const md=['# 《牠吃對了嗎？》36 題三方對照實驗','',fs.readFileSync('notes36.md','utf8'),'','## 同題比較','', '|組別|V6 本地|Gemini 直答|V6 混合|','|---|---:|---:|---:|','|三組均有結果|'+stats(all)+'|',...Array.from(new Set(rows.map(x=>x.e.category))).map(c=>'|'+c+'|'+stats(all.filter(x=>x.e.category===c))+'|'),'','## 取得結果的範圍','',
'本地 '+stats(rows).split('|')[0]+'。直答成功 '+perf('control')[0]+'/36，抽取成功 '+perf('extract')[0]+'/7。共送出 '+tr.length+' 次 HTTP，含 '+tr.filter(x=>!ok(x)).length+' 次失敗。成功請求的端到端中位數，直答 '+perf('control')[1]+' 秒、抽取 '+perf('extract')[1]+' 秒。未計入節流等待。','',
'V6 原始預測與輸入已先封存。沿用正式站 /api/parse，模型 '+[...new Set(tr.filter(ok).map(x=>x.data.model))].join('、')+'。僅送合成原文，無答案。混合組依 V6 路由，29 題沿用本地，7 題需要抽取。映射 qmin、qmax 和 raw 後重新執行原版核心。相對每題呼叫一次，預定減少 80.6% 的模型呼叫，不等於同等成本降幅。','',
'控制組為正式站既有單寵提示、350 字文字回答，抽取組為 JSON。兩組提示及格式不同，多寵題有任務範圍差異。這是既有流程比較。題目由知道專案背景的 Muse 合成，評分者已看過答案，未經第二人複核。每題取一個有效回覆，不能推論一般飼主使用成效。','',fs.readFileSync('rubric36.md','utf8'),'','## 逐題結果','', '按答案檔順序列出。✓ 通過，× 未通過，— 無有效結果。直答欄節錄首行，按全文評分。','','|題|原始輸入|預期依據|本地|直答|混合|本地輸出|直答摘要|混合輸出或路由|','|---|---|---|---|---|---|---|---|---|']
const mark=(a,n)=>a.includes(n)?'✓':'×'
for(const {n,e,r,d,x,h:hy} of rows){
const needed=r.route==='fallback'
md.push('|'+[n,rows[n-1].text,e.rationale,mark(local,n),ok(d)?mark(g,n):'—',needed&&!ok(x)?'—':mark(h,n),r.headline,ok(d)?d.data.answer.split('\n')[0]:d?.status||'待測',needed?ok(x)?hy.headline:'未取得抽取':'同本地'].map(s=>String(s).replaceAll('|','／').replaceAll('*','')).join('|')+'|')}
fs.writeFileSync('../Gemini36_三方對照.md',md.join('\n'))
fs.writeFileSync('details36.json',JSON.stringify(rows.map(z=>({...z, ...(!ok(z.x)&&z.r.route==='fallback'?{h:null}:{})})),null,2))
console.log(stats(all),perf('control'),perf('extract'))


