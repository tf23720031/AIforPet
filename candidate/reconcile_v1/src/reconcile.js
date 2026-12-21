/*
 * reconcile.js — 《牠吃對了嗎？》家庭營養對帳核心 reconcile_v1（候選，未上線）
 *
 * 輸入：家人陸續傳來的訊息（文字、語音轉字、包裝照片辨識結果）
 * 輸出：一本「對帳後」的飲食手帳：每筆餵食事件有原文證據、投放量／實吃量、
 *       與其他訊息的關係（新增／重複／補充／更正／矛盾），以及確認狀態。
 *
 * 原則（沿用 ADR-004）：
 *  - 規則先處理；模型只提供「抽取候選」，關係判斷與熱量計算一律由程式完成。
 *  - 有歧義就標「待確認」並產生最少的釐清問題，不猜、不把未知當零、不重複入帳。
 *  - 「已確認」= 系統沒有待解疑點；寫入正式手帳前仍需使用者按確認。
 *  - 0.4：狀態分軸。紀錄（confirmed/pending/conflict）、攝取 intake（confirmed=明說吃下、剩食回推或比例；
 *    estimated=只知投放或餵食量；unknown）、熱量 kcalStatus（known/unverified/label_unknown/label_basis/quantity_unknown）。
 *    已確認熱量只加總「紀錄已確認＋攝取已確認＋熱量已知（照片標示須經人工核對）」。
 */
'use strict'
const { extractMessage } = require('./extract.js')

const VERSION = 'reconcile_v1 0.4.0'
const CFG = {
  dupWindowMin: 90, // 兩則回報相隔多久內視為可能同一次（分鐘）
  alertWindowMin: 60, // 同寵物同類食物在此時間內被餵兩次 → 重複餵食提醒（正式版為 30 分鐘相似提醒，此處對帳用 60）
  refWindowMin: 180, // 更正、補充、撤回可回溯的時間（分鐘）
  maxQuestionsPerMessage: 2,
  tzOffsetMin: 480, // Asia/Taipei（UTC+8，無日光節約）
  // 合理範圍（P0-2）：超出不擋死，列為「數值待核對」；不可能的值（負數、剩食大於投放、比例>1）不能以確認放行
  bounds: { gMax: 1500, unitMax: 10, labelPerKg: [300, 6000], labelPer100g: [30, 600], labelPerUnitMax: 1500 }
}

function newState (opts = {}) {
  return { version: VERSION, pets: opts.pets || [], events: [], labels: {}, log: [], answered: [], seq: 0, modelCalls: 0, modelChars: 0 }
}

const minutes = (a, b) => Math.abs(Date.parse(a) - Date.parse(b)) / 60000
const sig = item => item ? item.key + '|' + (item.brand || '') : null
const sameQty = (a, b) => a && b && a.unit === b.unit && Math.abs(a.value - b.value) < 1e-9
const fmtQty = q => q ? (q.value + (q.unit === 'g' ? ' 克' : ' ' + q.unit)) : '未知'
const visible = e => !['retracted', 'merged', 'fulfilled', 'allocated'].includes(e.lifecycle)
const round4 = x => Math.round(x * 10000) / 10000
function feedDateOf (ts, backDays = 0) { return new Date(Date.parse(ts) + CFG.tzOffsetMin * 60000 - backDays * 86400000).toISOString().slice(0, 10) }

function itemCompatible (a, b) {
  if (!a || !b) return true
  if (a.key !== b.key) return false
  if (a.key === 'other' && a.noun !== b.noun) return false
  if (a.brand && b.brand && a.brand !== b.brand) return false
  return true
}

