// 語法檢查：所有 .js/.cjs 檔與 HTML 內嵌 <script>（不含 node_modules）。不執行程式。
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm'),{execFileSync}=require('node:child_process')
const root=path.join(__dirname,'..')
const skip=new Set(['node_modules','.git'])
const files=[];(function walk(d){for(const e of fs.readdirSync(d,{withFileTypes:true})){if(skip.has(e.name))continue;const p=path.join(d,e.name);e.isDirectory()?walk(p):files.push(p)}})(root)
let bad=0,n=0
for(const f of files){
  const rel=path.relative(root,f)
  if(/\.(c?js)$/.test(f)){n++;try{execFileSync(process.execPath,['--check',f],{stdio:'pipe'})}catch(e){bad++;console.error('SYNTAX',rel,String(e.stderr).split('\n').slice(0,5).join('\n'))}}
  else if(f.endsWith('.html')){
    const src=fs.readFileSync(f,'utf8'),re=/<script(?![^>]*\bsrc=)([^>]*)>([\s\S]*?)<\/script>/gi;let m,i=0
    while((m=re.exec(src))){i++;if(/type=["']?(module|application\/json|text\/template)/i.test(m[1])||!m[2].trim())continue;n++
      try{new vm.Script(m[2],{filename:rel+'#script'+i})}catch(e){bad++;console.error('SYNTAX',rel,'#script'+i,e.message)}}
  }
}
console.log(bad?`FAIL ${bad} syntax error(s) in ${n} checked units`:`PASS syntax ${n} units`);process.exit(bad?1:0)
