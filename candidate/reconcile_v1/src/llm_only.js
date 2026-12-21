/*
 * llm_only.js — 純 LLM 對照臂：把整段對話交給模型，要求直接輸出對帳結果。
 * 不使用任何本地規則；只做 JSON 解析與格式檢查（格式錯誤即記為無效回答，保留分母）。
 * 與混合式相同的輸出格式與評分，確保比較公平。
 */
'use strict'
const STATUSES = ['confirmed', 'pending', 'conflict']
const INTAKES = ['confirmed', 'estimated', 'unknown']
const ACTIONS = ['new', 'duplicate', 'possible_duplicate', 'supplement', 'correction', 'conflict', 'retraction', 'planned', 'answer', 'label_info']
const QCODES = ['possible_duplicate', 'conflict', 'value_check', 'served_or_eaten', 'target_ambiguous', 'pet_unknown', 'allocation_unknown', 'unknown_food', 'quantity_unknown', 'label_check', 'label_basis', 'label_unknown', 'intake_check']
const ITEMS = ['dry', 'can', 'jerky', 'puree', 'freeze_dried', 'treat', 'meat', 'milk', 'other']

const INSTRUCTIONS = [
  '你是家庭寵物飲食對帳助手。家人會陸續傳訊息回報餵食。請把整段對話對帳成一本手帳。',
  '規則：同一次餵食被不同人回報只算一次；無法確定是否同一次 → 後一筆 status=pending 並提出 possible_duplicate；',
  '原回報者或餵食者的更正直接套用；其他人說法不同 → conflict；只有打算、後來取消的不列入 events；',
  '不能把未知當成零，也不能補造數字；熱量只用訊息裡的標示計算；放進碗的量與吃下的量要分清楚。',
  '每筆 confirmed 事件要標 intake：confirmed=訊息明說吃下、吃完、剩多少或吃幾成；estimated=只知道給了／倒了多少（不等於吃下）；unknown=份量不知道。',
  'qty：intake=confirmed 填吃下的量，estimated 填給的量，unknown 不填。同一人短時間再傳同樣份量不能直接當重複，要 possible_duplicate。',
  '數值不合理（剩的比給的多、比例超過 1、份量或標示離譜）→ pending + value_check；不在常見寵物食物清單的食物 → item=other、pending + unknown_food；',
  '兩隻一起吃但沒說各吃多少 → pet=null、pending + allocation_unknown；照片標示未經使用者核對 → 熱量只算估計並提出 label_check；',
  '說「昨天／昨晚／前天」的是補登，記到那一天；只有 intake=estimated 的已確認事件要提出 intake_check。',
  'kcal 無法計算時填 null。confirmedKcal 只加總 status=confirmed、intake=confirmed、熱量已知且標示已核對的事件；estimatedKcal 加總其他已確認且算得出熱量的事件。',
  '「按鈕回答」列代表家人按了某問題的選項，請照答案更新結果。',
  'alerts：同一隻寵物 60 分鐘內被餵兩次同類食物（且不是待確認的重複）時輸出 repeat_feeding。',
  `每則訊息的 actions 只能用：${ACTIONS.join(', ')}；閒聊給空陣列。status 只能用：${STATUSES.join(', ')}；intake 只能用：${INTAKES.join(', ')}。`,
  `openQuestions 只能用：${QCODES.join(', ')}。item 只能用：${ITEMS.join(', ')}（dry=乾糧飼料, can=罐頭, jerky=肉乾）。`,
  '只輸出 JSON：{"actions":{"m1":["new"]},"events":[{"pet":"","item":"dry","status":"confirmed","intake":"estimated","qty":{"value":40,"unit":"g"},"kcal":144}],"confirmedKcal":{"寵物":0},"estimatedKcal":{"寵物":144},"confirmedKcalByDate":{"2026-12-21":{"寵物":0}},"estimatedKcalByDate":{"2026-12-21":{"寵物":144}},"openQuestions":[],"alerts":[]}。份量單位：克用 g，其餘用原文量詞（罐、條…）。'
].join('\n')

function buildPrompt (sc) {
  const lines = sc.messages.map(m => m.answer ? `${m.id}｜按鈕回答：${m.answer.code} = ${JSON.stringify(m.answer.value)}`
    : `${m.id}｜${m.ts.slice(0, 16).replace('T', ' ')}｜${m.sender}${m.source && m.source !== 'text' ? '（' + m.source + '）' : ''}：${m.text || ''}${m.label ? ` [包裝照片辨識，${m.label.userChecked ? '使用者已核對' : '使用者尚未核對'}：` + JSON.stringify({ ...m.label, userChecked: undefined }) + ']' : ''}`)
  return `${INSTRUCTIONS}\n\n寵物：${sc.pets.join('、')}\n對話：\n${lines.join('\n')}`
}

function parseOutput (raw) {
  let o = raw
  if (typeof raw === 'string') o = JSON.parse(raw.replace(/^```(?:json)?|```$/g, '').trim())
  if (!o || typeof o !== 'object' || !o.events || !o.confirmedKcal) throw Error('schema')
  for (const e of o.events) if (!STATUSES.includes(e.status) || !ITEMS.includes(e.item) || (e.status === 'confirmed' && !INTAKES.includes(e.intake))) throw Error('enum')
  return { actions: o.actions || {}, events: o.events, confirmedKcal: o.confirmedKcal, estimatedKcal: o.estimatedKcal || {}, confirmedKcalByDate: o.confirmedKcalByDate || {}, estimatedKcalByDate: o.estimatedKcalByDate || {}, openQuestions: o.openQuestions || [], alerts: o.alerts || [] }
}

async function runLlmOnly (sc, modelCall) {
  const prompt = buildPrompt(sc)
  try {
    const raw = await modelCall(prompt, { arm: 'llm_only', scenario: sc.id })
    return { id: sc.id, ...parseOutput(raw), modelCalls: 1, contextChars: prompt.length }
  } catch (err) { return { id: sc.id, error: String(err && err.message || err).slice(0, 200), modelCalls: 1, contextChars: prompt.length } }
}

module.exports = { runLlmOnly, buildPrompt, parseOutput }