/* ---------- 熱量與狀態 ---------- */
function eatenOf (e) {
  const base = e.served || e.given
  if (e.eatenStated) {
    if (e.leftover && e.leftover !== 'unknown' && !e.served && !e.given) return { qty: null, basis: 'served_or_eaten_unknown' }
    return { qty: e.eatenStated, basis: 'stated' }
  }
  if (base && e.ratio != null) {
    if (!(e.ratio >= 0 && e.ratio <= 1)) return { qty: null, basis: 'ratio_invalid', estimate: base }
    return { qty: { value: base.value * e.ratio, unit: base.unit }, basis: 'ratio' }
  }
  if (base && e.leftover === 'unknown') return { qty: null, basis: 'leftover_unknown' }
  if (base && e.leftover) {
    if (e.leftover.unit && e.leftover.unit !== base.unit) return { qty: null, basis: 'leftover_unit_mismatch' }
    if (!(e.leftover.value >= 0) || e.leftover.value > base.value + 1e-9) return { qty: null, basis: 'leftover_exceeds_served', estimate: base }
    return { qty: { value: round(base.value - e.leftover.value), unit: base.unit }, basis: 'served_minus_leftover' }
  }
  // 只知投放／餵食量：不等於吃下（P0-1），只當「估計攝取」
  if (base) return { qty: null, basis: e.served ? 'served_only' : 'given_only', estimate: base }
  return { qty: null, basis: 'unknown' }
}
function round (x) { return Math.round(x * 100) / 100 }
function kcalOf (qty, label) {
  if (!qty || !label) return { kcal: null, reason: !qty ? 'quantity_unknown' : 'label_unknown' }
  if (label.gramsPerUnit && qty.unit !== 'g' && label.per !== 'unit') qty = { value: qty.value * label.gramsPerUnit, unit: 'g' }
  if (label.per === 'kg' && qty.unit === 'g') return { kcal: round(qty.value * label.kcal / 1000) }
  if (label.per === '100g' && qty.unit === 'g') return { kcal: round(qty.value * label.kcal / 100) }
  if (label.per === 'unit' && (!label.unit || label.unit === qty.unit)) return { kcal: round(qty.value * label.kcal) }
  return { kcal: null, reason: 'label_basis' }
}
/* 數值合理性（P0-2）：impossible 不可放行；implausible 可由當事人確認後放行 */
function valueIssue (e) {
  const B = CFG.bounds; const bad = (field, value, reason) => ({ field, value, reason })
  for (const [f, q] of [['given', e.given], ['served', e.served], ['eatenStated', e.eatenStated]]) {
    if (!q) continue
    if (!(typeof q.value === 'number' && q.value >= 0) || (q.value === 0 && f !== 'eatenStated')) return bad(f, q, 'impossible')
    if (!e.valueOk && ((q.unit === 'g' && q.value > B.gMax) || (q.unit !== 'g' && q.value > B.unitMax))) return bad(f, q, 'implausible')
  }
  if (e.ratio != null && !(e.ratio >= 0 && e.ratio <= 1)) return bad('ratio', e.ratio, 'impossible')
  const base = e.served || e.given
  if (e.leftover && e.leftover !== 'unknown') {
    if (!(e.leftover.value >= 0)) return bad('leftover', e.leftover, 'impossible')
    if (base && (!e.leftover.unit || e.leftover.unit === base.unit) && e.leftover.value > base.value + 1e-9) return bad('leftover', e.leftover, 'impossible')
  }
  const L = e.label
  if (L) {
    if (!(typeof L.kcal === 'number' && L.kcal > 0)) return bad('label', L.kcal, 'impossible')
    if (!e.valueOk && ((L.per === 'kg' && (L.kcal < B.labelPerKg[0] || L.kcal > B.labelPerKg[1])) || (L.per === '100g' && (L.kcal < B.labelPer100g[0] || L.kcal > B.labelPer100g[1])) || (L.per === 'unit' && L.kcal > B.labelPerUnitMax))) return bad('label', L.kcal, 'implausible')
  }
  return null
}
function refresh (e) {
  const ea = eatenOf(e)
  e.eaten = ea.qty; e.eatenBasis = ea.basis; e.estimate = ea.qty ? null : (ea.estimate || null)
  e.intake = ea.qty ? 'confirmed' : (e.estimate ? 'estimated' : 'unknown')
  const k = kcalOf(e.eaten || e.estimate, e.label); e.kcal = k.kcal; e.kcalReason = k.reason || null
  e.kcalStatus = e.kcal != null ? (e.label && e.label.source === 'photo' && !e.label.userChecked ? 'unverified' : 'known') : (k.reason || 'unknown')
  const vi = valueIssue(e); if (vi) e.flags.valueCheck = vi; else delete e.flags.valueCheck
  if (e.lifecycle === 'planned') e.status = 'planned'
  else if (!visible(e)) e.status = e.lifecycle
  else if (e.flags.conflict) e.status = 'conflict'
  else if (e.flags.possibleDuplicateOf || e.flags.targetAmbiguous || e.flags.petUnknown || e.flags.allocationUnknown || e.flags.valueCheck || e.flags.unknownFood || ea.basis === 'served_or_eaten_unknown') e.status = 'pending'
  else e.status = 'confirmed'
  return e
}

/* ---------- 熱量標示記憶（同款產品跨訊息共用） ---------- */
function rememberLabel (state, item, label, ev) {
  if (!label) return
  const s = item ? sig(item) : null
  if (s) state.labels[s] = { ...label, from: ev }
}
function lookupLabel (state, item) {
  if (!item) return null
  return state.labels[sig(item)] || (!item.brand ? state.labels[item.key + '|'] : null) || null
}

