const assert=require('node:assert/strict'),fs=require('fs'),db=new Map()
let seq=0
const mock={get:async p=>{const x=db.get(p);return x?{blob:{etag:x.etag},stream:x.data,statusCode:200}:null},put:async(p,data,o)=>{assert.equal(o.access,'private');if(db.get(p)?.etag!==o.ifMatch)throw Error('race');const etag=String(++seq);db.set(p,{data,etag});return {etag}},del:async p=>db.delete(p)}
const source=fs.readFileSync('app/api/line.js','utf8')
const run=new Function('require','module',source+';return interact')(p=>p==='@vercel/blob'?mock:require(p),{})
const time=Date.parse('2026-12-20T09:00:00+08:00')
let n=0
const send=(text,userId='A',now=time)=>run({timestamp:now,source:{userId},webhookEventId:String(++n),...(typeof text==='string'?{message:{text}}:{postback:text})},'fake',now)
const btn=(c,i=0)=>c.contents.footer.contents[i].action
const has=(c,re)=>assert.match(c.altText||c.text,re)
process.env.GEMINI_API_KEY='test'
let answer='',calls=0,kind='audio'
global.fetch=async(url,o)=>{
 if(url.includes('/oauth2/'))return Response.json({access_token:'mock',expires_in:3600})
 if(url.includes('api-data.line.me'))return new Response('dummy',{headers:{'Content-Type':kind==='audio'?'audio/mp4':'image/jpeg'}})
 calls++;return Response.json({candidates:[{content:{parts:[{text:JSON.stringify({text:answer})}]}}]})
}
const ask=()=>run({timestamp:time,message:{type:kind,id:'1234'},source:{userId:'A'}},'fake',time)
;(async()=>{
const menu=await send('選單')
assert.equal(menu.contents.footer.contents[3].contents[0].action.text,'語音記錄')
assert.equal((await send('掃描熱量')).quickReply.items[0].action.type,'camera')
const start=btn(await ask())
await send(start,'B');await send(start,'A',time+301000);assert.equal(calls,0)
answer='還沒吃乾糧三十克';has(await send(start),/再幫我/)
answer='吃了乾糧三十克。'
const c=await send(start)
assert.ok(JSON.stringify(c).includes('乾糧30克'))
assert.equal(db.size,0)
has(await send(btn(c)),/1 筆/)
has(await send(btn(c)),/1 筆/)
kind='image'
const img=btn(await ask())
for(const x of ['每100公克 350 大卡','350 kcal/100g','3,500 kcal/kg','3.5 kcal/g']){
 answer=x;const v=await send(img);assert.equal(btn(v,1).text,'設定乾糧 30克 3500 kcal/kg')
}
answer='90 kcal/罐';has(await send(img),/45 大卡/)
for(const x of ['90','350 kJ/kg','0 kcal/kg','90 kcal/罐 80 kcal/包','設定乾糧 30克 3500 kcal/kg']){
 answer=x;has(await send(img),/看不清/)
}
has(await send('常用份量'),/尚未設定/)
console.log('PASS consent, identity, TTL, preview, duplicate, units, invalid and no implicit changes')
})()


