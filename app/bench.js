// Optional evaluation view. No dataset, answers or credentials are shipped.
function lab31(){
 document.querySelector('header').hidden=true;
 $('app').innerHTML='<section class="card ai31"><small>V3.1 / 實驗室</small><h2>單輪對照測試</h2><p>只輸入虛構案例，每行一題，最多 12 題。傳送到 Gemini，每題兩次請求。遇到限額即停，不寫入家庭紀錄。</p><textarea id="suite" placeholder="測試敘述"></textarea><input id="auth31" type="password" placeholder="私人測試碼"><button id="run31">開始對照</button><button id="halt31" class="secondary">停止</button><button id="download31" class="ghost">下載 JSON</button><a href="/">　回首頁</a><p role="status" id="status31"></p><div id="rows31"></div></section>';
 let records=[],stop=false;
 $('halt31').onclick=()=>stop=true;
 $('download31').onclick=()=>{const a=document.createElement('a');a.href=URL.createObjectURL(new Blob([JSON.stringify(records,null,2)],{type:'application/json'}));a.download='benchmark31.json';a.click()};
 $('run31').onclick=async()=>{
 const tasks=$('suite').value.split('\n').map(t=>t.trim()).filter(Boolean),code=$('auth31').value;
 if(!tasks.length||tasks.length>12||!code)return;
 stop=false;records=[];$('run31').disabled=true;$('rows31').textContent='';
 for(const [i,text] of tasks.entries()){
 for(const mode of i%2?['control','app']:['app','control']){
 if(stop)break;
 $('status31').textContent='執行中 '+(i+1)+' / '+tasks.length+' '+mode;
 const t=Date.now(),row={id:i+1,text,mode};
 try{
 const data=await request31(text,code,mode);row.data=data;
 if(mode==='app'){const d=prepare(data,text);row.output=preview31(d)+' ｜ '+d.question;row.events=d.events}
 else row.output=data.answer;
 }catch(e){row.output=e.message;if(/429|測試碼/.test(e.message))stop=true}
 row.ms=Date.now()-t;records.push(row);
 const el=document.createElement('p');el.textContent='R'+row.id+' '+mode+' '+row.ms+'ms '+row.output.replace(/\n/g,' ');$('rows31').append(el);
 await new Promise(done=>setTimeout(done,3800));
 }
 if(stop)break;
 }
 $('status31').textContent=(stop?'已停止':'已完成')+' '+records.length+' 筆';$('run31').disabled=false;
 };
}