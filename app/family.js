'use strict'
const el=id=>document.getElementById(id)
const pending=location.hash.slice(1)
history.replaceState(null,'',location.pathname)
let state=null,busy=false
async function api(action,fields={}){
 const res=await fetch('/api/line',{method:'POST',headers:{'content-type':'application/json','x-pet-sync':'1'},body:JSON.stringify({action,...fields}),cache:'no-store',signal:AbortSignal.timeout(14000)})
 if(!res.ok)throw Error(res.status)
 return res.json()
}
function clearBook(){
 state=null;el('connect').hidden=false;el('book').hidden=true;el('logout').hidden=true
 for(const id of ['familyWalks','records','food','prefs','missing','tot','today','stamp'])el(id).replaceChildren()
 el('status').textContent='在 LINE 和網站接續記錄'
}
function show(s){
 state=s
 renderActivities(el('familyWalks'),s.walks||[],s.date)
 el('book').hidden=false;el('connect').hidden=true;el('logout').hidden=false
 el('status').textContent='你是'+s.role+' · 與 LINE 家人共享'
 el('today').textContent=s.date+'  ·  今天共 '+s.rows.length+' 筆'
 const known=s.rows.filter(r=>r.kcal!=null)
 el('tot').textContent=known.length?'已知 '+Number(known.reduce((n,r)=>n+r.kcal,0).toFixed(2))+' 大卡':s.rows.length?'熱量待補':'今天還沒記錄'
 el('missing').textContent=known.length<s.rows.length?'另有 '+(s.rows.length-known.length)+' 筆未計入小計':'只計入已記錄的份量'
 el('prefs').textContent=s.settings
 const food=el('food'),prev=food.value
 food.replaceChildren(...s.foods.map(f=>new Option(f.food+' · '+(f.kcal==null?'只記份量':f.kcal+' 大卡'),f.food)))
 if(s.foods.some(f=>f.food===prev))food.value=prev
 el('stamp').textContent='更新於 '+new Date().toLocaleTimeString('zh-TW')+' · 每 30 秒更新'
 const list=el('records');list.replaceChildren()
 for(const r of [...s.rows].reverse()){
 const div=document.createElement('div'),meta=document.createElement('small'),label=document.createElement('div')
 div.className='entry';meta.textContent=r.time+'  ·  '+r.by+'  ·  '+r.from
 label.textContent=r.food+'  ·  '+(r.kcal==null?'熱量待補':r.kcal+' 大卡')
 div.append(meta,label);list.append(div)
 }
 el('undo').hidden=!s.last
}
async function run(action){
 if(busy)return
 busy=true
 const note=el('notice')
 try{
 if(action==='connect'){
 const code=el('code').value.trim()
 if(!/^[\w-]{28}$/.test(code)){note.textContent='請輸入 LINE 提供的完整連結碼。';return}
 await api(action,{code});el('code').value=''
 }else if(action==='signout'){
 await api(action);clearBook();note.textContent='已登出這台裝置。';return
 }else if(action==='add'||action==='undo'){
 const req={version:state.version}
 if(action==='add')req.food=el('food').value
 else{
 req.id=state.last
 const r=state.rows.find(x=>x.id===req.id)
 if(!confirm('撤回 '+r.time+' 的'+r.food+'？家人也會看到這次變更。'))return
 }
 const result=await api(action,req)
 if(result.duplicate){
 const r=result.duplicate
 if(!confirm(r.time+' '+r.by+' 已記過'+r.food+'。確定是另一次餵食嗎？按取消就不會加記。')){note.textContent='沒有重複記錄。';return}
 await api(action,{...req,confirm:r.id})
 }
 }
 show(await api('view'))
 if(action!=='auto')note.textContent=({add:'已記入 LINE 家庭手帳。',undo:'已撤回這一筆。',connect:'已連結家庭手帳。'})[action]||''
 }catch(e){
 if(e.message==='401'){clearBook();note.textContent=action==='view'?'':'連結已失效或已用過，請在 LINE 重新產生。'}
 else if(e.message==='409'){note.textContent='紀錄有變動，請核對後再操作。';try{show(await api('view'))}catch{clearBook()}}
 else if(e.message==='422')note.textContent='已達今日操作上限。'
 else {clearBook();note.textContent='暫時無法確認結果，請重新整理並核對 LINE 紀錄。'}
 }finally{busy=false}
}
for(const [id,a] of Object.entries({pair:'connect',logout:'signout',refresh:'view',add:'add',undo:'undo'}))el(id).onclick=()=>run(a)
if(pending){clearBook();el('code').value=pending}else run('view')
setInterval(()=>{if(state&&!document.hidden)run('auto')},30000)
document.addEventListener('visibilitychange',()=>{if(!document.hidden&&state)run('auto')})
window.addEventListener('pageshow',e=>{if(e.persisted)run('view')})
