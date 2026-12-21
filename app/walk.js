'use strict'
function kcal(mode,w,km,min){
 if(mode!=='狗狗快走'||!(w>0&&w<=150&&km>0&&min>0)||min/km<9.999999||min/km>10.500001)return null
 return Math.round(11*w*km)/10
}
function meters(a,b){
 const rad=Math.PI/180,lat=a.latitude*rad,l=b.latitude*rad
 return 12742000*Math.asin(Math.min(1,Math.sqrt(Math.sin((l-lat)/2)**2+Math.cos(lat)*Math.cos(l)*Math.sin((a.longitude-b.longitude)*rad/2)**2)))
}
if(typeof module!=='undefined')module.exports={kcal,meters}
else{
 const $=id=>document.getElementById(id),key='petWalk1'
 let elapsed=0,begin=null,watch=null,prev=null,distance=0,active=false,serial=0
 const say=t=>$('notice').textContent=t
 function tick(){
 const sec=Math.floor((elapsed+(begin===null?0:performance.now()-begin))/1000)
 $('clock').textContent=[Math.floor(sec/3600),Math.floor(sec/60)%60,sec%60].map(n=>String(n).padStart(2,'0')).join(':')
 }
 function locate(){
 const ticket=++serial
 const failed=()=>{if(ticket===serial){prev=null;say('定位未取得，計時繼續。結束時請核對距離。')}}
 if(!navigator.geolocation)return failed()
 say('正在等候定位，計時已開始')
 try{watch=navigator.geolocation.watchPosition(p=>{
 if(ticket!==serial||begin===null)return
 const c=p.coords
 if(!(c.accuracy<=25)){say('定位較弱，這個點不計距離');prev=null;return}
 const point={latitude:c.latitude,longitude:c.longitude,accuracy:c.accuracy,time:p.timestamp}
 if(prev){
 const dt=(point.time-prev.time)/1000,m=meters(prev,point)
 if(dt<=0)return
 if(dt<=45&&m<Math.max(6,point.accuracy,prev.accuracy))return
 if(dt<=45&&m/dt<=4.5)distance+=m
 }
 prev=point
 $('km').textContent=(distance/1000).toFixed(3)+' 公里'
 say('定位中，停下休息可按暫停')
 },failed,{enableHighAccuracy:true,maximumAge:0,timeout:15000})}catch{failed()}
 }
 function pause(){
 if(begin===null)return
 elapsed+=performance.now()-begin;begin=null;serial++;prev=null
 if(watch!==null){navigator.geolocation.clearWatch(watch);watch=null}
 $('start').textContent='繼續';say('已暫停');tick()
 }
 $('start').onclick=()=>{
 if(begin!==null)return pause()
 if(!active){
 if(($('mins').value||$('dist').value)&&!confirm('開始新的計時會取代還沒儲存的時間和距離，確定嗎？'))return
 active=true;elapsed=distance=0;$('km').textContent=$('gps').checked?'等候定位':'僅計時'
 $('edit').hidden=true;$('end').hidden=false;$('gps').disabled=$('mode').disabled=true
 }
 begin=performance.now();tick();$('start').textContent='暫停';say('計時中')
 if($('gps').checked)locate()
 }
 $('end').onclick=()=>{
 pause();active=false;$('edit').hidden=false;$('end').hidden=true;$('gps').disabled=$('mode').disabled=false
 $('mins').value=+(elapsed/60000).toFixed(3);$('dist').value=distance?+(distance/1000).toFixed(3):''
 $('start').textContent='重新計時';say('請核對時間、距離，再按確認儲存');preview()
 }
 function hidden(){if(begin!==null){pause();say('畫面離開，已暫停。請按繼續或結束。')}}
 document.addEventListener('visibilitychange',()=>{if(document.hidden)hidden()})
 window.addEventListener('pagehide',hidden)
 const read=()=>{const mode=$('mode').value,min=+$('mins').value,km=+$('dist').value,w=+$('kg').value
 return {mode,min,km,k:kcal(mode,w,km,min)}}
 function preview(){
 const {mode,k}=read(),brisk=mode==='狗狗快走'
 $('weight').hidden=!brisk
 $('result').textContent=k!==null?'快走估計消耗約 '+k+' 大卡':brisk?'需填寫時間、距離和體重。僅估算每公里 10–10.5 分鐘的快走。':'此活動只記時間和距離，不估算熱量。'
 }
 for(const id of ['mins','dist','kg','mode'])$(id).oninput=preview
 function historyRows(){return JSON.parse(localStorage.getItem(key)||'[]')}
 function render(){
 const list=$('list');list.replaceChildren()
 try{const rows=historyRows();$('undo').hidden=!rows.length
 for(const r of rows){const a=document.createElement('article');a.textContent=r.time+' · '+r.mode+' · '+r.min+' 分鐘'+(r.km?' · '+r.km+' 公里':'')+(r.k!==null?' · 約 '+r.k+' 大卡':'');list.append(a)}
 }catch{list.textContent='請開啟瀏覽器儲存權限。'}
 }
 function resetWalk(){
  $('mins').value=$('dist').value='';elapsed=distance=0;$('km').textContent='尚未定位';$('start').textContent='開始運動';tick();preview()
 }
 document.addEventListener('walkShared',resetWalk)
 $('save').onclick=()=>{
 const r=read()
 if(active||!(r.min>0&&r.min<=1440&&r.km>=0&&r.km<=200)||$('dist').validity.badInput||$('kg').validity.badInput)return alert('請核對分鐘及公里數。')
 try{localStorage.setItem(key,JSON.stringify([{...r,time:new Date().toLocaleString('zh-TW')},...historyRows()].slice(0,30)))}catch{return alert('未能儲存，請確認瀏覽器權限。')}
 resetWalk();say('已存到這台裝置');render()
 }
 $('undo').onclick=()=>{if(confirm('刪除本機最近新增的運動紀錄？')){localStorage.setItem(key,JSON.stringify(historyRows().slice(1)));render()}}
 setInterval(tick,500);render();preview()
}
