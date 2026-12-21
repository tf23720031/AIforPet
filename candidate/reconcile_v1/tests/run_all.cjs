#!/usr/bin/env node
/*
 * reconcile_v1 測試（L1 離線模擬 + L2 已開卷回歸）。不呼叫任何真實 API。
 * 失敗時 exit 1。執行：node candidate/reconcile_v1/tests/run_all.cjs
 */
'use strict'
const assert = require('node:assert/strict')
const path = require('node:path')
const root = path.join(__dirname, '..')
const R = require(path.join(root, 'src/reconcile.js'))
const V = require(path.join(root, 'src/ledger.js'))
const H = require(path.join(root, 'src/hybrid.js'))
const LLM = require(path.join(root, 'src/llm_only.js'))
const { predictionFromState } = require(path.join(root, 'src/predict.js'))
const { scoreScenario, summarize } = require(path.join(root, 'experiment/score.js'))

let pass = 0; let fail = 0
async function t (name, fn) {
  try { await fn(); pass++; console.log('PASS', name) } catch (e) { fail++; console.log('FAIL', name, '\n  ', e.message.split('\n').slice(0, 6).join('\n   ')) }
}
const msg = (id, sender, hhmm, text, extra = {}) => ({ id, sender, ts: `2026-12-21T${hhmm}:00+08:00`, text, ...extra })
const run = (pets, msgs) => { const st = R.newState({ pets }); const out = msgs.map(m => R.applyMessage(st, m)); return { st, out, view: V.buildView(st) } }
const ansCode = (st, code, value) => { const q = R.openQuestions(st).find(x => x.code === code); assert.ok(q, '應有問題 ' + code); return R.answer(st, q.id, value) }

