/*
 * ledger.js — 對帳後飲食手帳的呈現（LINE 文字與網頁共用同一份 view）
 * 四種狀態：已確認／待確認／矛盾／份量未知；另列「打算（未計入）」與重複餵食提醒。
 * 「當天已確認熱量」只加總已確認且熱量可算的事件；待確認只列範圍，不混入合計。
 */
'use strict'
const R = require('./reconcile.js')

const STATUS_ZH = { confirmed: '已確認', pending: '待確認', conflict: '矛盾', quantity_unknown: '份量未知', planned: '打算（未計入）' }

function buildView (state) {
  const live = state.events.filter(e => R.visible(e) || e.lifecycle === 'planned')
  const pets = [...new Set([...state.pets, ...live.map(e => e.pet).filter(Boolean)])]
  const byPet = {}
  for (const p of [...pets, null]) {
    const evs = live.filter(e => e.pet === p)
    if (p === null && !evs.length) continue
    const sec = { confirmed: [], pending: [], conflict: [], quantity_unknown: [], planned: [] }
    for (const e of evs) sec[e.status] && sec[e.status].push(row(e))
    const confirmedKcal = round(sec.confirmed.reduce((s, r) => s + (r.kcal || 0), 0))
    const unknownKcalCount = sec.confirmed.filter(r => r.kcal == null).length
    const pendKcal = [...sec.pending, ...sec.conflict].map(r => r.kcal).filter(x => x != null)
    byPet[p || '未指定'] = { confirmedKcal, confirmedKcalComplete: unknownKcalCount === 0, unknownKcalCount, pendingKcalMax: round(pendKcal.reduce((a, b) => a + b, 0)), sections: sec }
  }
  return { version: R.VERSION, byPet, alerts: alerts(state), questions: R.openQuestions(state) }
}
function round (x) { return Math.round(x * 100) / 100 }
function row (e) {
  return {
    id: e.id, pet: e.pet, item: e.item ? { key: e.item.key, name: (e.item.brand || '') + e.item.noun } : null, status: e.status, statusZh: STATUS_ZH[e.status],
    feeder: e.feeder, reporters: e.reporters, given: e.given, served: e.served, eaten: e.eaten, eatenBasis: e.eatenBasis,
    label: e.label ? { kcal: e.label.kcal, per: e.label.per, unit: e.label.unit, source: e.label.source } : null, kcal: e.kcal, kcalReason: e.kcalReason,
    evidence: e.evidence, relations: e.relations, history: e.history
  }
}
function alerts (state) {
  const ev = state.events.filter(e => R.visible(e) && !e.flags.possibleDuplicateOf && e.item)
  const out = []
  for (let i = 0; i < ev.length; i++) {
    for (let j = i + 1; j < ev.length; j++) {
      const a = ev[i]; const b = ev[j]
      if (a.pet && a.pet === b.pet && a.item.key === b.item.key && Math.abs(Date.parse(a.firstTs) - Date.parse(b.firstTs)) <= R.CFG.alertWindowMin * 60000) { out.push({ code: 'repeat_feeding', pet: a.pet, eventIds: [a.id, b.id], text: `${a.pet} 在 ${R.CFG.alertWindowMin} 分鐘內吃了兩次${a.item.noun}（${a.feeder || a.reporters[0]}、${b.feeder || b.reporters[0]}）` }) }
    }
  }
  return out
}

const qtyZh = q => q ? (q.value + (q.unit === 'g' ? '克' : q.unit)) : '份量未知'
function renderLine (view) {
  const L = []
  for (const [pet, v] of Object.entries(view.byPet)) {
    L.push(`🐾 ${pet}｜已確認 ${v.confirmedKcal} kcal${v.confirmedKcalComplete ? '' : `（另有 ${v.unknownKcalCount} 筆熱量未知）`}`)
    for (const [k, icon] of [['confirmed', '✅'], ['pending', '⏳'], ['conflict', '⚠️'], ['quantity_unknown', '❓'], ['planned', '🕒']]) {
      for (const r of v.sections[k]) L.push(`${icon} ${r.statusZh}・${r.item ? r.item.name : '食物'} ${qtyZh(r.eaten || r.given || r.served)}${r.kcal != null ? `｜${r.kcal} kcal` : ''}｜${r.reporters.join('、')}`)
    }
  }
  for (const a of view.alerts) L.push('🔔 ' + a.text)
  if (view.questions.length) L.push('— 請幫忙確認 —', ...view.questions.slice(0, 2).map((q, i) => `${i + 1}. ${q.text}`))
  L.push('待確認、矛盾與份量未知不計入合計。')
  return L.join('\n')
}

module.exports = { buildView, renderLine, STATUS_ZH }
