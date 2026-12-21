/*
 * hybrid.js — 混合式：本地規則優先，只有規則留下「無法解讀的餵食子句」時才呼叫模型。
 * 限制：每則訊息最多 1 次模型呼叫；上下文只含本則訊息、寵物清單、最多 5 筆近期事件摘要，總長上限 1500 字元。
 * 模型只回「抽取候選」（誰、吃什麼、多少、原文引句）；關係判斷、狀態與熱量仍由 reconcile.js 決定。
 * 候選逐欄驗證：引句必須真的出現在訊息裡、數字與單位必須出現在引句裡、寵物須在清單內、品項類別須在列舉內、
 * 角色須與引句動詞相符（「給／餵…吃」不算吃下，模型不得提高攝取確定度）、餵食者須出現在訊息或為傳訊者、否定與「打算」須與引句一致；不合格整筆拒絕並記錄原因。
 * 詞典外品項一律記為 other（模型給的類別只存為 aiKey 建議），熱量不由模型提供。
 */
'use strict'
const { RE, extractMessage, normalize, cnToNumber, ITEM_NOUNS, PERSONS, unitNorm } = require('./extract.js')
const R = require('./reconcile.js')

const LIMITS = { callsPerMessage: 1, maxContextChars: 1500, maxCandidates: 5 }
const KEYS = [...new Set([...ITEM_NOUNS.map(x => x[1]), 'other'])] // other：詞典外的人類食物等，熱量一律未知
const UNITS = ['g', '罐', '包', '條', '塊', '匙', '湯匙', '茶匙', '杯', '顆', '粒', '片', '根', '份', '碗', '袋', '支']

function buildContext (state, msg) {
  const recent = state.events.filter(R.visible).slice(-LIMITS.maxCandidates).map(e => `${e.id}:${e.pet || '?'}/${e.item ? (e.item.brand || '') + e.item.noun : '?'}/${(R.primaryQty(e) || {}).value ?? '?'}${(R.primaryQty(e) || {}).unit || ''}/${e.reporters.join('+')}`)
  const ctx = {
    task: '從家人訊息抽取寵物餵食提及。只能引用訊息原文，不可補造數字。沒有就回空陣列。',
    pets: state.pets, sender: msg.sender, message: String(msg.text || '').slice(0, 400), recent,
    schema: { mentions: [{ quote: '訊息中的原文片段', pet: 'pets 之一或 null', item_key: KEYS.join('|'), item_noun: '原文品項詞', qty_value: '數字或 null', qty_unit: UNITS.join('|') + '|null', role: 'given|served|eaten', feeder: '餵食者稱謂或 null', planned: 'boolean' }] }
  }
  let s = JSON.stringify(ctx)
  while (s.length > LIMITS.maxContextChars && ctx.recent.length) { ctx.recent.shift(); s = JSON.stringify(ctx) }
  return { ctx, text: s }
}

function numbersIn (quote) {
  const n = normalize(quote).text
  const out = (n.match(/\d+(?:\.\d+)?/g) || []).map(Number)
  if (/半/.test(quote)) out.push(0.5)
  const cn = quote.match(/[一二兩三四五六七八九十百千]+/g) || []
  for (const c of cn) { const v = cnToNumber(c); if (Number.isFinite(v)) out.push(v) }
  return out
}

