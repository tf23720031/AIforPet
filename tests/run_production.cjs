// 正式版（app/）離線整合測試執行器。全部使用模擬 LINE、模擬 Vercel Blob 與假憑證，不連線任何正式服務。
// 用法：在 repo 根目錄執行 `node tests/run_production.cjs [類別]`；不給類別則全跑。
const {execFileSync}=require('node:child_process')
const path=require('node:path')
process.chdir(path.join(__dirname,'..'))
// 每支腳本涵蓋的測試類別（依腳本 PASS 說明整理；一支腳本可涵蓋多個類別）
const suites={
  linktest:['line','family','duplicate-undo','unknown-guard'],
  'sync-test':['family','duplicate-undo','web-line'],
  familyWalkTest:['family','duplicate-undo','web-line'],
  lineWalkTest:['line'],
  testWalk:['walk'],
  uiWalkTest:['web-line','family'],
  mediaWalk:['line','calorie-units','unknown-guard'],
  signed20:['line','calorie-units']
}
const want=process.argv[2]
const list=Object.entries(suites).filter(([,c])=>!want||c.includes(want))
if(!list.length){console.error('未知類別：'+want+'，可用：'+[...new Set(Object.values(suites).flat())].join(', '));process.exit(2)}
for(const [t,c] of list){console.log('TEST',t,'['+c.join(',')+']');execFileSync(process.execPath,['tests/integration/'+t+'.cjs'],{stdio:'inherit'})}
console.log(`PASS ${list.length}/${list.length}`+(want?' (category '+want+')':''))
