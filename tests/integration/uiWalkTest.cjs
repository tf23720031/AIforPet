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

const vm=require('vm')
function client(line){
 const nodes={},events={},local=new Map(),html=fs.readFileSync('app/walk.html','utf8')
 function elem(){return {value:'',hidden:false,validity:{},children:[],append(...items){this.children.push(...items)},replaceChildren(...items){this.children=items}}}
 for(const [,id] of html.matchAll(/id="(\w+)"/g))nodes[id]=elem()
 const context={document:{getElementById:id=>nodes[id],createElement:elem,addEventListener:(k,h)=>events[k]=h,dispatchEvent:e=>events[e.type]()},window:{walkIdentity:Promise.resolve(line?token:{}),addEventListener(){}},localStorage:{getItem:k=>local.get(k),setItem:(k,v)=>local.set(k,v)},performance:{now:()=>0},setInterval(){},setTimeout(){},confirm:()=>true,AbortSignal,Event,fetch:async(path,o)=>{
 const body=JSON.parse(o.body)
 assert.equal(path,'/api/line')
 return Response.json(await web(body.action,body,line?'':a))
 }}
 for(const f of ['walk.js','activities.js'])vm.runInNewContext(fs.readFileSync('app/'+f,'utf8'),context)
 return nodes
}
const mobile=client(true),desk=client(false)
await new Promise(r=>setImmediate(r))
assert.equal(mobile.shareWalk.hidden,false)
mobile.mode.value='狗狗快走';mobile.kg.value='10';mobile.mins.value='20';mobile.dist.value='2'
await mobile.shareWalk.onclick()
await desk.reloadWalk.onclick()
assert.match(desk.sharedList.children[1].children[1].textContent,/22 大卡/)
assert.equal(desk.removeWalk.hidden,true)
assert.equal(mobile.mins.value,'')
await mobile.removeWalk.onclick()
await desk.reloadWalk.onclick()
assert.equal(desk.sharedList.children.length,1)
console.log('PASS UI to API with simulated LINE member and family browser, share and revoke')
})()
