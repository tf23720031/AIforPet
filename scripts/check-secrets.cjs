// 敏感資訊與資料隔離檢查。預設檢查 git 追蹤中的檔案；加 --history 另掃整段 Git 歷史。
// 只回報檔名、行號與規則名稱，不印出疑似秘密的內容。
const fs=require('node:fs'),path=require('node:path'),{execFileSync}=require('node:child_process')
const root=path.join(__dirname,'..');process.chdir(root)
const rules=[
  ['google-api-key',/AIza[0-9A-Za-z_\-]{35}/],
  ['openai-key',/\bsk-(proj-)?[A-Za-z0-9_\-]{20,}/],
  ['github-token',/\b(ghp|gho|ghu|ghs|ghr|github_pat)_[A-Za-z0-9_]{20,}/],
  ['vercel-blob-token',/vercel_blob_rw_[A-Za-z0-9_]{10,}/i],
  ['vercel-token-assign',/VERCEL_(TOKEN|OIDC_TOKEN)\s*[=:]\s*['"]?[A-Za-z0-9._\-]{16,}/],
  ['private-key',/-----BEGIN [A-Z ]*PRIVATE KEY-----/],
  ['slack-token',/xox[baprs]-[A-Za-z0-9-]{10,}/],
  ['aws-key',/\bAKIA[0-9A-Z]{16}\b/],
  ['jwt',/\beyJ[A-Za-z0-9_\-]{10,}\.eyJ[A-Za-z0-9_\-]{10,}\.[A-Za-z0-9_\-]{10,}/],
  ['env-secret-assign',/\b(LINE_CHANNEL_SECRET|LINE_CHANNEL_ACCESS_TOKEN|GEMINI_API_KEY|DEMO_CODE|BLOB_READ_WRITE_TOKEN)\s*=\s*['"]?(?!test['"]?\b|mock\b|fake\b|['"]?\s*$)[^\s'"#]{6,}/],
  ['line-user-id',/\bU[0-9a-f]{32}\b/],
]
// 檔名規則：實際環境檔、憑證、盲測答案包、真人資料夾一律禁止進 repo
const badPath=[
  [/(^|\/)\.env(\.(?!example$)[^/]*)?$/,'env-file'],
  [/\.(pem|p12|pfx|key)$/i,'credential-file'],
  [/(^|\/)(\.vercel|\.netlify)\//,'deploy-config'],
  [/(BLIND_KEY|KEY\.zip$|(^|\/)key\.jsonl$|blind[_-]?key)/i,'blind-answer-key'],
  [/(^|\/)(real[_-]?users?|private[_-]?data|真人資料|正式資料)(\/|$)/i,'real-user-data'],
]
const files=execFileSync('git',['ls-files','-z'],{encoding:'utf8'}).split('\0').filter(Boolean)
let hits=0
for(const f of files){
  for(const [re,name] of badPath)if(re.test(f)){hits++;console.error('PATH',name,f)}
  if(/\.(png|jpe?g|gif|ico|zip|pdf)$/i.test(f)||f.includes('node_modules/')||f==='package-lock.json'||f.endsWith('/package-lock.json'))continue
  let text;try{text=fs.readFileSync(f,'utf8')}catch{continue}
  const lines=text.split('\n')
  lines.forEach((l,i)=>{for(const [name,re] of rules)if(re.test(l)){hits++;console.error('SECRET?',name,`${f}:${i+1}`)}})
}
if(process.argv.includes('--history')){
  const log=execFileSync('git',['log','-p','--all','--no-color','--format=COMMIT %H'],{encoding:'utf8',maxBuffer:1<<30})
  let commit='';for(const l of log.split('\n')){if(l.startsWith('COMMIT '))commit=l.slice(7,15);else if(l.startsWith('+'))for(const [name,re] of rules)if(re.test(l)){hits++;console.error('HISTORY',name,'commit',commit)}}
}
console.log(hits?`FAIL ${hits} finding(s) — 停止推送並回報，不要只刪除檔案`:`PASS secrets/data-separation ${files.length} tracked files`+(process.argv.includes('--history')?' + history':''))
process.exit(hits?1:0)