/* ---------- 事件 ---------- */
function makeEvent (state, mt, ex, extra = {}) {
  const e = {
    id: 'E' + (++state.seq), pet: mt.pet, item: mt.item, feeder: mt.feeder || null,
    reporters: [ex.sender], firstTs: ex.ts, slot: ex.cues.slot,
    given: null, served: null, eatenStated: mt.eatenQty || null, leftover: mt.leftover || null, ratio: mt.ratio,
    label: mt.label || lookupLabel(state, mt.item), lifecycle: mt.planned ? 'planned' : 'active',
    feedDate: feedDateOf(ex.ts, ex.cues.dayOffset || 0), backfilled: !!ex.cues.dayOffset,
    flags: mt.item && mt.item.unknown ? { unknownFood: { noun: mt.item.noun } } : {}, evidence: [], relations: [], history: [], ...extra
  }
  if (mt.qty) { if (mt.role === 'served') e.served = mt.qty; else if (mt.role === 'eaten') e.eatenStated = mt.eatenQty || mt.qty; else e.given = mt.qty }
  if (mt.label) rememberLabel(state, mt.item, mt.label, e.id)
  addEvidence(e, ex, mt, 'report')
  state.events.push(e)
  return refresh(e)
}
function addEvidence (e, ex, mt, role) {
  for (const q of (mt && mt.evidence) || []) e.evidence.push({ msgId: ex.msgId, sender: ex.sender, role, ...q })
  if (!mt) e.evidence.push({ msgId: ex.msgId, sender: ex.sender, role, quote: ex.text, start: 0, end: ex.text.length })
}
function primaryQty (e) { return e.given || e.served || e.eatenStated }
function setPrimaryQty (e, q) { if (e.given) e.given = q; else if (e.served) e.served = q; else e.eatenStated = q }

function candidatesFor (state, mt, ex, windowMin, { includePlanned = false } = {}) {
  return state.events.filter(e => (visible(e) || (includePlanned && e.lifecycle === 'planned')) &&
    (includePlanned || e.lifecycle !== 'planned') &&
    (!mt.pet || !e.pet || mt.pet === e.pet) && itemCompatible(mt.item, e.item) &&
    ((e.backfilled || ex.cues.dayOffset) ? e.feedDate === feedDateOf(ex.ts, ex.cues.dayOffset || 0) : minutes(e.firstTs, ex.ts) <= windowMin) &&
    !(ex.cues.slot && e.slot && ex.cues.slot !== e.slot))
}

/* ---------- 處理一則訊息（已抽取） ---------- */
function applyExtracted (state, ex) {
  const actions = []
  const act = (type, eventIds, detail) => actions.push({ type, eventIds, detail })
  const single = state.pets.length === 1 ? state.pets[0] : null
  for (const mt of ex.mentions) if (!mt.pet && single && mt.kind !== 'negated_pet') { mt.pet = single; mt.petInferred = true }

  const qtyMentions = ex.mentions.filter(m => m.qty || m.eatenQty)
  // 0) 省略品項的回報（「媽媽只餵小黑40克」）：同寵物近期只有一種單位相容的品項時才繼承，否則保持未知
  for (const mt of ex.mentions) {
    if (mt.kind === 'negated_pet' || mt.item || !mt.pet || !(mt.qty || mt.eatenQty) || !mt.role || ex.cues.correction || ex.cues.oldQty) continue
    const q = mt.qty || mt.eatenQty
    const recent = state.events.filter(e => visible(e) && e.pet === mt.pet && e.item && minutes(e.firstTs, ex.ts) <= CFG.refWindowMin && primaryQty(e) && primaryQty(e).unit === q.unit)
    const keys = [...new Set(recent.map(e => sig(e.item)))]
    if (keys.length === 1) { mt.item = recent[recent.length - 1].item; mt.itemInherited = 'from_event'; mt.kind = 'feeding' }
  }
  // 1) 以訊息回答「是不是同一次」
  const openDup = openQuestions(state).filter(x => x.code === 'possible_duplicate')
  if ((ex.cues.isSame || ex.cues.notSame || (ex.cues.dupRef && openDup.length)) && !qtyMentions.length) {
    const q = openDup.pop()
    const v = ex.cues.notSame ? 'different' : 'same'
    if (q) { answer(state, q.id, v, ex); act('answer', q.eventIds, v) }
    return finish(state, ex, actions)
  }
  // 2) 整句撤回（後來沒給／取消）
  if (ex.cues.retractWhole && !qtyMentions.length) {
    const recent = state.events.filter(e => (visible(e) || e.lifecycle === 'planned') && minutes(e.firstTs, ex.ts) <= CFG.refWindowMin && (e.reporters.includes(ex.sender) || e.feeder === ex.sender))
    const named = ex.mentions.filter(m => m.item)
    const pool = named.length ? recent.filter(e => named.some(m => itemCompatible(m.item, e.item))) : recent
    const t = pool.filter(e => e.lifecycle === 'planned').pop() || pool.pop()
    if (t) { t.history.push({ field: 'lifecycle', from: t.lifecycle, to: 'retracted', msgId: ex.msgId }); t.lifecycle = 'retracted'; addEvidence(t, ex, null, 'retraction'); t.relations.push({ type: 'retraction', msgId: ex.msgId, sender: ex.sender }); refresh(t); act('retraction', [t.id]) }
    return finish(state, ex, actions)
  }

  for (const mt of ex.mentions) {
    if (mt.kind === 'negated_pet') continue
    const hasAmount = !!(mt.qty || mt.eatenQty)
    const isCorrection = (ex.cues.correction || ex.cues.oldQty) && hasAmount
    const isReport = !isCorrection && mt.item && (hasAmount || ((mt.role === 'given' || mt.role === 'served') && (mt.petExplicit || mt.feederStated)) || (mt.role === 'eaten' && mt.petExplicit))
    if (mt.kind === 'correction_pet') { handlePetCorrection(state, mt, ex, act); continue }
    if (!isReport && mt.item && !hasAmount && !mt.label && mt.leftover == null && mt.ratio == null) { act('ignored', [], 'item_without_feeding'); continue }

    if (isCorrection) { handleCorrection(state, mt, ex, act); continue }
    if (isReport) { handleReport(state, mt, ex, act); continue }
    handleSupplement(state, mt, ex, act)
  }
  return finish(state, ex, actions)
}

