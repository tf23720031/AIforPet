#!/usr/bin/env node
/*
 * 三臂對照實驗執行器
 *   node experiment/run.cjs --arm rules  [--data 檔] [--out 檔]
 *   node experiment/run.cjs --arm hybrid --model none|replay|live [--replay 檔]
 *   node experiment/run.cjs --arm llm    --model replay|live      [--replay 檔]
 *   node experiment/run.cjs --score --pred 預測檔 --key 答案檔        （盲測：答案檔放 repo 外）
 * 真實 API（--model live）需 GEMINI_API_KEY 與 --authorized（持有人授權），原始回傳存 live_runs/（已 gitignore）。
 * 資料檔若不含 expected（盲測公開包），只輸出預測與 SHA-256，不評分。
 */
'use strict'
const fs = require('node:fs'); const path = require('node:path'); const crypto = require('node:crypto')
const root = path.join(__dirname, '..')
const R = require(path.join(root, 'src/reconcile.js'))
const { applyMessageHybrid } = require(path.join(root, 'src/hybrid.js'))
const { runLlmOnly } = require(path.join(root, 'src/llm_only.js'))
const { predictionFromState } = require(path.join(root, 'src/predict.js'))
const { scoreScenario, summarize } = require(path.join(__dirname, 'score.js'))

const args = process.argv.slice(2); const opt = k => { const i = args.indexOf('--' + k); return i >= 0 ? (args[i + 1] && !args[i + 1].startsWith('--') ? args[i + 1] : true) : null }
const sha = s => crypto.createHash('sha256').update(s).digest('hex')

function modelFrom (kind, arm) {
  if (!kind || kind === 'none') return null
  if (kind === 'replay') {
    const file = opt('replay'); if (!file) throw Error('--replay 檔案必填')
    const book = JSON.parse(fs.readFileSync(file, 'utf8'))
    return async prompt => { const h = sha(prompt); if (!(h in book)) throw Error('replay_miss'); return book[h] }
  }
  if (kind === 'live') {
    if (!opt('authorized')) throw Error('真實 API 實測需加 --authorized，表示已取得持有人授權')
    const { makeGemini } = require(path.join(root, 'src/gemini.js'))
    const call = makeGemini({ apiKey: process.env.GEMINI_API_KEY, model: opt('gemini-model') || undefined })
    const dir = path.join(root, '..', '..', 'live_runs', new Date().toISOString().slice(0, 10) + '_' + arm); fs.mkdirSync(dir, { recursive: true })
    const book = {}; const bookFile = path.join(dir, 'replay.json')
    return async prompt => { const out = await call(prompt); book[sha(prompt)] = out; fs.writeFileSync(bookFile, JSON.stringify(book, null, 1)); return out }
  }
  throw Error('未知 --model ' + kind)
}

async function predict (sc, arm, model) {
  if (arm === 'llm') { if (!model) return { id: sc.id, error: 'not_run_no_model' }; return runLlmOnly(sc, model) }
  const st = R.newState({ pets: sc.pets }); const audits = []
  for (const m of sc.messages) {
    // 按鈕回答步驟：回答第一個該類問題（找不到或答案被拒都照實留在狀態裡）
    if (m.answer) { const q = R.openQuestions(st).find(x => x.code === m.answer.code); if (q) R.answer(st, q.id, m.answer.value, null); continue }
    if (arm === 'rules') R.applyMessage(st, m)
    else audits.push((await applyMessageHybrid(st, m, { modelCall: model })).audit)
  }
  const p = predictionFromState(sc.id, st)
  if (arm === 'hybrid') { p.routes = audits.map(a => a.route); p.modelNeeded = audits.filter(a => a.route !== 'local').length }
  return p
}

async function main () {
  if (opt('score')) {
    const pred = JSON.parse(fs.readFileSync(opt('pred'), 'utf8')); const key = JSON.parse(fs.readFileSync(opt('key'), 'utf8'))
    const rows = key.scenarios.map(sc => scoreScenario(sc, pred.predictions.find(p => p.id === sc.id)))
    console.log(JSON.stringify({ predSha256: sha(fs.readFileSync(opt('pred'))), summary: summarize(rows) }, null, 1)); return
  }
  const arm = opt('arm') || 'rules'; const kind = opt('model') || 'none'
  const dataFile = opt('data') || path.join(root, 'data/dev_scenarios.json')
  const data = JSON.parse(fs.readFileSync(dataFile, 'utf8'))
  const model = modelFrom(kind, arm)
  const predictions = []
  for (const sc of data.scenarios) predictions.push(await predict(sc, arm, model))
  const hasKey = data.scenarios.every(s => s.expected)
  const rows = hasKey ? data.scenarios.map((sc, i) => scoreScenario(sc, predictions[i])) : null
  const out = {
    arm, model: kind, data: path.basename(dataFile), dataSha256: sha(fs.readFileSync(dataFile)), level: data.level || null, engine: R.VERSION,
    note: arm === 'llm' && !model ? '未執行：純 LLM 臂需要真實模型回應（--model live 或 replay）' : undefined,
    summary: rows ? summarize(rows) : null,
    modelNeededMessages: arm === 'hybrid' ? predictions.reduce((s, p) => s + (p.modelNeeded || 0), 0) : undefined,
    totalMessages: data.scenarios.reduce((s, x) => s + x.messages.length, 0),
    failures: rows ? rows.filter(r => !r.main).map(r => ({ id: r.id, title: r.title, kcalOk: r.kcalOk, statusOk: r.statusOk, falseWrites: r.falseWrites, missedConfirmed: r.missedConfirmed, questionsOk: r.questionsOk, alertsOk: r.alertsOk, actionDiff: r.actionDiff, error: r.error })) : null,
    rows, predictions
  }
  const text = JSON.stringify(out, null, 1)
  const file = opt('out'); if (file) fs.writeFileSync(file, text)
  console.log(JSON.stringify({ arm: out.arm, model: out.model, data: out.data, summary: out.summary, modelNeededMessages: out.modelNeededMessages, totalMessages: out.totalMessages, failures: out.failures && out.failures.map(f => f.id + ' ' + f.title), note: out.note, predictionsSha256: sha(JSON.stringify(predictions)) }, null, 1))
}
main().catch(e => { console.error(e.message); process.exit(1) })
