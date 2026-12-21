// V3.1 - keep all proposals separate from the saved ledger.
const flat=s=>String(s??'').normalize('NFKC').replace(/[\s,]/g,'').toLowerCase();
function labelValue(label,unit){
 const s=flat(label).replace(/公克|克/g,'g').replace(/公斤/g,'kg').replace(/大卡/g,'kcal');
 const m=s.match(/(\d+(?:\.\d+)?)kcal(?:\/|每)?(100g|kg|g|條|片|杯|根|份|塊|罐)?/);
 if(!m||+m[1]<=0)return null;
 const n=+m[1],d=m[2],portion=s.match(/每份(\d+(?:\.\d+)?)g/);
 if(['kg','100g','g'].includes(d))return [n/({kg:1000,'100g':100,g:1}[d]),true];
 if(portion&&+portion[1]>0&&/每份|\/份/.test(s))return [n/+portion[1],true];
 if(unit&&unit!=='g'&&(unit===d||(!d&&new RegExp('(?:每|一|1)'+unit).test(s))))return [n,false];
 return null;
}
function prepare(data,text){
 const input=flat(text),notes=[],seen=new Set(),events=[];
 let q=''; if(/一起吃|共同吃|分食|共食|合吃|共用一碗/.test(text))return {events:[],notes:['共食總量不寫入單隻檔案。'],question:'請另開新草稿，只填這一隻實際吃的份量。若未能分配，請保留未知。',text,shared:true};
 for(const e of data.events){
  const pieces=e.raw.split(/[，；。]/).map(flat).filter(Boolean);const exact=input.includes(flat(e.raw))&&!!flat(e.raw);const verified=exact||(pieces.length>1&&pieces.every(p=>input.includes(p)));
  const id=flat(e.raw)+'|'+flat(e.item);
  if(seen.has(id)){notes.push('原句及品名重複，已只列一次，請確認是否另有一份。');continue}
  seen.add(id);
  let unit=/^(克|公克|grams?|g)$/i.test(e.unit)?'g':['g','根','條','份','片','塊','杯','罐'].includes(e.unit)?e.unit:'';
  const label=e.label&&input.includes(flat(e.label))?e.label:'';
  let energy=labelValue(label,unit)||labelValue(exact?e.raw:'',unit);
 let sourceLabel=label||e.raw;
 if(unit==='杯'&&!energy&&data.events.length===1&&input.match(/kcal/g)?.length===1){energy=labelValue(input,unit);sourceLabel=text}
 if(e.cat==='treat'&&/^(大卡|kcal)$/i.test(e.unit)&&e.qmin!=null&&/大卡|kcal/i.test(e.raw)){unit='kcal';energy=[1,false];sourceLabel='口述估計值，未核對包裝'}
 if(!energy&&unit&&unit!=='g'&&label&&['整','一'].some(x=>input.includes(x+unit+flat(label)))){energy=labelValue('一'+unit+label,unit);sourceLabel='每'+unit+label}
  const freq=e.freq==='occasional'?'occasional':'daily';
  const ambiguous=e.cat==='main'&&(/早晚|兩餐|二餐/.test(text))&&!/每餐|各|共|合計|總共|總量|每天.{0,12}\d+ ?克|一天.{0,12}\d+ ?克|全天/.test(text);
  const basis=ambiguous?'':e.basis==='per_meal'?'per_meal':e.basis==='daily'||(e.cat==='treat'&&!/每餐|各|早晚|每次|分餐/.test(e.raw))?'daily':'';
  const meals=basis==='per_meal'?e.meals:1;
  if(!energy&&!q)q='「'+e.item+'」的份量或熱量標示能確認嗎？不清楚時只報已知小計。';if(!basis||!(meals>0&&Number.isInteger(meals)))q='「'+e.item+'」的份量是每餐還是全天？若是每餐，請補充一天幾餐。';
  const bad=!verified||!unit||!basis||!Number.isInteger(meals)||meals<1||meals>6||!['main','treat'].includes(e.cat)||!['daily','occasional'].includes(e.freq);
  if(!e.basis&&basis==='daily')notes.push(e.item+' 依當次份量列入，請確認。');if(!verified)notes.push(e.item+' 原句無法核對，請重新敘述。');else if(!exact)notes.push('摘錄跨子句，顯示完整輸入供核對。');
  const weight=unit&&unit!=='g'&&unit!=='kcal'?input.match(new RegExp('(?:每|一|1)'+unit+'(?:重|約|大約|大概|是|為)?([0-9.]+)(?:g|公克|克)')):null;
  const grams=weight&&Number(weight[1])>0&&data.events.filter(x=>x.unit===unit).length===1?Number(weight[1]):null;
  const ev=makeEvent({item:e.item,who:e.who&&/爸爸|媽媽|我|阿嬤|家人|爺爺|奶奶|主人|阿公|姐姐|哥哥|弟弟|妹妹|家父|家母/.test(e.who)?e.who:'不確定',when:e.when||'不確定',unit,basis,meals,category:e.cat,qtyMin:e.qmin??null,qtyMax:e.qmax??e.qmin??null,
   freq,gramsPerUnit:grams,energyPerWeight:!!energy?.[1],kcalPerUnit:energy?.[0]??null,energyDesc:energy?sourceLabel:'標示欠缺或單位不符',source:'家人轉述',rawText:exact?e.raw:text,warning:e.warning||'',blocked:bad,eaten:/沒吃完|剩下|有剩|不確定有沒有吃/.test(e.raw)?'unsure':'all'});
  if(ev.category==='treat'&&ev.qtyMin==null&&unit&&input.includes('都是一'+unit)){ev.qtyMin=ev.qtyMax=1;notes.push('依「都是一'+unit+'」分配，請核對各筆。')} if(unit&&energy&&ev.energyPerWeight&&unit!=='g'&&!grams&&!q)q='「'+e.item+'」每'+unit+'幾克？不知道可以先保留。';
  events.push(ev);
 }
 if(/不同份|不是同一種|不同品項|不同，一個/.test(text)&&events.filter(e=>e.category==='treat').length===2){
 const [a,b]=events.filter(e=>e.category==='treat');a.dupResolvedWith=[b.id];b.dupResolvedWith=[a.id];
 }
 if(/有餵零食.{0,12}(忘記|不記得|不清楚)/.test(text)&&!events.some(e=>e.category==='treat')){events.push(makeEvent({item:'未指明零食',who:'不確定',category:'treat',unit:'份',rawText:text,energyDesc:'無法換算'}));q='零食品項與份量不明，已保留為未計入。'} const pairs=calcReview(events).pending;
 if(pairs.length)q='「'+pairs[0].a.item+'」和「'+pairs[0].b.item+'」是同一份嗎？';
 return {events,notes,question:q||(/幾天.{0,8}不知道|頻率不明/.test(text)&&/幾天|頻率|多久/.test(data.question)?'':events.every(e=>!e.blocked&&eventKcal(e).known&&e.freq==='daily'&&!e.warning)?'':data.question||''),text};
}
function preview31(d){
 const c=calcReview(d.events);
 if(d.events.some(e=>e.blocked))return '資料待確認，暫不合計';
 if(c.pending.length===1&&!c.pending[0].ifDiff)return '可能重複，按同一份計 '+fmtRange(c.min,c.max)+' kcal（已知小計）；不同份時仍缺熱量';
 if(d.shared)return "共食待釐清，暫不計入個體";if(!d.events.length)return '未找到可計入的食物';
 let s=reviewHeadline(c);
 const swap=flat(d.text).match(/換(?:成|為|到)?[^。\n]*?(\d+(?:\.\d+)?)kcal\/kg/);
 const mains=d.events.filter(e=>e.category==='main'&&e.unit==='g');
 if(swap&&mains.length===1&&c.isExact&&/一樣|同樣|等重|同克數|份量不變/.test(d.text)){
 const after=applyScenario(d.events,{eventId:mains[0].id,type:'swap_food',newKcalPerKg:+swap[1]}).after;
 s+=' ｜等重量換糧 '+fmtRange(after.min,after.max)+' kcal（差 '+Number((after.min-c.min).toFixed(2))+' kcal，僅模擬）';
 }
 return s;
}
async function request31(text,code,mode='app'){
 const r=await fetch('/api/parse',{method:'POST',headers:{'Content-Type':'application/json','x-demo-code':code},body:JSON.stringify({text,mode})});
 if(!r.headers.get('content-type')?.includes('json'))throw Error('請從已部署的網站使用或改手動填寫。');
 const data=await r.json();if(!r.ok)throw Error(data.error||'服務暫時無法使用');return data;
}
let session31=null,working31=false;
function aiPanel(p){
 if(session31?.pet!==p.id)session31={pet:p.id,history:[],draft:null};
 return '<div class="ai31"><small>GEMINI　 /　V3.1</small><h2>一家人，今天餵了什麼？</h2><p>用平常的說法寫下份量和包裝熱量。只填這隻毛孩的一天，送出文字將交由 Google Gemini 處理。請用虛構資料。</p>'+
 '<textarea id="story" maxlength="1500" placeholder="早晚各吃 40 克乾糧（3,750 kcal/kg），阿嬤偶爾給一兩條肉乾（25 kcal/條）。">'+esc(session31.history[0]||'')+'</textarea>'+
 '<div class="gate31"><input type="password" id="demoCode" autocomplete="off" placeholder="私人測試碼，勿輸入 API Key"><button onclick="analyze31(false)">整理新草稿</button></div>'+
 '<p class="hint">新草稿只分析上方內容。若想接續修正，請使用下方補充欄。</p><div id="progress31" role="status"></div><div id="output31">'+cards31()+'</div></div>';
}
function cards31(){
 const d=session31.draft;if(!d)return '';
 const pending=calcReview(d.events).pending;
 const issue=pending.length?'「'+pending[0].a.item+'」與「'+pending[0].b.item+'」是同一份嗎？':d.question;
 return '<section class="draft31"><small>本次草稿　 /　尚未寫入</small><h3>'+esc(preview31(d))+'</h3>'+
 (session31.before?'<p>上輪：'+esc(session31.before)+'</p>':'')+
 d.notes.map(esc).join(' · ')+d.events.map((e,i)=>{
 const k=eventKcal(e);
 return '<article><strong>'+esc(e.item)+'</strong>　'+esc(e.blocked?'需補充':k.known?fmtRange(k.min,k.max)+' kcal':k.reason+'，未計入')+
 '<div>'+esc([e.who,e.when,e.qtyMin==null?'份量未知':e.qtyMin===e.qtyMax?String(e.qtyMin)+e.unit:e.qtyMin+'–'+e.qtyMax+e.unit,e.basis==='per_meal'?'每餐 × '+e.meals:!e.basis?'份量基準未知':'全天',e.freq==='daily'?'當日':'偶爾'].join(' · '))+
 '</div><p class="hint">'+esc(e.raw)+'<br>'+esc(e.energyDesc)+' '+esc(e.warning)+'</p>'+
 '<button class="small ghost" onclick="one31('+i+')">改用單筆表單</button></article>';
 }).join('')+
 '<p><b>'+esc(issue||'核對每筆原句與熱量，想更正可以直接寫在下方。')+'</b></p>'+
 '<input id="reply31" maxlength="500" placeholder="例：更正，40 克是全天合計，其他不變"><button class="secondary" onclick="analyze31(true)">補充並重算</button>'+
 '<details><summary>查看歷次敘述</summary>'+session31.history.map(h=>'<p>'+esc(h)+'</p>').join('')+'</details>'+
 (d.events.length&&!d.events.some(e=>e.blocked)?'<label><input id="ok31" type="checkbox" style="width:auto"> 已核對這批資料，未說明剩食時以全數吃完估算。未知項目不計入。</label><button onclick="save31()">確認整批加入</button>':'<p>請補充品項、單位、份量基準或頻率後再確認。</p>')+
 '<p class="hint">草稿獨立試算。整批加入會保留既有紀錄，疑似重複項目仍需在下方確認。單筆表單與批次擇一使用。</p></section>';
}
async function analyze31(more){
 if(working31)return;
 const s=session31,code=$('demoCode').value,progress=$('progress31');
 const history=more?[...s.history,$('reply31').value.trim()]:[$('story').value.trim()];
 if(!history.at(-1)||!code){progress.textContent='請填寫敘述與測試碼。';return}
 const text=history.join('\n補充或更正：');
 if(text.length>3000){progress.textContent='請縮短敘述，重新整理草稿。';return}
 working31=true;progress.textContent='正在核對敘述…';
 try{
 const local=more&&directReply(s.draft,history.at(-1));
 const draft=local||prepare(await request31(text,code),text);
 if(!progress.isConnected||s!==session31)return;
 s.before=more?preview31(s.draft):'';s.history=history;s.draft=draft;
 $('output31').innerHTML=cards31();progress.textContent='已整理 '+draft.events.length+' 筆，請核對。';
 $('output31').scrollIntoView({block:'nearest'});
 }catch(e){progress.textContent=e.message+' 未變更已存紀錄。'}finally{working31=false}
}
function one31(i){
 if(working31)return;
 const e=session31.draft.events[i];if(!confirm('單筆表單會取代本批草稿。繼續嗎？'))return;editingEvId=null;session31.draft=null;render();
 const values={who:e.who,when:e.when,unit:e.unit,cat:e.category,item:e.item,qmin:e.qtyMin,qmax:e.qtyMax,basis:e.basis,meals:e.meals,raw:e.rawText,source:e.source,freq:e.freq,eaten:e.eaten,gper:e.gramsPerUnit,etype:e.energyPerWeight?'per_kg':'per_unit',eval:e.kcalPerUnit==null?'':e.kcalPerUnit*(e.energyPerWeight?1000:1)};
 for(const [k,v] of Object.entries(values))$('rv_'+k).value=v??'';
 for(const k of ['who','when'])if(!$('rv_'+k).value)$('rv_'+k).value='不確定';
 $('rv_who').scrollIntoView({block:'center'});
}
function save31(){
 if(working31||!session31.draft)return;
 if(!$('ok31').checked){$('progress31').textContent='請先勾選核對確認。';$('ok31').focus();return}
 const s=session31,p=pet(),items=s.draft.events;
 if(s.pet!==p.id||!items.length||items.some(e=>e.blocked))return;
 if(!confirm('將 '+items.length+' 筆加入 '+p.name+' 的檢視。現有 '+reviewEventsOf(p).length+' 筆會保留。確定嗎？'))return;
 const note=(s.before?'前一輪：'+s.before+' → ':'')+preview31(s.draft);
 DB.reviewEvents.push(...items.map(e=>({...e,petId:p.id})));
 DB.reviewRevisions.push({date:todayStr(),petId:p.id,text:note,inputs:s.history});
 try{save()}catch{DB.reviewEvents.splice(-items.length);DB.reviewRevisions.pop();alert('無法寫入本機，請檢查儲存空間');return}
 lastReviewDiff='已加入 '+items.length+' 筆。本批：'+note;session31=null;editingEvId=null;lastScenario='';render();
}

