const c=require('./review_core'),fs=require('fs')
let examples=[
['阿嬤本來要餵小黑肉乾兩條，每條15大卡，最後只吃一條。','只算 15'],
['小橘吃了半罐月亮罐，每罐90大卡，剩下半罐打算晚上餵。','只算 45'],
['小黑吃乾糧30克，每公斤3600大卡。更正，是20克。','更正後 72'],
['小黑吃乾糧30克，剩下10克沒吃，每公斤3600大卡。','追問 30 克是投放量或吃下量'],
['小黑吃了半條肉乾，整條20大卡；小橘吃了剩下半條。','各 10，共 20'],
['阿嬤說兩隻貓分食一罐90大卡的罐頭，小黑吃了三分之一，其他小橘吃完。','小黑 30，小橘 60'],
['小黑今天先吃一條肉乾，每條20大卡。阿嬤又餵半條同款。','共 30'],
['小黑吃了兩塊餅乾，每塊10大卡；晚點可能再給一塊。','只算 20']]
let data=examples.map(([text,expected])=>{let called=false;let r=c.reviewInput(text,{modelCall(){called=true;throw Error('offline')}});console.log(r.headline,r.canWrite,called);return {text,expected,called,r}})
fs.writeFileSync('extra.json',JSON.stringify(data,null,2))
