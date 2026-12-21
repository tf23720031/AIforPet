const fs=require('fs'),C=require('./review_core'),tr=fs.readFileSync('trials36.jsonl','utf8').trim().split('\n').map(x=>JSON.parse(x))
const rows=require('../V6_答案與預測.json').map(({e,r,text},j)=>{
const n=j+1,get=m=>tr.filter(x=>x.id===e.id&&x.mode===m).at(-1),d=get('control'),x=get('extract')
const call=()=>{if(!x?.data?.events)throw Error('missing');return {events:x.data.events.map(a=>({...a,qtyMin:a.qmin,qtyMax:a.qmax,evidence:{quote:a.raw}}))}}
const h=C.reviewInput(text,{modelCall:call})
return {n,e,r,text,d,x,h}})
module.exports={rows,tr}
if(require.main===module)for(const {n,d,h,x,r} of rows){
if(d&&d.start>Number(process.argv[2]||0))console.log(n,d.data?.answer?.split('\n')[0].slice(0,105)||d.status)
if(x&&x.start>Number(process.argv[2]||0))console.log('mix',n,h.headline)}
console.log('last',tr.length,tr.at(-1).start)
