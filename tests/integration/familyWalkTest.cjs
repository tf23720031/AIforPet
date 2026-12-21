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
const api=new Function('require','module',source+';return syncAPI')(p=>p==='@vercel/blob'?mock:require(p),{})
async function web(action,fields={},cookie='',status=200,now=time){
 const req={headers:{'x-pet-sync':'1',origin:'https://three-wheat-86.vercel.app','content-type':'application/json',cookie},body:{action,...fields}}
 let token,result
 const res={setHeader(k,v){if(k==='Set-Cookie')token=v.split(';')[0]},end(v){result=JSON.parse(v)}}
 await api(req,res,'fake',now);assert.equal(res.statusCode,status,action);return {...result,token}
}
const act=async(t,u='A',i=0)=>send(btn(await send(t,u),i),u)
const code=async u=>btn(await act('同步網站',u)).uri.split('#')[1]
const connect=async u=>(await web('connect',{code:await code(u)})).token
;(async()=>{
await web('view',{},'',401)
has(await act('家庭共享'),/已建立/)
const invite=await act('家庭共享')
const url=new URL(new URL(btn(invite).uri).searchParams.get('text').split('\n').at(-1))
has(await send(decodeURIComponent(url.search.slice(1)),'B'),/已加入/)
has(await act('設定乾糧 40克 3750 kcal/kg'),/已更新/)
global.fetch=async(url,{body})=>{
 assert.equal(url,'https://api.line.me/oauth2/v2.1/verify')
 assert.equal(body.get('client_id'),'2013321591')
 const sub=body.get('id_token')
 return Response.json({sub,aud:sub==='wrong'?'wrong':'2013321591',exp:time/1000+200000,iss:'https://access.line.me'})
}
const a=await connect('A'),b=await connect('B')
const token={idToken:'B'},view=()=>web('walkView',token)
await web('walkView',{},'',401)
await web('walkView',{idToken:'wrong'},a,401)
await web('walkView',{idToken:'stranger'},a,403)
const first=await view()
const data={...token,version:first.version,mode:'狗狗快走',min:20,km:2,kg:10,k:123,latitude:42,by:'家長'}
await web('walkAdd',{...data,min:-2},'',422)
await web('walkAdd',data)
await web('walkAdd',data,'',409)
const feed=await web('view',{},a)
assert.equal(feed.rows.length,0)
const w=feed.walks[0]
assert.equal(w.k,22);assert.equal(w.by,'家人1');assert.equal(w.via,'LINE')
assert(!('kg' in w||'latitude' in w))
const av=await web('walkView',{},a)
await web('walkUndo',{version:av.version,id:w.id},a,409)
const body={version:av.version,mode:data.mode,min:20,km:2,kg:10}
assert.equal((await web('walkAdd',body,a)).duplicate.id,w.id)
await web('walkAdd',{...body,confirm:w.id},a)
const last=await view()
assert.equal(last.walks[0].via,'網站')
await web('walkUndo',{...token,version:last.version,id:w.id})
assert.equal((await web('view',{},a)).walks.length,1)
await act('餵過飯了')
assert.equal((await view()).walks.length,1)
const tomorrow=time+86400000
const next=await web('walkView',token,'',200,tomorrow)
assert.equal(next.walks.length,1)
await act('退出家庭','B')
await web('walkView',token,'',403)
await web('walkView',{},b,401)
for(let i=1;i<=31;i++){
 const {version}=await web('walkView',{},a)
 await web('walkAdd',{version,mode:'貓咪玩耍',min:i,km:0,kg:0},a)
}
const history=await web('view',{},a)
assert.equal(history.walks.length,30);assert.equal(history.walks[0].k,null)
assert.equal(history.rows.length,1)
console.log('PASS member auth, LINE to web, web to LINE, stale, undo, duplicate, no coordinates, rollover, revocation, cap, separate feed')
})()