function handleReport (state, mt, ex, act) {
  if (mt.label) rememberLabel(state, mt.item, mt.label, null)
  if (!mt.pet && state.pets.length > 1) {
    const e = makeEvent(state, mt, ex)
    if (mt.sharedPets) e.flags.allocationUnknown = { pets: mt.sharedPets }; else e.flags.petUnknown = true
    refresh(e); act('new', [e.id], mt.sharedPets ? 'allocation_unknown' : 'pet_unknown'); return
  }
  if (mt.planned) { const e = makeEvent(state, mt, ex); act('planned', [e.id]); return }
  // 實際餵食可兌現先前的打算
  const plan = candidatesFor(state, mt, ex, 12 * 60, { includePlanned: true }).filter(e => e.lifecycle === 'planned' && e.pet === mt.pet).pop()
  if (plan) { plan.lifecycle = 'fulfilled'; plan.history.push({ field: 'lifecycle', from: 'planned', to: 'fulfilled', msgId: ex.msgId }); refresh(plan) }
  const cands = candidatesFor(state, mt, ex, CFG.dupWindowMin).filter(e => e.pet === mt.pet)
  const c = cands[cands.length - 1]
  const q = mt.qty || mt.eatenQty
  if (!c || ex.cues.additional) {
    const e = makeEvent(state, mt, ex)
    if (plan) e.relations.push({ type: 'fulfills_plan', eventId: plan.id })
    act('new', [e.id], c ? 'explicit_additional' : null); return
  }
  const cq = primaryQty(c)
  // 轉述別人的餵食（餵食者≠傳訊者）時，先前那筆若沒寫餵食者，以其唯一回報者視為餵食者比對
  const cFeeder = c.feeder || (mt.feeder && mt.feeder !== ex.sender && c.reporters.length === 1 ? c.reporters[0] : null)
  const sameFeeder = mt.feederStated && cFeeder && mt.feeder === cFeeder
  const diffFeeder = mt.feederStated && c.feeder && mt.feeder !== c.feeder && mt.feeder !== cFeeder
  // 只有「轉述同一位餵食者」或明說是同一次才合併；同一人再傳一次同量（P0-4）只列可能重複，由當事人回答
  const sameReporter = c.reporters.includes(ex.sender)
  if (ex.cues.dupRef || (sameFeeder && !sameReporter && (sameQty(q, cq) || !q))) {
    mergeInto(c, mt, ex, 'duplicate'); act('duplicate', [c.id]); return
  }
  if (sameFeeder && cq && q && !sameQty(q, cq)) {
    c.flags.conflict = { field: 'quantity', values: [{ qty: cq, sender: c.reporters[0], msgId: c.evidence[0].msgId }, { qty: q, sender: ex.sender, msgId: ex.msgId }] }
    addEvidence(c, ex, mt, 'conflict'); c.relations.push({ type: 'conflict', msgId: ex.msgId, sender: ex.sender }); refresh(c); act('conflict', [c.id]); return
  }
  if (diffFeeder) { const e = makeEvent(state, mt, ex); act('new', [e.id], 'different_feeder'); return }
  // 餵食者不明、不同家人回報同寵同類食物 → 可能是同一次
  const e = makeEvent(state, mt, ex); e.flags.possibleDuplicateOf = c.id; e.relations.push({ type: 'possible_duplicate', eventId: c.id }); refresh(e)
  act('possible_duplicate', [e.id, c.id])
}

function mergeInto (c, mt, ex, role) {
  if (!c.reporters.includes(ex.sender)) c.reporters.push(ex.sender)
  if (!c.label && mt.label) c.label = mt.label
  if (!c.feeder && mt.feeder) c.feeder = mt.feeder
  addEvidence(c, ex, mt, role); c.relations.push({ type: role, msgId: ex.msgId, sender: ex.sender }); refresh(c)
}