;(async () => {
  // ---------- L2：三份題集回歸（皆已開卷） ----------
  for (const f of ['dev_scenarios', 'holdout_paraphrase', 'holdout2', 'p0_safety']) {
    await t(`回歸 ${f}（已開卷，非準確率）`, () => {
      const data = require(path.join(root, 'data', f + '.json'))
      const rows = data.scenarios.map(sc => { const st = R.newState({ pets: sc.pets }); for (const m of sc.messages) { if (m.answer) { const q = R.openQuestions(st).find(x => x.code === m.answer.code); if (q) R.answer(st, q.id, m.answer.value, null) } else R.applyMessage(st, m) } return scoreScenario(sc, predictionFromState(sc.id, st)) })
      const s = summarize(rows)
      assert.equal(s.falseWrites, 0, '錯誤入帳必須為 0')
      assert.equal(s.mainPass, s.scenarios, '主要結論：' + rows.filter(r => !r.main).map(r => r.id).join(','))
    })
  }

  // ---------- L1：手帳不變量 ----------
  // 0.4：只說「餵／給／倒」不等於吃下（P0-1），以下需要「已確認吃下」的測試改用明說「吃了」的訊息
  await t('待確認、矛盾不計入已確認合計', () => {
    const { view } = run(['小橘'], [msg('m1', '媽媽', '08:00', '小橘吃了乾糧40克，每公斤3600大卡'), msg('m2', '爸爸', '08:10', '小橘吃了乾糧40克')])
    assert.equal(view.byPet['小橘'].confirmedKcal, 144)
    assert.equal(view.byPet['小橘'].sections.pending.length, 1)
    assert.equal(view.byPet['小橘'].pendingCount, 1)
  })
  await t('每則最多顯示 2 個問題、依影響排序', () => {
    const st = R.newState({ pets: ['小橘', '小黑'] })
    R.applyMessage(st, msg('m1', '媽媽', '08:00', '我放了小橘乾糧40克，也放了小黑乾糧40克，每公斤3600大卡'))
    R.applyMessage(st, msg('m2', '爸爸', '08:05', '小橘吃了乾糧40克'))
    const r = R.applyMessage(st, msg('m3', '哥哥', '08:30', '剩下10克沒吃'))
    assert.ok(r.ask.length <= R.CFG.maxQuestionsPerMessage)
  })
  await t('按鈕回答：可能重複 → 同一次，合併後只算一次', () => {
    const { st } = run(['小橘'], [msg('m1', '媽媽', '08:00', '小橘吃了乾糧40克，每公斤3600大卡'), msg('m2', '爸爸', '08:10', '小橘吃了乾糧40克')])
    const q = R.openQuestions(st)[0]
    assert.equal(q.code, 'possible_duplicate')
    assert.ok(R.answer(st, q.id, 'same'))
    const v = V.buildView(st)
    assert.equal(v.byPet['小橘'].confirmedKcal, 144); assert.equal(v.questions.length, 0)
    const e = st.events.find(x => R.visible(x)); assert.deepEqual(e.reporters.sort(), ['媽媽', '爸爸'].sort())
    assert.ok(e.evidence.some(x => x.sender === '爸爸' && x.role === 'duplicate'), '保留第二位回報者的原文證據')
  })
  await t('按鈕回答：矛盾 → 選定份量並留歷程', () => {
    const { st } = run(['小橘'], [msg('m1', '媽媽', '08:00', '我早上餵小橘乾糧40克，每公斤3600大卡'), msg('m2', '爸爸', '08:30', '媽媽早上餵小橘的乾糧是30克')])
    const q = R.openQuestions(st).find(x => x.code === 'conflict')
    R.answer(st, q.id, 1)
    const e = st.events[0]; assert.equal(e.status, 'confirmed'); assert.equal(e.kcal, 108); assert.ok(e.history.some(h => h.resolvedBy))
  })
  await t('按鈕回答：投放或吃下 → 投放量時以相減計', () => {
    const { st } = run(['小橘'], [msg('m1', '媽媽', '08:00', '小橘吃了乾糧30克，每公斤3600大卡'), msg('m2', '媽媽', '09:00', '還剩10克沒吃')])
    const q = R.openQuestions(st).find(x => x.code === 'served_or_eaten'); R.answer(st, q.id, 'served')
    assert.equal(st.events[0].eaten.value, 20); assert.equal(st.events[0].kcal, 72)
  })
  await t('克重回答後可換算以克計的標示', () => {
    const { st } = run(['小黑'], [msg('m1', '媽媽', '19:00', '我餵小黑罐頭一罐'), msg('m2', '媽媽', '19:05', '罐頭每100克80大卡')])
    const q = R.openQuestions(st).find(x => x.code === 'label_basis'); R.answer(st, q.id, 85)
    assert.equal(st.events[0].kcal, 68)
  })
  await t('證據位置對得回原文', () => {
    const text = '呃 那個 我剛剛 餵小黑 罐頭 半罐 喔 每罐九十大卡'
    const { st } = run(['小黑'], [msg('m1', '爸爸', '19:00', text, { source: 'voice' })])
    for (const ev of st.events[0].evidence) if (ev.end > ev.start) assert.equal(text.slice(ev.start, ev.end), ev.quote)
  })
  await t('未知不當零：份量未知不產生熱量、不計入', () => {
    const { view } = run(['小黑'], [msg('m1', '阿嬤', '15:00', '我給小黑吃了肉乾')])
    assert.equal(view.byPet['小黑'].confirmedKcal, 0); assert.equal(view.byPet['小黑'].estimatedKcal, 0); assert.equal(view.byPet['小黑'].sections.intake_unknown.length, 1)
    assert.equal(view.byPet['小黑'].sections.intake_unknown[0].kcal, null)
  })
  await t('LINE 呈現：已確認吃下、估計、待確認分開，估計不計入合計', () => {
    const { view } = run(['小橘'], [msg('m1', '媽媽', '08:00', '小橘吃了乾糧40克，每公斤3600大卡'), msg('m2', '爸爸', '08:10', '小橘吃了乾糧40克'), msg('m3', '媽媽', '12:00', '我給小橘倒了乾糧20克')])
    const s = V.renderLine(view)
    assert.match(s, /已確認吃下 144 kcal｜估計另有 72 kcal/); assert.match(s, /估計攝取/); assert.match(s, /待確認/); assert.match(s, /只有「已確認吃下」計入合計/)
  })

  // ---------- L1：P0 安全不變量（0.4） ----------
  await t('P0-1 只有投放量 → 估計攝取；回答「吃完了」才轉已確認', () => {
    const { st } = run(['小橘'], [msg('m1', '媽媽', '08:00', '我給小橘倒了乾糧40克，每公斤3600大卡')])
    let v = V.buildView(st); assert.equal(v.byPet['小橘'].confirmedKcal, 0); assert.equal(v.byPet['小橘'].estimatedKcal, 144)
    assert.ok(ansCode(st, 'intake_check', 'all')); v = V.buildView(st)
    assert.equal(v.byPet['小橘'].confirmedKcal, 144); assert.equal(v.byPet['小橘'].estimatedKcal, 0)
  })
  await t('P0-2 不可能的數值（剩食>投放）不能以「數字沒錯」放行，也不產生負熱量', () => {
    const { st } = run(['小黑'], [msg('m1', '爸爸', '07:30', '我給小黑倒了40克乾糧，每公斤3600大卡'), msg('m2', '爸爸', '08:30', '小黑剩下50克')])
    const e = st.events[0]; assert.equal(e.status, 'pending'); assert.equal(e.flags.valueCheck.reason, 'impossible')
    const q = R.openQuestions(st).find(x => x.code === 'value_check'); assert.ok(!q.options.some(o => o.value === 'confirm'))
    assert.equal(R.answer(st, q.id, 'confirm'), false); assert.equal(st.events[0].status, 'pending')
    for (const x of st.events) assert.ok(x.kcal == null || x.kcal >= 0)
    assert.ok(ansCode(st, 'value_check', 'unknown')); assert.equal(st.events[0].leftover, null); assert.equal(st.events[0].intake, 'estimated')
  })
  await t('P0-2 不太可能的份量可由當事人確認放行', () => {
    const { st } = run(['小橘'], [msg('m1', '外婆', '12:00', '我給小橘吃了2000克乾糧，每公斤3600大卡')])
    assert.equal(st.events[0].status, 'pending'); assert.ok(ansCode(st, 'value_check', 'confirm')); assert.equal(st.events[0].status, 'confirmed')
  })
  await t('P0-3 照片標示未核對不計入已確認；核對後才計入', () => {
    const { st } = run(['小黑'], [msg('m1', '媽媽', '19:00', '小黑吃了一罐月亮罐'), msg('m2', '媽媽', '19:01', '', { source: 'photo', label: { product: '月亮罐', kcal: 90, per: 'unit', unit: '罐', userChecked: false } })])
    let v = V.buildView(st); assert.equal(v.byPet['小黑'].confirmedKcal, 0); assert.equal(st.events[0].kcalStatus, 'unverified')
    assert.ok(ansCode(st, 'label_check', 'confirm')); v = V.buildView(st); assert.equal(v.byPet['小黑'].confirmedKcal, 90)
  })
  await t('P0-4 同一人逐字重送 → 可能重複，不自動合併、不自動相加', () => {
    const t1 = '小橘吃了乾糧40克，每公斤3600大卡'
    const { st, view } = run(['小橘'], [msg('m1', '媽媽', '08:00', t1), msg('m2', '媽媽', '08:02', t1)])
    assert.equal(view.byPet['小橘'].confirmedKcal, 144); assert.ok(R.openQuestions(st).some(q => q.code === 'possible_duplicate'))
    assert.equal(st.events.filter(R.visible).length, 2)
  })
  await t('P0-5 共食分配：各種分法總量守恆；不守恆的自填被拒絕', () => {
    for (const value of ['even', '小橘', '小黑', { 小橘: 0.6, 小黑: 0.4 }, { 小橘: 1, 小黑: 0 }]) {
      const { st } = run(['小橘', '小黑'], [msg('m1', '媽媽', '18:00', '小橘和小黑一起吃了一罐月亮罐，一罐90大卡')])
      assert.ok(ansCode(st, 'allocation_unknown', value), JSON.stringify(value))
      const kids = st.events.filter(R.visible); const sum = kids.reduce((a, e) => a + e.eaten.value, 0)
      assert.ok(Math.abs(sum - 1) < 1e-9, '份量守恆 ' + sum); assert.ok(Math.abs(kids.reduce((a, e) => a + e.kcal, 0) - 90) < 0.02, '熱量守恆')
      assert.ok(kids.every(e => e.relations.some(r => r.type === 'allocated_from')))
    }
    const { st } = run(['小橘', '小黑'], [msg('m1', '媽媽', '18:00', '小橘和小黑一起吃了一罐月亮罐，一罐90大卡')])
    assert.equal(ansCode(st, 'allocation_unknown', { 小橘: 0.5, 小黑: 0.3 }), false); assert.equal(ansCode(st, 'allocation_unknown', { 旺財: 1 }), false)
    assert.equal(st.events.filter(R.visible).length, 1); assert.equal(st.events[0].status, 'pending')
  })
  await t('P0-6 詞典外食物：不忽略、不繼承前一筆品項、送混合式路由', async () => {
    const st = R.newState({ pets: ['小黑'] })
    R.applyMessage(st, msg('m1', '爸爸', '07:30', '我給小黑倒了40克乾糧'))
    const r = await H.applyMessageHybrid(st, msg('m2', '爸爸', '07:40', '我又給小黑吃了10克南瓜'), {})
    assert.equal(r.audit.route, 'model_needed')
    const e = st.events[1]; assert.equal(e.item.key, 'other'); assert.equal(e.item.noun, '南瓜'); assert.equal(e.status, 'pending'); assert.equal(e.kcal, null)
  })
  await t('P0-8 補登日期以 Asia/Taipei 計；跨午夜仍比對可能重複', () => {
    assert.equal(R.feedDateOf('2026-12-20T16:30:00Z'), '2026-12-21'); assert.equal(R.feedDateOf('2026-12-21T08:00:00+08:00', 1), '2026-12-20')
    const { st } = run(['小橘'], [msg('m1', '媽媽', '08:00', '昨晚我給小橘倒了40克乾糧'), msg('m2', '媽媽', '08:05', '我給小橘倒了40克乾糧')])
    assert.deepEqual(st.events.map(e => [e.feedDate, e.backfilled]), [['2026-12-20', true], ['2026-12-21', false]])
    assert.ok(!R.openQuestions(st).some(q => q.code === 'possible_duplicate'))
  })
  await t('P0-9 已知吃下／熱量未知／估計／待確認／矛盾分區，互不混算', () => {
    const { view } = run(['小橘'], [msg('m1', '媽媽', '07:00', '小橘吃了半罐'), msg('m2', '媽媽', '09:00', '我給小橘倒了乾糧40克，每公斤3600大卡'), msg('m3', '爸爸', '09:10', '小橘吃了乾糧40克')])
    const s = view.byPet['小橘'].sections
    assert.equal(s.eaten_kcal_unknown.length, 1); assert.equal(s.estimated.length, 1); assert.equal(s.pending.length, 1)
    assert.equal(view.byPet['小橘'].confirmedKcal, 0); assert.equal(view.byPet['小橘'].estimatedKcal, 144)
  })

  // ---------- L1：混合式模型路由（mock，只驗證機制，不代表模型準確度） ----------
  const residualMsg = msg('m1', '媽媽', '08:00', '小橘剛剛吃了一些我們吃剩的白飯')
  await t('規則能解者不呼叫模型', async () => {
    const st = R.newState({ pets: ['小橘'] }); let calls = 0
    await H.applyMessageHybrid(st, msg('m1', '媽媽', '08:00', '我餵小橘乾糧40克'), { modelCall: async () => { calls++; return '{}' } })
    assert.equal(calls, 0)
  })
  await t('殘留子句才呼叫模型，每則最多 1 次，上下文 ≤ 1500 字元', async () => {
    const st = R.newState({ pets: ['小橘'] })
    for (let i = 0; i < 12; i++) R.applyMessage(st, msg('p' + i, '爸爸', '07:' + String(10 + i), `我餵小橘乾糧${10 + i}克`))
    let calls = 0; let len = 0
    const res = await H.applyMessageHybrid(st, msg('m9', '媽媽', '08:00', '小橘剛剛偷吃了桌上的東西'), { modelCall: async (text) => { calls++; len = text.length; return { mentions: [] } } })
    assert.equal(calls, 1); assert.ok(len <= H.LIMITS.maxContextChars, 'context ' + len); assert.equal(res.audit.route, 'model_no_valid_candidate')
  })
  await t('模型候選：引句不在訊息中 → 拒絕', () => {
    const v = H.validateCandidate({ quote: '小橘吃了50克白飯', pet: '小橘', item_key: 'other', qty_value: 50, qty_unit: 'g', role: 'eaten' }, residualMsg, { pets: ['小橘'] })
    assert.equal(v.ok, false); assert.ok(v.why.includes('quote_not_in_message'))
  })
  await t('模型候選：數字不在引句中（補造） → 拒絕', () => {
    const v = H.validateCandidate({ quote: '吃了一些我們吃剩的白飯', pet: '小橘', item_key: 'other', item_noun: '白飯', qty_value: 40, qty_unit: 'g', role: 'eaten' }, residualMsg, { pets: ['小橘'] })
    assert.equal(v.ok, false); assert.ok(v.why.includes('qty_not_in_quote'))
  })
  await t('模型候選：寵物不在清單、品項類別不合法 → 拒絕', () => {
    const v = H.validateCandidate({ quote: '吃剩的白飯', pet: '旺財', item_key: 'pizza', role: 'eaten' }, residualMsg, { pets: ['小橘'] })
    assert.ok(v.why.includes('pet_not_in_list')); assert.ok(v.why.includes('item_key_invalid'))
  })
  await t('模型候選合格 → 併入，仍由規則決定狀態與熱量', async () => {
    const st = R.newState({ pets: ['小橘'] })
    const mock = async () => ({ mentions: [{ quote: '小橘剛剛吃了一些我們吃剩的白飯', pet: '小橘', item_key: 'other', item_noun: '白飯', qty_value: null, qty_unit: null, role: 'eaten', feeder: null, planned: false }] })
    const res = await H.applyMessageHybrid(st, residualMsg, { modelCall: mock })
    assert.equal(res.audit.route, 'model_merged'); assert.equal(res.audit.accepted, 1)
    // 0.4：模型取代規則的詞典外提及；仍標詞典外（待確認）、不補造份量與熱量
    const e = st.events.find(R.visible); assert.equal(e.status, 'pending'); assert.equal(e.item.noun, '白飯'); assert.equal(e.item.key, 'other'); assert.equal(e.kcal, null)
    assert.ok(ansCode(st, 'unknown_food', 'confirm')); assert.equal(e.intake, 'unknown', '模型沒給份量就是份量未知，不補造')
    assert.ok(R.openQuestions(st).some(q => q.code === 'quantity_unknown'))
  })
  await t('P0-7 模型候選：單位、角色動詞、餵食者、否定、打算逐項驗證', () => {
    const m = msg('m1', '媽媽', '08:00', '小橘沒吃那20克地瓜，等一下要給牠吃雞蛋')
    const base = { pet: '小橘', item_key: 'other', planned: false }
    const why = c => H.validateCandidate({ ...base, ...c }, m, { pets: ['小橘'] }).why
    assert.ok(why({ quote: '小橘沒吃那20克地瓜', item_noun: '地瓜', qty_value: 20, qty_unit: '條', role: 'eaten' }).includes('unit_not_in_quote'))
    assert.ok(why({ quote: '小橘沒吃那20克地瓜', item_noun: '地瓜', qty_value: 20, qty_unit: 'g', role: 'eaten' }).includes('negated_in_quote'))
    assert.ok(why({ quote: '等一下要給牠吃雞蛋', item_noun: '雞蛋', role: 'given' }).includes('tense_mismatch'))
    assert.ok(why({ quote: '等一下要給牠吃雞蛋', item_noun: '雞蛋', role: 'served', planned: true }).includes('role_not_in_quote'))
    assert.ok(why({ quote: '等一下要給牠吃雞蛋', item_noun: '雞蛋', role: 'given', planned: true, feeder: '爸爸' }).includes('feeder_not_in_message'))
    assert.deepEqual(why({ quote: '等一下要給牠吃雞蛋', item_noun: '雞蛋', role: 'given', planned: true, feeder: '媽媽' }), [])
  })
  await t('K-024 模型候選不得提高攝取確定度：「給／餵…吃」不可標成 eaten', async () => {
    // L3 實測 p0_safety P15：模型把「我給小橘吃了20克地瓜」標成 eaten，合併後估計攝取變成已確認
    const m = msg('m1', '媽媽', '15:00', '我給小橘吃了20克地瓜')
    const cand = { quote: '我給小橘吃了20克地瓜', pet: '小橘', item_key: 'other', item_noun: '地瓜', qty_value: 20, qty_unit: 'g', role: 'eaten', feeder: '媽媽', planned: false }
    assert.ok(H.validateCandidate(cand, m, { pets: ['小橘'] }).why.includes('role_not_in_quote'))
    assert.deepEqual(H.validateCandidate({ ...cand, role: 'given' }, m, { pets: ['小橘'] }).why, [])
    const m2 = msg('m2', '媽媽', '15:00', '給小橘20克地瓜，牠吃了一半')
    assert.ok(!H.validateCandidate({ ...cand, quote: '給小橘20克地瓜，牠吃了一半', qty_value: null, qty_unit: null }, m2, { pets: ['小橘'] }).why.includes('role_not_in_quote'), '另一子句真的說吃了才算 eaten')
    const st = R.newState({ pets: ['小橘'] })
    await H.applyMessageHybrid(st, m, { modelCall: async () => JSON.stringify({ mentions: [cand] }) })
    assert.ok(ansCode(st, 'unknown_food', 'confirm'))
    const e = st.events.find(R.visible); assert.equal(e.intake, 'estimated', '與純規則、P08 一致'); assert.equal(e.status, 'confirmed')
  })
  await t('模型錯誤／格式錯誤 → 降級為規則結果並記錄，不重試', async () => {
    const st = R.newState({ pets: ['小橘'] }); let calls = 0
    const r1 = await H.applyMessageHybrid(st, residualMsg, { modelCall: async () => { calls++; throw Error('gemini_http_503') } })
    const r2 = await H.applyMessageHybrid(st, msg('m2', '媽媽', '08:01', '小橘又偷吃了一口人吃的東西'), { modelCall: async () => { calls++; return 'not json' } })
    assert.equal(r1.audit.route, 'model_error'); assert.equal(r2.audit.route, 'model_error'); assert.equal(calls, 2)
  })
  await t('未提供模型時標記需要模型但不呼叫（離線降級）', async () => {
    const st = R.newState({ pets: ['小橘'] })
    const r = await H.applyMessageHybrid(st, residualMsg, {})
    assert.equal(r.audit.route, 'model_needed'); assert.equal(st.modelCalls, 0)
  })

  // ---------- L1：P1 關係候選（mock，只驗證機制與防護，不代表模型準確度） ----------
  const dupMsgs = [msg('m1', '媽媽', '08:00', '小橘吃了乾糧40克，每公斤3600大卡'), msg('m2', '爸爸', '08:10', '小橘早上有吃乾糧40克')]
  const snapshot = st => JSON.stringify(st.events)
  await t('P1 可能重複觸發關係候選；合格候選只附在問題上，不改任何事件', async () => {
    const st = R.newState({ pets: ['小橘'] }); R.applyMessage(st, dupMsgs[0])
    let calls = 0; let len = 0; let before = null
    const mock = async (text, ctx) => { calls++; len = text.length; before = snapshot(st); return { relations: [{ event_ids: ctx.open_questions[0].event_ids, type: 'same_event', evidence: ['小橘早上有吃乾糧40克', '小橘吃了乾糧40克'], missing: ['feeder'], suggested_question: '爸爸說的是媽媽早上餵的那次嗎？', qty: 999 }] } }
    const r = await H.applyMessageHybrid(st, dupMsgs[1], { modelCall: mock })
    assert.equal(calls, 1); assert.ok(len <= H.LIMITS.maxContextChars); assert.equal(r.audit.route, 'relation_suggested')
    assert.equal(snapshot(st), before, '模型回覆後事件完全不變')
    const q = R.openQuestions(st).find(x => x.code === 'possible_duplicate'); assert.equal(q.ai.type, 'same_event'); assert.equal(q.ai.source, 'model'); assert.ok(!('qty' in q.ai))
    assert.equal(V.buildView(st).byPet['小橘'].confirmedKcal, 144, '合計只由規則與家人回答決定')
  })
  await t('P1 關係候選：事件編號、引句、補造數字或營養、缺項列舉不合格 → 拒絕', () => {
    const st = R.newState({ pets: ['小橘'] }); R.applyMessage(st, dupMsgs[0]); R.applyMessage(st, dupMsgs[1])
    const qs = R.openQuestions(st); const { ctx } = H.buildRelationContext(st, dupMsgs[1], qs)
    const ok = { event_ids: qs[0].eventIds, type: 'same_event', evidence: ['小橘早上有吃乾糧40克'], missing: ['feeder'], suggested_question: '是同一次嗎？' }
    assert.deepEqual(H.validateRelation(ok, dupMsgs[1], ctx).why, [])
    const why = c => H.validateRelation({ ...ok, ...c }, dupMsgs[1], ctx).why
    assert.ok(why({ event_ids: ['E99'] }).includes('event_ids_invalid'))
    assert.ok(why({ evidence: ['小橘吃了60克'] }).includes('evidence_not_in_source'))
    assert.ok(why({ suggested_question: '是不是吃了60克？' }).includes('question_invents_number'))
    assert.ok(why({ type: 'merge_now' }).includes('type_invalid'))
    assert.ok(why({ missing: ['weight'] }).includes('missing_invalid'))
    const st2 = R.newState({ pets: ['小橘'] }); const m1 = msg('m1', '媽媽', '08:00', '小橘吃了乾糧40克'); const m2 = msg('m2', '爸爸', '08:10', '小橘有吃乾糧40克')
    R.applyMessage(st2, m1); R.applyMessage(st2, m2); const c2 = H.buildRelationContext(st2, m2, R.openQuestions(st2)).ctx
    assert.ok(H.validateRelation({ ...ok, event_ids: R.openQuestions(st2)[0].eventIds, evidence: ['小橘有吃乾糧40克'], suggested_question: '熱量是多少大卡？' }, m2, c2).why.includes('question_invents_nutrition'))
  })
  await t('P1 呼叫時機：不只詞典外食物；無模型時記錄需要但不呼叫；與抽取共用每則 1 次額度', async () => {
    const st = R.newState({ pets: ['小橘'] }); R.applyMessage(st, dupMsgs[0])
    const r = await H.applyMessageHybrid(st, dupMsgs[1], {})
    assert.equal(r.audit.route, 'relation_model_needed'); assert.ok(r.audit.relationTriggers.includes('possible_duplicate')); assert.equal(st.modelCalls, 0)
    const st2 = R.newState({ pets: ['小橘', '小黑'] }); let calls = 0
    const r2 = await H.applyMessageHybrid(st2, msg('m1', '媽媽', '08:00', '小橘和小黑一起吃了一罐罐頭，小橘還偷吃了桌上的東西'), { modelCall: async () => { calls++; return { mentions: [], relations: [] } } })
    assert.equal(calls, 1); assert.ok(r2.audit.relationTriggers.includes('allocation_unknown')); assert.equal(r2.audit.relationSkipped, 'call_budget_used')
    const st3 = R.newState({ pets: ['小橘'] }); let c3 = 0
    await H.applyMessageHybrid(st3, msg('m1', '媽媽', '08:00', '小橘吃了乾糧40克'), { modelCall: async () => { c3++; return {} } })
    assert.equal(c3, 0, '沒有歧義就不呼叫')
  })
  await t('P1 模型錯誤 → 問題照常提出、不帶 AI 建議', async () => {
    const st = R.newState({ pets: ['小橘'] }); R.applyMessage(st, dupMsgs[0])
    const r = await H.applyMessageHybrid(st, dupMsgs[1], { modelCall: async () => 'not json' })
    assert.equal(r.audit.route, 'relation_model_error'); const q = R.openQuestions(st).find(x => x.code === 'possible_duplicate'); assert.ok(q && !q.ai)
  })

  // ---------- L1：純 LLM 臂格式檢查 ----------
  await t('純 LLM：格式錯誤記為無效回答（保留分母）', async () => {
    const sc = require(path.join(root, 'data/dev_scenarios.json')).scenarios[0]
    const p = await LLM.runLlmOnly(sc, async () => '{"events":[{"pet":"小橘","item":"kibble","status":"ok"}],"confirmedKcal":{}}')
    assert.ok(p.error); const r = scoreScenario(sc, p); assert.equal(r.valid, false); assert.equal(r.main, false)
  })
  await t('純 LLM：提示包含整段對話，與混合式使用相同評分', async () => {
    const sc = require(path.join(root, 'data/dev_scenarios.json')).scenarios.find(s => s.id === 'R03')
    const prompt = LLM.buildPrompt(sc)
    for (const m of sc.messages) assert.ok(prompt.includes(m.text))
    const p = await LLM.runLlmOnly(sc, async () => JSON.stringify({ actions: { m1: ['new'], m2: ['possible_duplicate'] }, events: [{ pet: '小橘', item: 'dry', status: 'confirmed', intake: 'estimated', qty: { value: 40, unit: 'g' }, kcal: 144 }, { pet: '小橘', item: 'dry', status: 'pending' }], confirmedKcal: { 小橘: 0 }, estimatedKcal: { 小橘: 144 }, openQuestions: ['possible_duplicate', 'intake_check'], alerts: [] }))
    assert.equal(scoreScenario(sc, p).main, true, '評分器對 LLM 臂與規則臂一視同仁')
  })
  await t('gemini 介面：沒有金鑰時拒絕建立（不會默默用假資料）', () => {
    const { makeGemini } = require(path.join(root, 'src/gemini.js'))
    assert.throws(() => makeGemini({ apiKey: '' }), /GEMINI_API_KEY/)
  })

  console.log(fail ? `FAIL ${fail} / ${pass + fail}` : `PASS ${pass}/${pass}`)
  process.exit(fail ? 1 : 0)
})()
