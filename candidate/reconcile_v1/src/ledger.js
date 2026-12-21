/*
 * ledger.js — 對帳後飲食手帳的呈現（LINE 文字與網頁共用同一份 view）
 * 0.4 分區（P0-9，不混為一談）：已確認吃下・熱量已知／已確認吃下・熱量未知或待核／估計攝取（只知投放或餵食量）／
 * 份量未知／待確認／矛盾；另列「打算（未計入）」與重複餵食提醒。
 * 「已確認熱量」只加總第一區；估計熱量另列，不混入合計。
 */
'use strict'
const R = require('./reconcile.js')

const BASIS_ZH = { stated: '回報吃下的量', ratio: '投放量×實吃比例', served_minus_leftover: '投放量−剩下', served_only: '只知投放量（未確認吃完）', given_only: '只知餵食量（未確認吃完）', ratio_invalid: '比例不合理', leftover_exceeds_served: '剩下比投放多', served_or_eaten_unknown: '投放或吃下不明', leftover_unknown: '剩下多少不明', leftover_unit_mismatch: '剩食單位不合', unknown: '未知' }
const ACTION_ZH = { new: '新增', duplicate: '重複回報', possible_duplicate: '可能重複', supplement: '補充資訊', correction: '更正', conflict: '矛盾', retraction: '撤回', planned: '打算', answer: '回答確認', label_info: '熱量標示' }
const ROLE_ZH = { report: '回報', duplicate: '重複回報', supplement: '補充', correction: '更正', conflict: '矛盾說法', retraction: '撤回' }
const STATUS_ZH = { confirmed: '已確認', pending: '待確認', conflict: '矛盾', planned: '打算（未計入）' }
const SECTION_ZH = { eaten_known: '已確認吃下', eaten_kcal_unknown: '已確認吃下・熱量未知／待核', estimated: '估計攝取（未確認吃完）', intake_unknown: '份量未知', pending: '待確認', conflict: '矛盾', planned: '打算（未計入）' }
const SECTIONS = Object.keys(SECTION_ZH)
function sectionOf (e) {
  if (e.status !== 'confirmed') return e.status
  if (e.intake === 'unknown') return 'intake_unknown'
  if (e.intake === 'estimated') return 'estimated'
  return e.kcalStatus === 'known' ? 'eaten_known' : 'eaten_kcal_unknown'
}
// 熱量計入哪一欄：confirmed 只收「紀錄已確認＋攝取已確認＋熱量已知」；其餘可算出熱量的已確認紀錄列為估計
function kcalBucket (e) {
  if (e.status !== 'confirmed' || e.kcal == null) return null
  return e.intake === 'confirmed' && e.kcalStatus === 'known' ? 'confirmed' : 'estimated'
}

function buildView (state) {
  const live = state.events.filter(e => R.visible(e) || e.lifecycle === 'planned')
  const pets = [...new Set([...state.pets, ...live.map(e => e.pet).filter(Boolean)])]
  const byPet = {}
  for (const p of [...pets, null]) {
    const evs = live.filter(e => e.pet === p)
    if (p === null && !evs.length) continue
    const sec = Object.fromEntries(SECTIONS.map(k => [k, []]))
    for (const e of evs) sec[sectionOf(e)].push(row(e))
    const sum = b => round(evs.filter(e => kcalBucket(e) === b).reduce((s, e) => s + e.kcal, 0))
    const unknownKcalCount = sec.eaten_kcal_unknown.length
    byPet[p || '未指定'] = { confirmedKcal: sum('confirmed'), estimatedKcal: sum('estimated'), confirmedKcalComplete: unknownKcalCount === 0 && !sec.estimated.length && !sec.intake_unknown.length, unknownKcalCount, estimatedCount: sec.estimated.length, intakeUnknownCount: sec.intake_unknown.length, pendingCount: sec.pending.length + sec.conflict.length, sections: sec }
  }
  // 依 Asia/Taipei 餵食日（含補登）分日
  const byDate = {}
  for (const e of live) {
    const b = kcalBucket(e); if (!b || !e.pet) continue
    const d = (byDate[e.feedDate] = byDate[e.feedDate] || {}); const x = (d[e.pet] = d[e.pet] || { confirmedKcal: 0, estimatedKcal: 0 })
    x[b + 'Kcal'] = round(x[b + 'Kcal'] + e.kcal)
  }
  return { version: R.VERSION, byPet, byDate, alerts: alerts(state), questions: R.openQuestions(state) }
}
function round (x) { return Math.round(x * 100) / 100 }
function row (e) {
  return {
    id: e.id, pet: e.pet, item: e.item ? { key: e.item.key, name: (e.item.brand || '') + e.item.noun } : null, status: e.status, statusZh: STATUS_ZH[e.status],
    section: sectionOf(e), sectionZh: SECTION_ZH[sectionOf(e)], intake: e.intake, estimate: e.estimate, feedDate: e.feedDate, backfilled: e.backfilled,
    feeder: e.feeder, reporters: e.reporters, given: e.given, served: e.served, eaten: e.eaten, eatenBasis: e.eatenBasis,
    label: e.label ? { kcal: e.label.kcal, per: e.label.per, unit: e.label.unit, source: e.label.source, userChecked: e.label.userChecked } : null, kcal: e.kcal, kcalReason: e.kcalReason, kcalStatus: e.kcalStatus,
    evidence: e.evidence, relations: e.relations, history: e.history
  }
}
function alerts (state) {
  const ev = state.events.filter(e => R.visible(e) && !e.flags.possibleDuplicateOf && e.item)
  const out = []
  for (let i = 0; i < ev.length; i++) {
    for (let j = i + 1; j < ev.length; j++) {
      const a = ev[i]; const b = ev[j]
      if (a.pet && a.pet === b.pet && a.item.key === b.item.key && !a.backfilled && !b.backfilled && a.feedDate === b.feedDate && Math.abs(Date.parse(a.firstTs) - Date.parse(b.firstTs)) <= R.CFG.alertWindowMin * 60000) { out.push({ code: 'repeat_feeding', pet: a.pet, eventIds: [a.id, b.id], text: `${a.pet} 在 ${R.CFG.alertWindowMin} 分鐘內吃了兩次${a.item.noun}（${a.feeder || a.reporters[0]}、${b.feeder || b.reporters[0]}）` }) }
    }
  }
  return out
}

