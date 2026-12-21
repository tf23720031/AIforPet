const fs=require('fs'),C=require('./review_core'),p=require('./predictions.json')
const input=fs.readFileSync('inputs.jsonl','utf8').trim().split(/\r?\n/).map(x=>JSON.parse(x))
const file='trials36.jsonl',done=fs.existsSync(file)?fs.readFileSync(file,'utf8').trim().split('\n').map(x=>JSON.parse(x)):[]
;(async()=>{
for(const {id,text} of input){
let route=false
C.reviewInput(text,{modelCall:()=>{route=true;throw Error('route')}})
for(const mode of route?['extract','control']:['control']){
if(done.some(x=>x.id===id&&x.mode===mode&&x.status===200))continue
for(let i=0;i<2;i++){
const start=Date.now()
let status=0,data
try{let r=await fetch('https://three-wheat-86.vercel.app/api/parse',{method:'POST',redirect:'error',headers:{'content-type':'application/json','x-demo-code':process.env.PET36},body:JSON.stringify({text,mode}),signal:AbortSignal.timeout(45000)})
data=await r.json();status=r.status}catch{}
fs.appendFileSync(file,JSON.stringify({id,mode,status,ms:Date.now()-start,start,data})+'\n')
console.log(id,mode,status)
if([401,403].includes(status))return
await new Promise(r=>setTimeout(r,status===429?60000:status===200?1150:5500))
if(status===200)break
if(status===429&&i)return
}
}
}
})()
