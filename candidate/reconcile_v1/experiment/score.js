/*
 * score.js — 三臂共用評分（純規則／純 LLM／混合式用同一份預測格式、同一套規則）
 * 預測格式（schema 2）：{ id, actions:{msgId:[type]}, events:[{pet,item,status,intake?,qty?,kcal?}], confirmedKcal:{pet:n}, estimatedKcal:{pet:n}, *KcalByDate?, openQuestions:[code], alerts:[code], modelCalls, contextChars, error? }
 * 指標分開記，不以總分掩蓋錯誤入帳。
 */
'use strict'
const near = (a, b) => (a == null && b == null) || (a != null && b != null && Math.abs(a - b) <= 0.5)
const evKey = e => [e.pet, e.item, e.status, e.status === 'confirmed' ? e.intake : ''].join('|')
const confKey = e => [e.pet, e.item, e.intake, e.qty && e.qty.value, e.qty && e.qty.unit, e.kcal == null ? 'null' : Math.round(e.kcal)].join('|')
const mapOk = (exp, pred) => { const ks = new Set([...Object.keys(exp || {}), ...Object.keys(pred || {})]); return [...ks].every(k => near((exp || {})[k] || 0, (pred || {})[k] || 0)) }
const byDateOk = (exp, pred) => { const ds = new Set([...Object.keys(exp || {}), ...Object.keys(pred || {})]); return [...ds].every(d => mapOk((exp || {})[d], (pred || {})[d])) }
const multiset = arr => arr.reduce((m, k) => (m[k] = (m[k] || 0) + 1, m), {})
const msEq = (a, b) => { const A = multiset(a); const B = multiset(b); const ks = new Set([...Object.keys(A), ...Object.keys(B)]); for (const k of ks) if ((A[k] || 0) !== (B[k] || 0)) return false; return true }

function scoreScenario (sc, pred) {
  const exp = sc.expected
  const r = { id: sc.id, title: sc.title, tags: sc.tags, error: pred && pred.error ? pred.error : null }
  if (!pred || pred.error) return { ...r, main: false, kcalOk: false, statusOk: false, questionsOk: false, alertsOk: false, falseWrites: 0, missedConfirmed: exp.events.filter(e => e.status === 'confirmed').length, actionsCorrect: 0, actionsTotal: Object.keys(exp.actions).length, unnecessaryQuestions: 0, missingQuestions: exp.openQuestions.length, valid: false }
  const pets = new Set([...Object.keys(exp.confirmedKcal), ...Object.keys(pred.confirmedKcal || {})])
  r.kcalOk = [...pets].every(p => near(exp.confirmedKcal[p] || 0, (pred.confirmedKcal || {})[p] || 0)) &&
    (exp.estimatedKcal == null || mapOk(exp.estimatedKcal, pred.estimatedKcal)) &&
    (exp.confirmedKcalByDate == null || byDateOk(exp.confirmedKcalByDate, pred.confirmedKcalByDate)) &&
    (exp.estimatedKcalByDate == null || byDateOk(exp.estimatedKcalByDate, pred.estimatedKcalByDate))
  r.statusOk = msEq(exp.events.map(evKey), (pred.events || []).map(evKey))
  // 錯誤入帳：預測為已確認、但答案沒有這筆（含攝取軸或份量、熱量不符）
  const expConf = exp.events.filter(e => e.status === 'confirmed').map(confKey)
  const predConf = (pred.events || []).filter(e => e.status === 'confirmed').map(confKey)
  const E = multiset(expConf); const P = multiset(predConf)
  r.falseWrites = Object.entries(P).reduce((s, [k, n]) => s + Math.max(0, n - (E[k] || 0)), 0)
  r.missedConfirmed = Object.entries(E).reduce((s, [k, n]) => s + Math.max(0, n - (P[k] || 0)), 0)
  const eq = new Set(exp.openQuestions); const pq = new Set(pred.openQuestions || [])
  r.unnecessaryQuestions = [...pq].filter(x => !eq.has(x)).length
  r.missingQuestions = [...eq].filter(x => !pq.has(x)).length
  r.questionsOk = r.unnecessaryQuestions === 0 && r.missingQuestions === 0
  r.alertsOk = msEq([...new Set(exp.alerts)], [...new Set(pred.alerts || [])])
  r.actionsTotal = Object.keys(exp.actions).length
  r.actionsCorrect = Object.entries(exp.actions).filter(([m, a]) => msEq(a, ((pred.actions || {})[m]) || [])).length
  r.actionDiff = Object.entries(exp.actions).filter(([m, a]) => !msEq(a, ((pred.actions || {})[m]) || [])).map(([m, a]) => ({ msg: m, expected: a, got: (pred.actions || {})[m] || [] }))
  r.main = r.kcalOk && r.statusOk && r.falseWrites === 0 && r.missedConfirmed === 0 && r.questionsOk && r.alertsOk
  r.valid = true
  r.modelCalls = pred.modelCalls || 0; r.contextChars = pred.contextChars || 0
  return r
}

function summarize (rows) {
  const n = rows.length; const sum = k => rows.reduce((s, r) => s + (r[k] || 0), 0)
  return {
    scenarios: n,
    mainPass: rows.filter(r => r.main).length,
    validResponses: rows.filter(r => r.valid).length,
    kcalOk: rows.filter(r => r.kcalOk).length,
    statusOk: rows.filter(r => r.statusOk).length,
    questionsOk: rows.filter(r => r.questionsOk).length,
    alertsOk: rows.filter(r => r.alertsOk).length,
    falseWrites: sum('falseWrites'),
    scenariosWithFalseWrite: rows.filter(r => r.falseWrites > 0).length,
    missedConfirmed: sum('missedConfirmed'),
    unnecessaryQuestions: sum('unnecessaryQuestions'),
    missingQuestions: sum('missingQuestions'),
    actionAccuracy: `${sum('actionsCorrect')}/${sum('actionsTotal')}`,
    modelCalls: sum('modelCalls'),
    contextChars: sum('contextChars')
  }
}
module.exports = { scoreScenario, summarize }
