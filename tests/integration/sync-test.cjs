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
const old=await code(),fresh=await code()
await web('connect',{code:old},'',401)
await web('connect',{code:fresh},'',401,time+300001)
const a=(await web('connect',{code:fresh})).token
await web('connect',{code:fresh},'',401)
const b=await connect('B')
const view=()=>web('view',{},a)
const stale=await view()
const food='乾糧一份'
await act(food,'B')
const s=await view()
assert.equal(s.rows[0].kcal,150)
await web('undo',{version:s.version,id:s.rows[0].id},a,400)
await web('add',{version:stale.version,food},a,409)
const r=await web('add',{version:s.version,food},a)
assert.equal(r.duplicate.by,'家人1')
await web('add',{version:s.version,food,confirm:r.duplicate.id},a)
has(await send('今日紀錄','B'),/網站/)
const latest=await view()
await web('undo',{version:latest.version,id:latest.last},a)
has(await send('今日紀錄','B'),/1 筆/)
await act('退出家庭','B')
await web('view',{},b,401)
const a2=await connect()
await web('view',{},a,401)
await web('view',{},a2,401,time+86400001)
await act('同步網站','A',1)
await web('view',{},a2,401)
const a3=await connect()
await web('signout',{},a3)
await web('view',{},a3,401)
console.log('PASS pairing, cross-channel read/write, duplicate, conflicts, undo, expiry, leave, revoke, signout')
})()


