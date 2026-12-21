/*
 * gemini.js — 真實 Gemini 呼叫（只供持有人授權的 L3 實測；CI 與測試從不載入真實金鑰）
 * 金鑰只從呼叫端傳入（例如 process.env.GEMINI_API_KEY），本檔不讀檔、不記錄金鑰。
 */
'use strict'
function makeGemini ({ apiKey, model = 'gemini-3.5-flash-lite', timeoutMs = 20000 } = {}) {
  if (!apiKey) throw Error('GEMINI_API_KEY 未設定：真實 API 實測需由持有人在自己的環境提供')
  return async function modelCall (prompt) {
    const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
      method: 'POST', signal: AbortSignal.timeout(timeoutMs),
      headers: { 'content-type': 'application/json', 'x-goog-api-key': apiKey },
      body: JSON.stringify({ contents: [{ role: 'user', parts: [{ text: prompt }] }], generationConfig: { temperature: 0, responseMimeType: 'application/json' } })
    })
    if (!res.ok) throw Error('gemini_http_' + res.status)
    const j = await res.json()
    const t = j && j.candidates && j.candidates[0] && j.candidates[0].content && j.candidates[0].content.parts && j.candidates[0].content.parts.map(p => p.text || '').join('')
    if (!t) throw Error('gemini_empty')
    return t
  }
}
module.exports = { makeGemini }