function handlePetCorrection (state, mt, ex, act) {
  const own = state.events.filter(e => visible(e) && minutes(e.firstTs, ex.ts) <= CFG.refWindowMin && (e.reporters.includes(ex.sender) || e.feeder === ex.sender))
  const t = own[own.length - 1]
  if (!t || t.pet === mt.pet) { act('ignored', [], 'pet_correction_without_target'); return }
  t.history.push({ field: 'pet', from: t.pet, to: mt.pet, msgId: ex.msgId, sender: ex.sender })
  t.pet = mt.pet; addEvidence(t, ex, mt, 'correction'); t.relations.push({ type: 'correction', msgId: ex.msgId, sender: ex.sender }); refresh(t)
  act('correction', [t.id])
}

function handleCorrection (state, mt, ex, act) {
  const pool = candidatesFor(state, mt, ex, CFG.refWindowMin)
  const own = pool.filter(e => e.reporters.includes(ex.sender) || e.feeder === ex.sender)
  const t = (own.length ? own : pool).pop()
  if (!t) { act('ignored', [], 'correction_without_target'); return }
  const nq = mt.qty || mt.eatenQty; const old = primaryQty(t)
  if (t.reporters.includes(ex.sender) || t.feeder === ex.sender) {
    t.history.push({ field: 'quantity', from: old, to: nq, msgId: ex.msgId, sender: ex.sender, evidence: mt.evidence })
    setPrimaryQty(t, nq); delete t.flags.conflict
    addEvidence(t, ex, mt, 'correction'); t.relations.push({ type: 'correction', msgId: ex.msgId, sender: ex.sender }); refresh(t)
    act('correction', [t.id]); return
  }
  // 非原回報者、也非餵食者的「更正」：不直接覆蓋，列為矛盾請當事人確認
  t.flags.conflict = { field: 'quantity', values: [{ qty: old, sender: t.reporters[0], msgId: t.evidence[0].msgId }, { qty: nq, sender: ex.sender, msgId: ex.msgId }] }
  addEvidence(t, ex, mt, 'conflict'); t.relations.push({ type: 'conflict', msgId: ex.msgId, sender: ex.sender }); refresh(t)
  act('conflict', [t.id])
}

function handleSupplement (state, mt, ex, act) {
  const recent = state.events.filter(e => visible(e) && minutes(e.firstTs, ex.ts) <= CFG.refWindowMin && (!mt.pet || e.pet === mt.pet) && itemCompatible(mt.item, e.item))
  const touched = []
  // a) 熱量標示
  if (mt.label) {
    rememberLabel(state, mt.item, mt.label, null)
    let targets
    if (mt.item) targets = state.events.filter(e => visible(e) && !e.label && e.item && e.item.key === mt.item.key && (mt.item.brand ? (!e.item.brand || e.item.brand === mt.item.brand) : !e.item.brand))
    else {
      const unitOk = e => { const q = primaryQty(e); return !q || (mt.label.per === 'unit' ? q.unit === (mt.label.unit || q.unit) : q.unit === 'g') }
      targets = recent.filter(e => !e.label && unitOk(e)).slice(-1)
    }
    for (const e of targets) { e.label = mt.label; e.history.push({ field: 'label', from: null, to: mt.label, msgId: ex.msgId }); addEvidence(e, ex, mt, 'supplement'); refresh(e); touched.push(e.id) }
  }
  // b) 只有份量（例：「是兩條」）→ 補到份量未知的事件
  if (mt.qty && !mt.item) {
    const t = recent.filter(e => !primaryQty(e) && !e.eatenStated).pop()
    if (t) { if (t.served) t.served = mt.qty; else t.given = mt.qty; if (mt.label && !t.label) t.label = mt.label; addEvidence(t, ex, mt, 'supplement'); t.history.push({ field: 'quantity', from: null, to: mt.qty, msgId: ex.msgId }); refresh(t); if (!touched.includes(t.id)) touched.push(t.id) }
  }
  // c) 剩食或實吃比例
  if (mt.leftover || mt.ratio != null) {
    const pool = recent.filter(e => (primaryQty(e) || e.eatenStated || e.served !== null) && e.leftover == null && e.ratio == null)
    if (pool.length > 1 && !mt.pet) {
      for (const e of pool) { e.flags.targetAmbiguous = { msgId: ex.msgId, leftover: mt.leftover, ratio: mt.ratio, candidates: pool.map(x => x.id) }; addEvidence(e, ex, mt, 'supplement'); refresh(e); touched.push(e.id) }
    } else if (pool.length) {
      const t = pool[pool.length - 1]
      if (mt.leftover) t.leftover = mt.leftover
      if (mt.ratio != null) t.ratio = mt.ratio
      t.history.push({ field: mt.leftover ? 'leftover' : 'ratio', from: null, to: mt.leftover || mt.ratio, msgId: ex.msgId })
      addEvidence(t, ex, mt, 'supplement'); refresh(t); touched.push(t.id)
    }
  }
  if (touched.length) act('supplement', touched)
  else if (mt.label) act('label_info', [], sig(mt.item))
  else act('ignored', [], 'no_target')
}