function directReply(prev,answer){
 const events=structuredClone(prev.events),pairs=calcReview(events).pending,mains=events.filter(x=>x.category==='main'&&x.unit==='g');
 const t=flat(answer).replace(/[。！,，]/g,'');
 const match=t.match(/^(?:更正|改成|主食|是|為|其實|改為|其他不變|每餐|全天|一天|總共|共|合計|總量|兩餐加起來)*(\d+(?:\.\d+)?)(?:g|公克|克)(?:是|為|其他不變|每餐|全天|一天|總共|共|合計|總量|兩餐加起來)*$/);
 if(match&&mains.length===1&&/每餐|全天|一天|合計|總量|兩餐加起來/.test(t)&&!(t.includes('每餐')&&/全天|一天/.test(t))){
 const a=mains[0],per=t.includes('每餐');
 if(per&&!/早晚|兩餐|2餐/.test(prev.text)&&!(a.meals>1))return null;
 a.basis=per?'per_meal':'daily';a.meals=per?(a.meals>1?a.meals:2):1;
 a.qtyMin=a.qtyMax=+match[1];a.rawText+=' ➜ '+answer;
 if(a.blocked&&flat(prev.text).includes(flat(a.rawText.split(' ➜ ')[0]))&&['daily','occasional'].includes(a.freq))a.blocked=false;
 }else if(pairs.length===1&&/^(對|是)?同一(份|根|條)$/.test(t)){
 const {a,b}=pairs[0];if(!eventKcal(a).known&&eventKcal(b).known)return null;
 events.splice(events.indexOf(b),1);a.rawText+=' ｜ '+b.rawText+' ➜ '+answer;
 }else if(pairs.length===1&&/^(不同份|不同根|不同條)$/.test(t)){
 const {a,b}=pairs[0];a.dupResolvedWith.push(b.id);b.dupResolvedWith.push(a.id);
 }else return null;
 return {events,text:prev.text+'\n補充或更正：'+answer,notes:['已依明確回答在本機重算，其他品項保留。'],question:''};
}
