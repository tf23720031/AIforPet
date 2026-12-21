/* predict.js — 把對帳狀態轉成三臂共用的預測格式 */
'use strict'
const R = require('./reconcile.js')
const V = require('./ledger.js')
function predictionFromState (id, state) {
  const view = V.buildView(state)
  const actions = {}
  for (const l of state.log) actions[l.msgId] = l.actions.filter(a => a.type !== 'ignored').map(a => a.type)
  // 待確認／矛盾的紀錄不輸出攝取與份量（尚未成立）；qty = 已確認的實吃量，或估計攝取的投放／餵食量
  const events = state.events.filter(e => R.visible(e) && e.lifecycle !== 'planned').map(e => e.status === 'confirmed'
    ? { pet: e.pet, item: e.item ? e.item.key : null, status: e.status, intake: e.intake, qty: e.eaten || e.estimate || null, kcal: e.kcal, kcalStatus: e.kcalStatus }
    : { pet: e.pet, item: e.item ? e.item.key : null, status: e.status })
  const confirmedKcal = {}; const estimatedKcal = {}
  for (const [p, v] of Object.entries(view.byPet)) { confirmedKcal[p] = v.confirmedKcal; estimatedKcal[p] = v.estimatedKcal }
  const byDate = k => Object.fromEntries(Object.entries(view.byDate).map(([d, o]) => [d, Object.fromEntries(Object.entries(o).map(([p, x]) => [p, x[k]]))]))
  return { id, actions, events, confirmedKcal, estimatedKcal, confirmedKcalByDate: byDate('confirmedKcal'), estimatedKcalByDate: byDate('estimatedKcal'), openQuestions: [...new Set(view.questions.map(q => q.code))], alerts: [...new Set(view.alerts.map(a => a.code))], modelCalls: state.modelCalls, contextChars: state.modelChars }
}
module.exports = { predictionFromState }