function finish (state, ex, actions) {
  for (const e of state.events) refresh(e)
  const qs = openQuestions(state)
  state.log.push({ msgId: ex.msgId, sender: ex.sender, ts: ex.ts, actions, residual: ex.residual })
  const touched = new Set(actions.flatMap(a => a.eventIds))
  const ask = qs.filter(q => q.eventIds.some(id => touched.has(id))).slice(0, CFG.maxQuestionsPerMessage)
  return { msgId: ex.msgId, actions, ask, residual: ex.residual }
}

/* ---------- 釐清問題：只問會改變帳目的、最少的問題 ---------- */
const PRIORITY = { conflict: 5, value_check: 5, possible_duplicate: 4, target_ambiguous: 4, pet_unknown: 4, allocation_unknown: 4, unknown_food: 3, served_or_eaten: 3, quantity_unknown: 2, label_check: 1, label_basis: 1, label_unknown: 1, intake_check: 0 }
function openQuestions (state) {
  const qs = []; const ev = id => state.events.find(e => e.id === id)
  const desc = e => (e.pet || '?') + '的' + ((e.item && ((e.item.brand || '') + e.item.noun)) || '食物')
  const seenAmb = new Set()
  for (const e of state.events.filter(visible)) {
    const kc = e.kcal || 0
    if (e.flags.conflict) {
      const v = e.flags.conflict.values
      qs.push({ id: 'Q-conflict-' + e.id, code: 'conflict', eventIds: [e.id], impact: kc, text: `${desc(e)}份量對不上：${v.map(x => x.sender + '說' + fmtQty(x.qty)).join('、')}。實際是多少？`, options: [...v.map((x, i) => ({ label: fmtQty(x.qty), value: i })), { label: '不確定', value: 'unknown' }] })
    }
    if (e.flags.possibleDuplicateOf) {
      const o = ev(e.flags.possibleDuplicateOf)
      qs.push({ id: 'Q-dup-' + e.id, code: 'possible_duplicate', eventIds: [e.id, o.id], impact: kc, text: `${e.reporters[0]}說${desc(e)} ${fmtQty(primaryQty(e))}，和${o.reporters[0]}回報的 ${fmtQty(primaryQty(o))} 是同一次嗎？`, options: [{ label: '同一次', value: 'same' }, { label: '不同次', value: 'different' }] })
    }
    if (e.flags.targetAmbiguous && !seenAmb.has(e.flags.targetAmbiguous.msgId)) {
      seenAmb.add(e.flags.targetAmbiguous.msgId)
      const ids = e.flags.targetAmbiguous.candidates
      qs.push({ id: 'Q-target-' + e.flags.targetAmbiguous.msgId, code: 'target_ambiguous', eventIds: ids, impact: kc, text: '剛剛說的剩下／吃一半，是哪一隻？', options: ids.map(id => ({ label: desc(ev(id)), value: id })) })
    }
    if (e.flags.allocationUnknown) qs.push({ id: 'Q-alloc-' + e.id, code: 'allocation_unknown', eventIds: [e.id], impact: kc, text: `${e.flags.allocationUnknown.pets.join('和')}一起吃的${desc(e).replace(/^\?的/, '')}，各吃了多少？`, options: [{ label: '平均分', value: 'even' }, ...e.flags.allocationUnknown.pets.map(p => ({ label: '全給' + p, value: p })), { label: '我來填', value: 'input' }], input: 'allocation' })
    if (e.flags.valueCheck) { const v = e.flags.valueCheck; qs.push({ id: 'Q-val-' + e.id, code: 'value_check', eventIds: [e.id], impact: kc, text: `${desc(e)}的${VALUE_FIELD_ZH[v.field] || v.field}（${typeof v.value === 'object' ? fmtQty(v.value) : v.value}）看起來不太對，可以再確認嗎？`, options: [...(v.reason === 'implausible' ? [{ label: '數字沒錯', value: 'confirm' }] : []), { label: '先不算這個數字', value: 'unknown' }], input: 'correction' }) }
    if (e.flags.unknownFood) qs.push({ id: 'Q-food-' + e.id, code: 'unknown_food', eventIds: [e.id], impact: 0, text: `「${e.flags.unknownFood.noun}」不在食物清單裡，確定有給${e.pet || '牠'}吃嗎？（熱量需要包裝或標示，不會自動猜）`, options: [{ label: '有吃，先記下', value: 'confirm' }, { label: '不是餵食', value: 'not_food' }] })
    if (e.flags.petUnknown) qs.push({ id: 'Q-pet-' + e.id, code: 'pet_unknown', eventIds: [e.id], impact: kc, text: `這筆${desc(e)}是給哪一隻？`, options: state.pets.map(p => ({ label: p, value: p })) })
    if (e.eatenBasis === 'served_or_eaten_unknown') qs.push({ id: 'Q-se-' + e.id, code: 'served_or_eaten', eventIds: [e.id], impact: kc, text: `${desc(e)} ${fmtQty(e.eatenStated)} 是放進碗裡的量，還是已經吃下去的量？`, options: [{ label: '放進碗裡的量', value: 'served' }, { label: '吃下去的量', value: 'eaten' }] })
    if (e.status === 'confirmed' && e.intake === 'unknown') qs.push({ id: 'Q-qty-' + e.id, code: 'quantity_unknown', eventIds: [e.id], impact: 0, text: `${desc(e)}大概吃了多少？`, options: [], input: 'quantity' })
    if (e.status === 'confirmed' && e.kcalStatus === 'unverified') qs.push({ id: 'Q-lc-' + e.id, code: 'label_check', eventIds: [e.id], impact: kc, text: `照片辨識到${desc(e)}每${e.label.per === 'unit' ? (e.label.unit || '份') : e.label.per === 'kg' ? '公斤' : '100 克'} ${e.label.kcal} 大卡，和包裝上一樣嗎？`, options: [{ label: '一樣', value: 'confirm' }, { label: '不一樣', value: 'wrong' }] })
    if (e.status === 'confirmed' && e.intake === 'estimated' && !e.intakeAsked) qs.push({ id: 'Q-intake-' + e.id, code: 'intake_check', eventIds: [e.id], impact: 0, text: `${desc(e)} ${fmtQty(e.estimate)} 後來吃完了嗎？（沒回答也沒關係，會先記成估計）`, options: [{ label: '吃完了', value: 'all' }, { label: '剩一些', value: 'some' }, { label: '還不知道', value: 'unknown' }] })
    if (e.status === 'confirmed' && e.kcal == null && e.kcalReason === 'label_basis') qs.push({ id: 'Q-lb-' + e.id, code: 'label_basis', eventIds: [e.id], impact: 0, text: `${desc(e)}的熱量標示是以克計，請問一${(e.eaten || e.estimate).unit}大約幾克？`, options: [], input: 'grams_per_unit' })
    if (e.status === 'confirmed' && e.kcal == null && e.kcalReason === 'label_unknown') qs.push({ id: 'Q-lu-' + e.id, code: 'label_unknown', eventIds: [e.id], impact: 0, text: `${desc(e)}包裝上的熱量是多少？（可拍包裝）`, options: [], input: 'label' })
  }
  const uniq = []; const ids = new Set()
  for (const q of qs) if (!ids.has(q.id)) { ids.add(q.id); uniq.push(q) }
  // P1：模型提出的關係候選只附在問題上當「AI 建議」，不改任何事件
  for (const q of uniq) if (state.aiSuggestions && state.aiSuggestions[q.id]) q.ai = state.aiSuggestions[q.id]
  return uniq.sort((a, b) => (PRIORITY[b.code] - PRIORITY[a.code]) || (b.impact - a.impact))
}