function validateCandidate (c, msg, state) {
  const why = []
  const text = String(msg.text || '')
  if (!c || typeof c !== 'object') return { ok: false, why: ['not_object'] }
  if (typeof c.quote !== 'string' || !c.quote || !text.includes(c.quote)) why.push('quote_not_in_message')
  if (c.pet != null && !state.pets.includes(c.pet)) why.push('pet_not_in_list')
  if (c.pet != null && c.quote && !c.quote.includes(c.pet) && !/牠|它|他|她/.test(c.quote) && state.pets.length > 1) why.push('pet_not_in_quote')
  if (!KEYS.includes(c.item_key)) why.push('item_key_invalid')
  if (c.item_noun && c.quote && !c.quote.includes(c.item_noun)) why.push('item_not_in_quote')
  if (c.qty_value != null) {
    if (!(typeof c.qty_value === 'number' && isFinite(c.qty_value) && c.qty_value > 0 && c.qty_value < 10000)) why.push('qty_invalid')
    else if (!numbersIn(c.quote || '').some(v => Math.abs(v - c.qty_value) < 1e-9)) why.push('qty_not_in_quote')
    if (!UNITS.includes(unitNorm(c.qty_unit))) why.push('unit_invalid')
  }
  if (c.qty_value != null && c.quote && UNITS.includes(unitNorm(c.qty_unit)) && !unitInQuote(c.quote, unitNorm(c.qty_unit))) why.push('unit_not_in_quote')
  if (!['given', 'served', 'eaten'].includes(c.role)) why.push('role_invalid')
  else if (c.quote && !ROLE_VERB[c.role].test(c.quote)) why.push('role_not_in_quote')
  if (c.feeder != null && c.feeder !== '我' && c.feeder !== msg.sender && !(PERSONS.includes(c.feeder) && text.includes(c.feeder))) why.push('feeder_not_in_message')
  if (c.quote && RE.negated.test(c.quote) && !RE.leftoverUnknown.test(c.quote)) why.push('negated_in_quote')
  if (c.quote && !!c.planned !== RE.planned.test(c.quote)) why.push('tense_mismatch')
  return { ok: !why.length, why }
}

// eaten 與 extract.js 同一判斷：某個子句有「吃」且沒有「餵／給」才算吃下（「給小橘吃了」是給了，攝取仍是估計；K-024）
const eatenClause = q => q.split(/[，,。；;！!？?]/).some(c => RE.eatenVerb.test(c) && !RE.given.test(c))
const ROLE_VERB = { eaten: { test: eatenClause }, given: /餵|給/, served: /放|倒|裝|添|開/ }
function unitInQuote (quote, unit) {
  const n = normalize(quote).text
  return unit === 'g' ? /克|g|G/.test(n) : n.includes(unit)
}
const inLexicon = noun => !!noun && ITEM_NOUNS.some(([n]) => noun.includes(n))
function toMention (c, msg) {
  const start = msg.text.indexOf(c.quote)
  const feeder = c.feeder === '我' || !c.feeder ? (c.role === 'eaten' ? null : msg.sender) : c.feeder
  const qty = c.qty_value != null ? { value: c.qty_value, unit: unitNorm(c.qty_unit) } : null
  return {
    kind: 'feeding', msgId: msg.id, sender: msg.sender, pet: c.pet || null, petExplicit: !!c.pet, item: inLexicon(c.item_noun) ? { noun: c.item_noun, key: c.item_key, brand: null } : { noun: c.item_noun || '（未說明）', key: 'other', brand: null, unknown: true, aiKey: c.item_key },
    qty: c.role === 'eaten' ? null : qty, eatenQty: c.role === 'eaten' ? qty : null, role: c.role, feeder, feederSelf: feeder === msg.sender, feederStated: !!feeder && c.role !== 'eaten',
    label: null, ratio: null, leftover: null, planned: !!c.planned, fromModel: true,
    evidence: [{ quote: c.quote, start, end: start + c.quote.length }]
  }
}

/* ---------- P1：跨訊息、跨成員的關係候選 ----------
 * 何時呼叫（不只看詞典外食物）：本則訊息造成「關係不明」的問題（可能重複、剩食對象、寵物不明、共食分配、矛盾）、
 * 更正找不到對象、或訊息內線索互相衝突（例：同時說「同一次」與「又／另外」）。每則訊息與抽取呼叫共用 1 次額度。
 * 模型只回 { relations:[{ event_ids, type, evidence:[原文引句], missing:[缺的資訊], suggested_question }] }；
 * 通過驗證者只附到對應問題（q.ai），不修改資料庫、不改事件、不提供份量或營養數字。 */
const REL_TYPES = ['same_event', 'different_event', 'correction', 'supplement', 'unrelated']
const MISSING = ['quantity', 'feeder', 'pet', 'time', 'item', 'label', 'same_or_different', 'allocation']
const REL_CODES = ['possible_duplicate', 'target_ambiguous', 'pet_unknown', 'allocation_unknown', 'conflict']

