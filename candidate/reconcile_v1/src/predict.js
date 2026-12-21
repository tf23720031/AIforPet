/* predict.js — 把對帳狀態轉成三臂共用的預測格式 */
'use strict'
const R = require('./reconcile.js')
const V = require('./ledger.js')
function predictionFromState (id, state) {
  const view = V.buildView(state)
  const actions = {}
  for (const l of state.log) actions[l.msgId] = l.actions.filter(a => a.type !== 'ignored').map(a => a.type)
  const events = state.events.filter(e => R.visible(e) && e.lifecycle !== 'planned').map(e => ({ pet: e.pet, item: e.item ? e.item.key : null, status: e.status, eaten: e.eaten, kcal: e.kcal }))
  const confirmedKcal = {}
  for (const [p, v] of Object.entries(view.byPet)) confirmedKcal[p] = v.confirmedKcal
  return { id, actions, events, confirmedKcal, openQuestions: [...new Set(view.questions.map(q => q.code))], alerts: [...new Set(view.alerts.map(a => a.code))], modelCalls: state.modelCalls, contextChars: state.modelChars }
}
module.exports = { predictionFromState }
