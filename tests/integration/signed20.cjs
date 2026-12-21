const handler=require('../../app/api/line'),assert=require('assert')
process.env.LINE_CHANNEL_SECRET='test'
let replies=[]
global.fetch=async(url,opt)=>{if(url.endsWith('/message/reply')) replies.push(JSON.parse(opt.body).messages[0].text);return {ok:true,json:async()=>({basicId:'@600pbdih',access_token:'mock',expires_in:900,richMenuId:'test',richmenus:[{richMenuId:'test',name:'Pet diary UI 2.0',areas:['餵過飯了','給了零食','今天吃了啥','我的家庭'].map(text=>({action:{text}}))}]})}}
async function run(events,bad=false){
const data=JSON.stringify({events}), req=require('stream').Readable.from([Buffer.from(data)])
req.method='POST';req.headers={'x-line-signature':require('crypto').createHmac('sha256',bad?'wrong':'test').update(data).digest('base64')}
const res={end(){},setHeader(){}}
await handler(req,res);assert.equal(res.statusCode,bad?401:200)}
;(async()=>{const e={type:'message',replyToken:'mock',source:{type:'group',userId:'mock'},message:{type:'text',text:'早晚各吃40克乾糧（3750 kcal/kg），下午吃一條肉乾（25 kcal/條）。'}}
await run([]);await run([e]);e.source.type='user';await run([e],true);assert.equal(replies.length,0);await run([e]);console.log(replies);assert.match(replies[0],/325/);console.log('PASS')})()