function relationTriggers (state, ex, res) {
  const touched = new Set(res.actions.flatMap(a => a.eventIds))
  const qs = R.openQuestions(state).filter(q => REL_CODES.includes(q.code) && q.eventIds.some(id => touched.has(id)))
  const why = [...new Set(qs.map(q => q.code))]
  if (res.actions.some(a => a.type === 'ignored' && /correction_without_target|pet_correction_without_target/.test(a.detail || ''))) why.push('correction_without_target')
  const c = ex.cues
  if ((c.isSame && c.additional) || (c.correction && c.additional) || (c.notSame && c.dupRef)) why.push('cue_conflict')
  return { why, questions: qs }
}

function buildRelationContext (state, msg, qs) {
  const ids = [...new Set(qs.flatMap(q => q.eventIds))]
  const recent = state.events.filter(R.visible).slice(-LIMITS.maxCandidates).map(e => e.id)
  const pick = [...new Set([...ids, ...recent])].slice(0, LIMITS.maxCandidates)
  const evs = pick.map(id => state.events.find(e => e.id === id)).filter(Boolean).map(e => ({
    id: e.id, pet: e.pet, item: e.item ? (e.item.brand || '') + e.item.noun : null, qty: R.primaryQty(e), feeder: e.feeder, reporters: e.reporters, at: e.firstTs.slice(11, 16), feedDate: e.feedDate,
    quotes: e.evidence.map(x => x.quote).filter(Boolean).slice(0, 2)
  }))
  const ctx = {
    task: '判斷這則家人訊息與既有餵食事件的關係。只能引用訊息或事件的原文；不可補造份量、熱量或營養；不要給答案，只指出缺什麼資訊並建議一個最關鍵的提問。',
    pets: state.pets, sender: msg.sender, message: String(msg.text || '').slice(0, 300), open_questions: qs.map(q => ({ code: q.code, event_ids: q.eventIds })), events: evs,
    schema: { relations: [{ event_ids: ['事件 id'], type: REL_TYPES.join('|'), evidence: ['原文引句'], missing: MISSING.join('|'), suggested_question: '≤60 字，不含新數字' }] }
  }
  let s = JSON.stringify(ctx)
  while (s.length > LIMITS.maxContextChars && ctx.events.length > ids.length) { ctx.events.pop(); s = JSON.stringify(ctx) }
  while (s.length > LIMITS.maxContextChars && ctx.events.some(e => e.quotes.length)) { for (const e of ctx.events) e.quotes = e.quotes.slice(0, -1); s = JSON.stringify(ctx) }
  return { ctx, text: s }
}

function validateRelation (c, msg, ctx) {
  const why = []
  if (!c || typeof c !== 'object') return { ok: false, why: ['not_object'] }
  const known = new Set(ctx.events.map(e => e.id))
  if (!Array.isArray(c.event_ids) || !c.event_ids.length || !c.event_ids.every(id => known.has(id))) why.push('event_ids_invalid')
  if (!REL_TYPES.includes(c.type)) why.push('type_invalid')
  const sources = [String(msg.text || ''), ...ctx.events.flatMap(e => e.quotes)]
  if (!Array.isArray(c.evidence) || !c.evidence.length || !c.evidence.every(q => typeof q === 'string' && q && sources.some(s => s.includes(q)))) why.push('evidence_not_in_source')
  if (c.missing != null && (!Array.isArray(c.missing) || !c.missing.every(m => MISSING.includes(m)))) why.push('missing_invalid')
  const sq = c.suggested_question
  if (sq != null) {
    if (typeof sq !== 'string' || sq.length > 60) why.push('question_invalid')
    else {
      // 正規化後的阿拉伯數字（含「三十克」這類量詞前的中文數字）；「同一次」的「一」不算份量
      const digits = x => (normalize(x).text.match(/\d+(?:\.\d+)?/g) || []).map(Number)
      const allowed = new Set(sources.flatMap(digits).map(String))
      if (digits(sq).some(v => !allowed.has(String(v)))) why.push('question_invents_number')
      if (/大卡|kcal|卡路里|熱量是/.test(sq) && !/大卡|kcal/.test(sources.join(''))) why.push('question_invents_nutrition')
    }
  }
  return { ok: !why.length, why }
}