const qtyZh = q => q ? (q.value + (q.unit === 'g' ? '克' : q.unit)) : '份量未知'
function renderLine (view) {
  const L = []
  for (const [pet, v] of Object.entries(view.byPet)) {
    L.push(`🐾 ${pet}｜已確認吃下 ${v.confirmedKcal} kcal${v.estimatedKcal ? `｜估計另有 ${v.estimatedKcal} kcal` : ''}${v.unknownKcalCount ? `（${v.unknownKcalCount} 筆熱量未知）` : ''}`)
    for (const [k, icon] of [['eaten_known', '✅'], ['eaten_kcal_unknown', '✅'], ['estimated', '🥣'], ['intake_unknown', '❓'], ['pending', '⏳'], ['conflict', '⚠️'], ['planned', '🕒']]) {
      for (const r of v.sections[k]) L.push(`${icon} ${r.sectionZh}・${r.item ? r.item.name : '食物'} ${qtyZh(r.eaten || r.estimate || r.given || r.served)}${r.kcal != null ? `｜${r.kcal} kcal${r.kcalStatus === 'unverified' ? '（標示待核）' : ''}` : ''}${r.backfilled ? `｜補登 ${r.feedDate}` : ''}｜${r.reporters.join('、')}`)
    }
  }
  for (const a of view.alerts) L.push('🔔 ' + a.text)
  if (view.questions.length) L.push('— 請幫忙確認 —', ...view.questions.slice(0, 2).map((q, i) => `${i + 1}. ${q.text}`))
  L.push('只有「已確認吃下」計入合計；估計、待確認、矛盾與份量未知另列。')
  return L.join('\n')
}

const esc = x => String(x == null ? '' : x).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]))
/* 網頁片段：與 renderLine 用同一份 view；所有文字皆跳脫 */
function renderHtml (view) {
  const chip = { eaten_known: ['ok', '✅'], eaten_kcal_unknown: ['ok', '✅'], estimated: ['est', '🥣'], intake_unknown: ['unk', '❓'], pending: ['wait', '⏳'], conflict: ['bad', '⚠️'], planned: ['plan', '🕒'] }
  let h = ''
  for (const [pet, v] of Object.entries(view.byPet)) {
    h += `<section class="pet"><h3>🐾 ${esc(pet)}<span class="total">已確認吃下 <b>${esc(v.confirmedKcal)}</b> kcal</span></h3>`
    if (v.estimatedKcal) h += `<p class="hint">估計另有 ${esc(v.estimatedKcal)} kcal（只知投放／餵食量，或標示待核），不計入合計</p>`
    if (v.unknownKcalCount) h += `<p class="hint">另有 ${esc(v.unknownKcalCount)} 筆已確認吃下但熱量未知</p>`
    for (const k of SECTIONS) {
      for (const r of v.sections[k]) {
        const ev = r.evidence.map(e => `<li><span class="who">${esc(e.sender)}</span>「${esc(e.quote)}」<span class="role">${esc(ROLE_ZH[e.role] || e.role)}</span></li>`).join('')
        h += `<article class="row ${chip[k][0]}"><div class="head"><span class="chip">${chip[k][1]} ${esc(r.sectionZh)}</span><b>${esc(r.item ? r.item.name : '食物')}</b> ${esc(qtyZh(r.eaten || r.estimate || r.given || r.served))}<span class="kcal">${r.kcal != null ? esc(r.kcal) + ' kcal' : '熱量未知'}</span></div>`
        h += `<div class="meta">${r.served ? '投放 ' + esc(qtyZh(r.served)) + '・' : ''}${r.given ? '餵 ' + esc(qtyZh(r.given)) + '・' : ''}實吃依據：${esc(BASIS_ZH[r.eatenBasis] || r.eatenBasis)}・回報 ${esc(r.reporters.join('、'))}</div><details><summary>原文證據</summary><ul>${ev}</ul></details></article>`
      }
    }
    h += '</section>'
  }
  for (const a of view.alerts) h += `<p class="alert">🔔 ${esc(a.text)}</p>`
  if (view.questions.length) h += '<div class="qs"><h4>請幫忙確認</h4>' + view.questions.slice(0, 2).map(q => `<div class="q"><p>${esc(q.text)}</p>${(q.options || []).map(o => `<button>${esc(o.label)}</button>`).join('')}</div>`).join('') + '</div>'
  return h
}

module.exports = { buildView, renderLine, renderHtml, sectionOf, kcalBucket, SECTION_ZH, STATUS_ZH, ACTION_ZH, BASIS_ZH }
