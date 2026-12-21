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
;(async()=>{
 const c=await send('選單'),rows=c.contents.footer.contents
 const uri=rows[2].action.uri
 assert.match(uri,/^https:\/\/liff\.line\.me\/\d+-[\w-]+$/)
 for(const t of ['運動','散步','一起動一動','運動計時'])assert.equal(btn(await send(t)).uri,uri)
 assert.equal(rows[3].contents[1].action.text,'掃描熱量')
 assert.equal(rows[3].contents[0].action.text,'語音記錄')
 assert.equal(db.size,0)
 console.log('PASS LINE walk menu, shortcuts, no writes')
})()
