'use strict'
function renderActivities(target,walks,date){
 const today=walks.filter(x=>x.date===date)
 const header=document.createElement('p')
 header.textContent='今天已登記 '+today.length+' 筆，合計 '+Number(today.reduce((n,r)=>n+r.min,0).toFixed(2))+' 分鐘'
 target.replaceChildren(header)
 for(const w of walks){
  const row=document.createElement('article'),meta=document.createElement('small'),text=document.createElement('div')
  row.className='entry'
  meta.textContent=w.date+' '+w.time+' · '+w.by+' · '+w.via
  text.textContent=w.mode+' · '+w.min+' 分鐘'+(w.km?' · '+w.km+' 公里':'')+(w.k===null?'':' · 約 '+w.k+' 大卡')
  row.append(meta,text);target.append(row)
 }
}
if(document.getElementById('shareWalk')){
 const by=id=>document.getElementById(id)
 let state=null,locked=false
 const info=t=>by('walkNote').textContent=t
 function show(data){
  state=data
  by('walkOwner').textContent=data?'你是'+data.role+' · 家庭成員都能查看':'尚未連上家庭'
  by('shareWalk').hidden=!data;by('pairWalk').hidden=!!data
  by('removeWalk').hidden=!data?.walks.some(w=>w.by===data.role)
  if(data)renderActivities(by('sharedList'),data.walks,data.date)
  else by('sharedList').replaceChildren()
 }
 async function request(action,fields={}){
  const identity=await Promise.race([window.walkIdentity,new Promise((_,reject)=>setTimeout(()=>reject(Error('line')),10000))])
  if(identity.idToken==='')throw Error('line')
  const r=await fetch('/api/line',{method:'POST',headers:{'x-pet-sync':'1','content-type':'application/json'},body:JSON.stringify({action,...identity,...fields}),cache:'no-store',signal:AbortSignal.timeout(14000)})
  if(!r.ok)throw Error(String(r.status))
  return r.json()
 }
 async function update(op){
  if(locked){if(op!=='view')info('正在更新，請稍後再點一次。');return}
  locked=true
  const controls=['shareWalk','removeWalk','reloadWalk','save','start','mins','dist','kg','mode'].map(by).filter(e=>!e.disabled)
  if(op!=='view')controls.forEach(e=>e.disabled=true)
  try{
   if(op==='add'){
    if(!state||by('edit').hidden)return
    const mode=by('mode').value,min=+by('mins').value,km=+by('dist').value,kg=mode==='狗狗快走'?+by('kg').value:0
    if(!(min>0&&min<=1440&&km>=0&&km<=200&&kg>=0&&kg<=150)||by('dist').validity.badInput||by('kg').validity.badInput)return alert('請核對運動分鐘數、公里數與體重。')
    if(!confirm('以「'+state.role+'」分享給家人？\n'+mode+' · '+min+' 分鐘'+(km?' · '+km+' 公里':'')+'\n記為今天的運動。不含定位座標。'))return
    const body={mode,min,km,kg,version:state.version}
    const out=await request('walkAdd',body)
    if(out.duplicate){
     const d=out.duplicate
     if(!confirm(d.by+' 在 '+d.time+' 記過相同運動。確定是另一次嗎？'))return
     await request('walkAdd',{...body,confirm:d.id})
    }
    document.dispatchEvent(new Event('walkShared'))
    by('notice').textContent='已分享至家庭運動紀錄'
    info('已分享，家人可在網站查看。')
   }else if(op==='undo'){
    const last=state?.walks.find(x=>x.by===state.role)
    if(!last||!confirm('撤回 '+last.date+' '+last.time+' 的'+last.mode+'？家人也會看見變更。'))return
    await request('walkUndo',{id:last.id,version:state.version});info('已撤回。')
   }else if(op==='manual')info('')
   show(await request('walkView'))
   if(op==='view')info('')
  }catch(e){
   if(e.message==='409'){
    info('手帳已更新，請比對最新紀錄再操作。')
    try{show(await request('walkView'))}catch{show(null)}
   }else{
    show(null)
    info(({401:'請在 LINE 選「同步網站」綁定，或重新從 LINE 開啟運動手帳。',403:'請先在 LINE「我的家庭」建立或加入家庭。',line:'請重新從 LINE 開啟運動手帳。'})[e.message]||'暫時無法確認同步結果，請更新後核對。')
   }
  }finally{
   controls.forEach(e=>e.disabled=false);locked=false
  }
 }
 by('shareWalk').onclick=()=>update('add')
 by('reloadWalk').onclick=()=>update('manual')
 by('removeWalk').onclick=()=>update('undo')
 update('view')
 setInterval(()=>{if(!document.hidden&&state)update('view')},30000)
 document.addEventListener('visibilitychange',()=>{if(!document.hidden)update('view')})
 window.addEventListener('pageshow',e=>{if(e.persisted)update('view')})
}