const VALUE_FIELD_ZH = { given: '份量', served: '投放量', eatenStated: '吃下的量', ratio: '吃的比例', leftover: '剩下的量', label: '熱量標示' }

/* ---------- 回答問題（按鈕或訊息） ---------- */
function answer (state, qid, value, ex) {
  const q = openQuestions(state).find(x => x.id === qid)
  if (!q) return false
  const ev = id => state.events.find(e => e.id === id)
  const msgId = ex ? ex.msgId : 'button'
  if (q.code === 'possible_duplicate') {
    const [nid, oid] = q.eventIds; const n = ev(nid); const o = ev(oid)
    delete n.flags.possibleDuplicateOf
    if (value === 'same') {
      if (!sameQty(primaryQty(n), primaryQty(o))) { o.flags.conflict = { field: 'quantity', values: [{ qty: primaryQty(o), sender: o.reporters[0], msgId: o.evidence[0].msgId }, { qty: primaryQty(n), sender: n.reporters[0], msgId: n.evidence[0].msgId }] } }
      for (const r of n.reporters) if (!o.reporters.includes(r)) o.reporters.push(r)
      o.evidence.push(...n.evidence.map(x => ({ ...x, role: 'duplicate' }))); o.relations.push({ type: 'duplicate', eventId: n.id, answeredBy: msgId })
      n.lifecycle = 'merged'; n.relations.push({ type: 'merged_into', eventId: o.id })
    } else n.relations.push({ type: 'distinct_confirmed', eventId: o.id, answeredBy: msgId })
  } else if (q.code === 'conflict') {
    const e = ev(q.eventIds[0]); const v = e.flags.conflict.values
    if (value === 'unknown') { setPrimaryQty(e, null); e.given = e.served = e.eatenStated = null } else setPrimaryQty(e, v[value].qty)
    e.history.push({ field: 'quantity', resolvedBy: msgId, choice: value }); delete e.flags.conflict
  } else if (q.code === 'served_or_eaten') {
    const e = ev(q.eventIds[0])
    if (value === 'served') { e.served = e.eatenStated; e.eatenStated = null } else e.leftover = null
  } else if (q.code === 'target_ambiguous') {
    for (const id of q.eventIds) { const e = ev(id); const amb = e.flags.targetAmbiguous; delete e.flags.targetAmbiguous; if (id === value) { if (amb.leftover) e.leftover = amb.leftover; if (amb.ratio != null) e.ratio = amb.ratio } }
  } else if (q.code === 'pet_unknown') { const e = ev(q.eventIds[0]); e.pet = value; delete e.flags.petUnknown } else if (q.code === 'quantity_unknown') { const e = ev(q.eventIds[0]); e.given = value } else if (q.code === 'label_basis') {
    const e = ev(q.eventIds[0]); e.label = { ...e.label, gramsPerUnit: value }; e.history.push({ field: 'gramsPerUnit', to: value, msgId })
  } else if (q.code === 'label_unknown') { const e = ev(q.eventIds[0]); e.label = value } else if (q.code === 'intake_check') {
    const e = ev(q.eventIds[0])
    if (value === 'all') e.ratio = 1; else if (value === 'some') e.leftover = 'unknown'; else if (value === 'unknown') e.intakeAsked = true; else return false
    e.history.push({ field: 'intake', answer: value, msgId })
  } else if (q.code === 'label_check') {
    const e = ev(q.eventIds[0])
    if (value === 'confirm') e.label = { ...e.label, userChecked: true }; else if (value === 'wrong') e.label = null; else return false
    e.history.push({ field: 'label_check', answer: value, msgId })
  } else if (q.code === 'value_check') {
    const e = ev(q.eventIds[0]); const v = e.flags.valueCheck
    if (value === 'confirm' && v.reason === 'implausible') e.valueOk = true
    else if (value === 'unknown') { if (v.field === 'label') e.label = null; else if (v.field === 'ratio') e.ratio = null; else e[v.field] = null }
    else return false
    e.history.push({ field: 'value_check', target: v.field, answer: value, msgId })
  } else if (q.code === 'unknown_food') {
    const e = ev(q.eventIds[0])
    if (value === 'confirm') delete e.flags.unknownFood; else if (value === 'not_food') { e.lifecycle = 'retracted'; delete e.flags.unknownFood } else return false
    e.history.push({ field: 'unknown_food', answer: value, msgId })
  } else if (q.code === 'allocation_unknown') {
    if (!allocate(state, ev(q.eventIds[0]), value, msgId)) return false
  } else return false
  state.answered.push({ qid, value, msgId })
  for (const e of state.events) refresh(e)
  return true
}

