/*
 * hybrid.js — 混合式：本地規則優先，只有規則留下「無法解讀的餵食子句」時才呼叫模型。
 * 限制：每則訊息最多 1 次模型呼叫；上下文只含本則訊息、寵物清單、最多 5 筆近期事件摘要，總長上限 1500 字元。
 * 模型只回「抽取候選」（誰、吃什麼、多少、原文引句）；關係判斷、狀態與熱量仍由 reconcile.js 決定。
 * 候選逐欄驗證：引句必須真的出現在訊息裡、數字必須出現在引句裡、寵物須在清單內、品項類別須在列舉內；不合格整筆拒絕並記錄原因。
 */
'use strict'
const { extractMessage, normalize, cnToNumber, ITEM_NOUNS, PERSONS, unitNorm } = require('./extract.js')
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
  if (!['given', 'served', 'eaten'].includes(c.role)) why.push('role_invalid')
  if (c.feeder != null && !PERSONS.includes(c.feeder) && c.feeder !== msg.sender) why.push('feeder_invalid')
  return { ok: !why.length, why }
}

function toMention (c, msg) {
  const start = msg.text.indexOf(c.quote)
  const feeder = c.feeder === '我' || !c.feeder ? (c.role === 'eaten' ? null : msg.sender) : c.feeder
  const qty = c.qty_value != null ? { value: c.qty_value, unit: unitNorm(c.qty_unit) } : null
  return {
    kind: 'feeding', msgId: msg.id, sender: msg.sender, pet: c.pet || null, petExplicit: !!c.pet, item: { noun: c.item_noun || c.item_key, key: c.item_key, brand: null },
    qty: c.role === 'eaten' ? null : qty, eatenQty: c.role === 'eaten' ? qty : null, role: c.role, feeder, feederSelf: feeder === msg.sender, feederStated: !!feeder && c.role !== 'eaten',
    label: null, ratio: null, leftover: null, planned: !!c.planned, fromModel: true,
    evidence: [{ quote: c.quote, start, end: start + c.quote.length }]
  }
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
          if (v.ok && !ex.mentions.some(m => m.evidence.some(e => e.quote && c.quote && (e.quote.includes(c.quote) || c.quote.includes(e.quote))))) { ex.mentions.push(toMention(c, msg)); audit.accepted++ } else audit.rejected.push({ candidate: c, why: v.ok ? ['overlaps_rule_mention'] : v.why })
        }
        audit.route = audit.accepted ? 'model_merged' : 'model_no_valid_candidate'
      } catch (err) { audit.route = 'model_error'; audit.error = String(err && err.message || err).slice(0, 200) }
    }
  }
  const res = R.applyExtracted(state, ex)
  res.audit = audit
  return res
}

module.exports = { applyMessageHybrid, validateCandidate, buildContext, LIMITS }