async function proposeRelations (state, msg, ex, res, modelCall, audit) {
  const trig = relationTriggers(state, ex, res)
  if (!trig.why.length) return
  audit.relationTriggers = trig.why
  if (audit.modelCalled) { audit.relationSkipped = 'call_budget_used'; return }
  if (!modelCall) { audit.route = audit.route === 'local' ? 'relation_model_needed' : audit.route; return }
  const { ctx, text } = buildRelationContext(state, msg, trig.questions)
  audit.modelCalled = true; audit.contextChars += text.length; state.modelCalls++; state.modelChars += text.length
  audit.relationAccepted = 0; audit.relationRejected = []
  try {
    let out = await modelCall(text, ctx)
    if (typeof out === 'string') out = JSON.parse(out.replace(/^```(?:json)?|```$/g, '').trim())
    state.aiSuggestions = state.aiSuggestions || {}
    for (const c of ((out && out.relations) || []).slice(0, LIMITS.maxCandidates)) {
      const v = validateRelation(c, msg, ctx)
      if (!v.ok) { audit.relationRejected.push({ candidate: c, why: v.why }); continue }
      const q = trig.questions.find(x => c.event_ids.every(id => x.eventIds.includes(id))) || trig.questions.find(x => c.event_ids.some(id => x.eventIds.includes(id)))
      const key = q ? q.id : 'msg:' + msg.id
      state.aiSuggestions[key] = { type: c.type, eventIds: c.event_ids, evidence: c.evidence, missing: c.missing || [], suggestedQuestion: c.suggested_question || null, source: 'model', msgId: msg.id }
      audit.relationAccepted++
    }
    audit.route = audit.relationAccepted ? 'relation_suggested' : 'relation_no_valid_candidate'
  } catch (err) { audit.route = 'relation_model_error'; audit.error = String(err && err.message || err).slice(0, 200) }
}

/* modelCall(contextText, contextObj) → Promise<string|object>；未提供時降級為純規則並記錄「需要但未呼叫」 */
async function applyMessageHybrid (state, msg, { modelCall } = {}) {
  const ex = extractMessage(msg, { pets: state.pets })
  const audit = { route: 'local', residual: ex.residual.map(r => r.quote), modelCalled: false, accepted: 0, rejected: [], contextChars: 0 }
  if (ex.residual.length) {
    audit.route = 'model_needed'
    if (modelCall) {
      const { ctx, text } = buildContext(state, msg)
      audit.modelCalled = true; audit.contextChars = text.length
      state.modelCalls++; state.modelChars += text.length
      try {
        let out = await modelCall(text, ctx)
        if (typeof out === 'string') out = JSON.parse(out.replace(/^```(?:json)?|```$/g, '').trim())
        for (const c of (out && out.mentions) || []) {
          const v = validateCandidate(c, msg, state)
          const overlaps = m => m.evidence.some(e => e.quote && c.quote && (e.quote.includes(c.quote) || c.quote.includes(e.quote)))
          const clash = ex.mentions.filter(overlaps)
          // 規則已抽到的提及優先；只有「詞典外食物」的規則提及可被合格候選取代（仍標詞典外、熱量未知）
          if (v.ok && clash.every(m => m.item && m.item.unknown)) { ex.mentions = ex.mentions.filter(m => !clash.includes(m)); ex.mentions.push(toMention(c, msg)); audit.accepted++; if (clash.length) audit.replacedUnknown = (audit.replacedUnknown || 0) + clash.length } else audit.rejected.push({ candidate: c, why: v.ok ? ['overlaps_rule_mention'] : v.why })
        }
        audit.route = audit.accepted ? 'model_merged' : 'model_no_valid_candidate'
      } catch (err) { audit.route = 'model_error'; audit.error = String(err && err.message || err).slice(0, 200) }
    }
  }
  const res = R.applyExtracted(state, ex)
  await proposeRelations(state, msg, ex, res, modelCall, audit)
  res.audit = audit
  return res
}

module.exports = { applyMessageHybrid, validateCandidate, validateRelation, buildContext, buildRelationContext, relationTriggers, LIMITS, REL_TYPES }
