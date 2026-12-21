const assert=require('node:assert/strict'),C=require('../review_core.js')
const cases=[
['濕糧一天一罐半，每罐90大卡，乾糧20克，3750 kcal/kg',210],
['濕糧一罐半，每罐90大卡',135],
['濕糧兩罐半，每罐90大卡',225],
['肉乾一條半，每條20大卡',30],
['濕糧1.5罐，每罐90大卡',135],
['濕糧半罐，每罐90大卡',45]]
for(const [text,expected] of cases){
const r=C.reviewInput(text)
try{assert.equal(r.status,'ready');assert.equal(r.calc.min,expected);assert.equal(r.calc.max,expected);console.log('PASS',text)}
catch{console.log('FAIL',text,expected,r.headline,r.canWrite);process.exitCode=1}}