/* 共食分配（P0-5）：平均分／全給某隻／自填份量；子事件份量總和必須等於原份量（守恆），否則拒絕 */
function allocate (state, e, value, msgId) {
  const pets = e.flags.allocationUnknown.pets; const tot = primaryQty(e)
  if (!tot || !(tot.value > 0)) return false
  let shares
  if (value === 'even') shares = Object.fromEntries(pets.map(p => [p, tot.value / pets.length]))
  else if (typeof value === 'string' && pets.includes(value)) shares = { [value]: tot.value }
  else if (value && typeof value === 'object') {
    const vals = Object.values(value)
    if (Object.keys(value).some(p => !pets.includes(p)) || vals.some(v => !(typeof v === 'number' && v >= 0))) return false
    if (Math.abs(vals.reduce((a, b) => a + b, 0) - tot.value) > 1e-6) return false
    shares = value
  } else return false
  for (const [p, v] of Object.entries(shares)) {
    if (!(v > 0)) continue
    const f = v / tot.value; const sc = x => x && x !== 'unknown' ? { ...x, value: round4(x.value * f) } : x
    const c = { ...e, id: 'E' + (++state.seq), pet: p, given: sc(e.given), served: sc(e.served), eatenStated: sc(e.eatenStated), leftover: sc(e.leftover), flags: {}, evidence: [...e.evidence], relations: [{ type: 'allocated_from', eventId: e.id, share: { value: v, unit: tot.unit }, answeredBy: msgId }], history: [] }
    state.events.push(refresh(c)); e.relations.push({ type: 'allocated_to', eventId: c.id, share: { value: v, unit: tot.unit } })
  }
  delete e.flags.allocationUnknown; e.lifecycle = 'allocated'
  e.history.push({ field: 'allocation', answer: value, msgId })
  return true
}

/* ---------- 對外：逐則處理 ---------- */
function applyMessage (state, msg) {
  return applyExtracted(state, extractMessage(msg, { pets: state.pets }))
}

module.exports = { VERSION, CFG, feedDateOf, valueIssue, allocate, newState, applyMessage, applyExtracted, answer, openQuestions, eatenOf, kcalOf, refresh, visible, primaryQty }
