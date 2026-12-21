/*
 * ledger.js — 對帳後飲食手帳的呈現（LINE 文字與網頁共用同一份 view）
 * 四種狀態：已確認／待確認／矛盾／份量未知；另列「打算（未計入）」與重複餵食提醒。
 * 「當天已確認熱量」只加總已確認且熱量可算的事件；待確認只列範圍，不混入合計。
 */
'use strict'
const R = require('./reconcile.js')

const BASIS_ZH = { stated: '回報吃下的量', ratio: '投放量×實吃比例', served_minus_leftover: '投放量−剩下', served_assumed_eaten: '投放量（假設吃完）', given_assumed_eaten: '餵食量（假設吃完）', served_or_eaten_unknown: '投放或吃下不明', leftover_unknown: '剩下多少不明', leftover_unit_mismatch: '剩食單位不合', unknown: '未知' }
const ACTION_ZH = { new: '新增', duplicate: '重複回報', possible_duplicate: '可能重複', supplement: '補充資訊', correction: '更正', conflict: '矛盾', retraction: '撤回', planned: '打算', answer: '回答確認', label_info: '熱量標示' }
const ROLE_ZH = { report: '回報', duplicate: '重複回報', supplement: '補充', correction: '更正', conflict: '矛盾說法', retraction: '撤回' }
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

const esc = x => String(x == null ? '' : x).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]))
/* 網頁片段：與 renderLine 用同一份 view；所有文字皆跳脫 */
function renderHtml (view) {
  const chip = { confirmed: ['ok', '✅'], pending: ['wait', '⏳'], conflict: ['bad', '⚠️'], quantity_unknown: ['unk', '❓'], planned: ['plan', '🕒'] }
  let h = ''
  for (const [pet, v] of Object.entries(view.byPet)) {
    h += `<section class="pet"><h3>🐾 ${esc(pet)}<span class="total">已確認 <b>${esc(v.confirmedKcal)}</b> kcal</span></h3>`
    if (!v.confirmedKcalComplete) h += `<p class="hint">另有 ${esc(v.unknownKcalCount)} 筆已確認但熱量未知</p>`
    for (const k of ['confirmed', 'pending', 'conflict', 'quantity_unknown', 'planned']) {
      for (const r of v.sections[k]) {
        const ev = r.evidence.map(e => `<li><span class="who">${esc(e.sender)}</span>「${esc(e.quote)}」<span class="role">${esc(ROLE_ZH[e.role] || e.role)}</span></li>`).join('')
        h += `<article class="row ${chip[k][0]}"><div class="head"><span class="chip">${chip[k][1]} ${esc(r.statusZh)}</span><b>${esc(r.item ? r.item.name : '食物')}</b> ${esc(qtyZh(r.eaten || r.given || r.served))}<span class="kcal">${r.kcal != null ? esc(r.kcal) + ' kcal' : '熱量未知'}</span></div>`
        h += `<div class="meta">${r.served ? '投放 ' + esc(qtyZh(r.served)) + '・' : ''}${r.given ? '餵 ' + esc(qtyZh(r.given)) + '・' : ''}實吃依據：${esc(BASIS_ZH[r.eatenBasis] || r.eatenBasis)}・回報 ${esc(r.reporters.join('、'))}</div><details><summary>原文證據</summary><ul>${ev}</ul></details></article>`
      }
    }
    h += '</section>'
  }
  for (const a of view.alerts) h += `<p class="alert">🔔 ${esc(a.text)}</p>`
  if (view.questions.length) h += '<div class="qs"><h4>請幫忙確認</h4>' + view.questions.slice(0, 2).map(q => `<div class="q"><p>${esc(q.text)}</p>${(q.options || []).map(o => `<button>${esc(o.label)}</button>`).join('')}</div>`).join('') + '</div>'
  return h
}

module.exports = { buildView, renderLine, renderHtml, STATUS_ZH, ACTION_ZH, BASIS_ZH }
