#!/usr/bin/env node
/* 產生離線示範頁 demo/ledger_demo.html（合成資料；不部署、不連線） */
'use strict'
const fs = require('node:fs'); const path = require('node:path')
const root = path.join(__dirname, '..')
const R = require(path.join(root, 'src/reconcile.js')); const V = require(path.join(root, 'src/ledger.js'))
const data = require(path.join(root, 'data/dev_scenarios.json'))
const pick = ['R03', 'R05', 'R09', 'R12', 'R20', 'R25', 'R31']
const esc = x => String(x).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]))
let cards = ''
for (const id of pick) {
  const sc = data.scenarios.find(s => s.id === id); const st = R.newState({ pets: sc.pets }); const steps = []
  for (const m of sc.messages) { const r = R.applyMessage(st, m); steps.push({ m, r }) }
  const chat = steps.map(({ m, r }) => `<div class="bubble"><span class="who">${esc(m.sender)}</span><span class="t">${esc(m.ts.slice(11, 16))}</span><p>${m.text ? esc(m.text) : '📷 包裝照片辨識：' + esc(JSON.stringify(m.label))}</p><span class="tag">${esc(r.actions.filter(a => a.type !== 'ignored').map(a => V.ACTION_ZH[a.type] || a.type).join('、') || '閒聊（不入帳）')}</span></div>`).join('')
  cards += `<div class="case"><h2>${esc(sc.id)}｜${esc(sc.title)}</h2><div class="cols"><div class="chat">${chat}</div><div class="ledger">${V.renderHtml(V.buildView(st))}</div></div></div>`
}
const html = `<!DOCTYPE html><html lang="zh-Hant"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>牠吃對了嗎？家庭營養對帳（候選版離線示範）</title>
<style>
:root{--bg:#fff8f0;--ink:#4a3b32;--soft:#f3e3d3;--ok:#e3f6e8;--wait:#fff3cd;--bad:#ffe1e1;--unk:#ece8ff;--plan:#eef3f7;--accent:#ff9f6e}
*{box-sizing:border-box}body{margin:0;font-family:"PingFang TC","Noto Sans TC","Microsoft JhengHei",sans-serif;background:var(--bg);color:var(--ink)}
header{padding:28px 20px 8px;text-align:center}header h1{margin:0;font-size:26px}header p{margin:6px auto;max-width:760px;font-size:14px;opacity:.8}
.warn{display:inline-block;background:#fff;border:2px dashed var(--accent);border-radius:14px;padding:6px 12px;font-size:13px;margin-top:8px}
.case{max-width:1040px;margin:18px auto;background:#fff;border-radius:22px;box-shadow:0 6px 18px rgba(120,80,40,.08);padding:16px 18px}
.case h2{font-size:17px;margin:4px 0 12px}.cols{display:grid;grid-template-columns:1fr 1.2fr;gap:16px}@media(max-width:760px){.cols{grid-template-columns:1fr}}
.chat{background:#f7fbff;border-radius:16px;padding:10px}.bubble{background:#fff;border-radius:14px;padding:8px 10px;margin:8px 0;box-shadow:0 1px 3px rgba(0,0,0,.05)}
.bubble .who{font-weight:700;margin-right:6px}.bubble .t{font-size:12px;opacity:.6}.bubble p{margin:4px 0}.tag{display:inline-block;font-size:12px;background:var(--soft);border-radius:10px;padding:1px 8px}
.pet h3{display:flex;justify-content:space-between;align-items:center;font-size:16px;margin:4px 0 8px}.total{font-size:14px;background:var(--soft);border-radius:12px;padding:2px 10px}
.row{border-radius:14px;padding:8px 10px;margin:6px 0}.row.ok{background:var(--ok)}.row.wait{background:var(--wait)}.row.bad{background:var(--bad)}.row.unk{background:var(--unk)}.row.plan{background:var(--plan)}.row.est{background:#fff4dc;border:1px dashed #e7b75f}
.head{display:flex;gap:8px;align-items:center;flex-wrap:wrap}.chip{font-size:12px;background:#fff;border-radius:10px;padding:1px 8px}.kcal{margin-left:auto;font-weight:700}
.meta{font-size:12px;opacity:.75;margin-top:3px}details{font-size:12px;margin-top:3px}details ul{margin:4px 0;padding-left:18px}.role{opacity:.6;margin-left:4px}
.hint{font-size:12px;opacity:.7}.alert{background:#fff0e6;border-radius:12px;padding:6px 10px;font-size:14px}
.qs{background:#fff;border:2px solid var(--accent);border-radius:16px;padding:8px 12px;margin-top:8px}.qs h4{margin:2px 0 6px}.q p{margin:4px 0}
.q button{border:0;background:var(--accent);color:#fff;border-radius:999px;padding:5px 12px;margin:2px 4px 6px 0;font-size:13px}
footer{text-align:center;font-size:12px;opacity:.6;padding:20px}
</style></head><body><header><h1>🐾 牠吃對了嗎？家庭營養對帳</h1><p>家人各自傳訊息回報餵食，系統比對是不是同一次、是補充還是更正，把帳整理成「已確認／待確認／矛盾／份量未知」，只對會改變帳目的地方提問。</p>
<span class="warn">候選核心 ${esc(R.VERSION)}・離線示範・全部為合成對話與虛構熱量・未上線</span></header>${cards}
<footer>由 candidate/reconcile_v1/experiment/render_demo.cjs 產生。待確認、矛盾與份量未知不計入合計；「已確認」寫入正式手帳前仍需本人確認。</footer></body></html>`
fs.writeFileSync(path.join(root, 'demo/ledger_demo.html'), html)
console.log('wrote demo/ledger_demo.html', html.length)
