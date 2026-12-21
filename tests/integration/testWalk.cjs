const fs=require('fs'),assert=require('assert/strict'),{kcal,meters}=require('../../app/walk')
assert.equal(kcal('狗狗快走',10,2,20),22)
assert.equal(kcal('狗狗快走',10,2,21),22)
for(const a of [['貓咪玩耍',10,2,20],['狗狗快走',0,2,20],['狗狗快走',10,2,31],['狗狗快走',10,0,10]])assert.equal(kcal(...a),null)
const nodes={},events={},store=new Map(),html=fs.readFileSync('app/walk.html','utf8')
for(const [,id] of html.matchAll(/id="(\w+)"/g))nodes[id]={value:'',validity:{},append(){},replaceChildren(){}}
let now=0,watch,cleared=false
const context={document:{getElementById:x=>nodes[x],createElement:()=>({}),addEventListener:(k,h)=>events[k]=h},window:{addEventListener(){}},localStorage:{getItem:k=>store.get(k),setItem:(k,v)=>store.set(k,v)},performance:{now:()=>now},setInterval(){},confirm:()=>true,navigator:{geolocation:{watchPosition(fn){watch=fn;return 1},clearWatch(){cleared=true}}}}
require('vm').runInNewContext(fs.readFileSync('app/walk.js','utf8'),context)
nodes.mode.value='狗狗快走';nodes.gps.checked=true;nodes.start.onclick()
const pos=(latitude,timestamp)=>watch({coords:{latitude,longitude:121,accuracy:4},timestamp})
pos(24,0);pos(24.0001,7000);now=7000;context.document.hidden=true;events.visibilitychange();assert(cleared)
now=60000;nodes.end.onclick();assert.equal(nodes.dist.value,0.011);assert.equal(nodes.mins.value,0.117)
nodes.kg.value=10;nodes.mins.value=20;nodes.dist.value=2;nodes.save.onclick()
const saved=store.get('petWalk1');assert.equal(JSON.parse(saved)[0].k,22);assert(!saved.includes('latitude'));nodes.undo.onclick();assert.equal(store.get('petWalk1'),'[]')
console.log('PASS GPS, pause, time, estimates, privacy, save and undo')
