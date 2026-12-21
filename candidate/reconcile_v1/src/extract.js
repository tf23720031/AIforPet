/*
 * extract.js — reconcile_v1 單則訊息規則抽取（零依賴，Node / 瀏覽器）
 * 把一則家人訊息拆成「餵食提及 mention」與「訊息層線索 cues」。
 * 不判斷與既有紀錄的關係（那是 reconcile.js 的工作），也不呼叫任何模型。
 * 每個欄位都保留原文位置（start/end 以 normalize 後字串為準，quote 為原文片段）。
 */
'use strict'

const CN = { 零: 0, 〇: 0, 一: 1, 二: 2, 兩: 2, 三: 3, 四: 4, 五: 5, 六: 6, 七: 7, 八: 8, 九: 9 }
const CN_UNIT = { 十: 10, 百: 100, 千: 1000, 萬: 10000 }

function cnToNumber (s) {
  if (/^[0-9.]+$/.test(s)) return Number(s)
  let total = 0; let section = 0; let num = 0
  for (const ch of s) {
    if (ch in CN) num = CN[ch]
    else if (ch === '萬') { section = (section + num) * 10000; total += section; section = 0; num = 0 }
    else if (ch in CN_UNIT) { section += (num || 1) * CN_UNIT[ch]; num = 0 } else return NaN
  }
  return total + section + num
}

const WEIGHT_UNITS = ['公克', '克', 'g', 'G', '公斤', 'kg', 'KG']
const COUNT_UNITS = ['湯匙', '茶匙', '罐', '包', '條', '塊', '匙', '杯', '顆', '粒', '片', '根', '份', '碗', '袋', '支']
const UNIT_RE = '(?:公克|公斤|kg|KG|g|G|克|湯匙|茶匙|罐|包|條|塊|匙|杯|顆|粒|片|根|份|碗|袋|支)'
const CN_RUN = '[零〇一二兩三四五六七八九十百千萬]+'

/* 正規化：全形轉半形、去掉語音贅詞空白、中文數字（僅在單位、大卡、分之前）轉阿拉伯數字。
 * 保留 map：normalize 後每個字元對應原文位置，方便回推 quote。 */
function normalize (text) {
  const src = String(text || '')
  let out = ''; let map = []
  for (let i = 0; i < src.length; i++) {
    let ch = src[i]
    const code = ch.charCodeAt(0)
    if (code >= 0xFF01 && code <= 0xFF5E) ch = String.fromCharCode(code - 0xFEE0)
    if (ch === '\u3000') ch = ' '
    out += ch; map.push(i)
  }
  // 語音贅詞：只移除獨立出現（前後為空白或標點）的語助詞
  const fillers = /(^|[\s，,。])(?:呃|嗯|欸|那個|就是說|喔|哦|啦|耶)(?=[\s，,。]|$)/g
  ;({ out, map } = replaceKeepMap(out, map, fillers, (m, p1) => p1))
  // 中文數字（後接單位／大卡／kcal／分之）
  const numRe = new RegExp('(' + CN_RUN + ')(?=\\s*(?:' + UNIT_RE + '|大卡|千卡|卡|kcal|Kcal|KCAL|分之))', 'g')
  ;({ out, map } = replaceKeepMap(out, map, numRe, m => {
    const n = cnToNumber(m)
    return Number.isFinite(n) ? String(n) : m
  }))
  // 分數：「三分之一」→ 3分之1
  ;({ out, map } = replaceKeepMap(out, map, /分之([零〇一二兩三四五六七八九十]+)/g, (m, a) => { const n = cnToNumber(a); return Number.isFinite(n) ? '分之' + n : m }))
  // 數字中的千分位逗號
  ;({ out, map } = replaceKeepMap(out, map, /(\d),(\d{3})/g, (m, a, b) => a + b))
  // 移除多餘空白（語音轉字常見），保留於數字與英文單位之間的不影響
  ;({ out, map } = replaceKeepMap(out, map, /\s+/g, () => ''))
  return { text: out, map, source: src }
}

function replaceKeepMap (str, map, re, fn) {
  let out = ''; const nmap = []; let last = 0
  str.replace(re, (...args) => {
    const m = args[0]; const off = args[args.length - 2]
    out += str.slice(last, off); nmap.push(...map.slice(last, off))
    const rep = fn(...args)
    const anchor = map[off] ?? (map[map.length - 1] || 0)
    for (let k = 0; k < rep.length; k++) nmap.push(k < m.length ? map[off + k] : anchor)
    out += rep; last = off + m.length
    return m
  })
  out += str.slice(last); nmap.push(...map.slice(last))
  return { out, map: nmap }
}

function quoteOf (norm, start, end) {
  if (start >= end) return { quote: '', start: 0, end: 0 }
  const s = norm.map[start]; const e = (norm.map[end - 1] ?? s) + 1
  return { quote: norm.source.slice(s, e), start: s, end: e }
}

/* 品項詞典：key 為比對用類別；名詞依長度由長到短比對 */
const ITEM_NOUNS = [
  ['乾飼料', 'dry'], ['乾糧', 'dry'], ['飼料', 'dry'], ['貓糧', 'dry'], ['狗糧', 'dry'], ['乾乾', 'dry'],
  ['主食罐', 'can'], ['副食罐', 'can'], ['罐頭', 'can'], ['罐罐', 'can'],
  ['肉乾', 'jerky'], ['肉泥', 'puree'], ['凍乾', 'freeze_dried'], ['零食', 'treat'], ['餅乾', 'treat'], ['潔牙骨', 'treat'],
  ['雞胸肉', 'meat'], ['雞肉', 'meat'], ['鮮食', 'meat'], ['羊奶', 'milk'], ['牛奶', 'milk']
].sort((a, b) => b[0].length - a[0].length)

const PERSONS = ['外婆', '外公', '阿嬤', '阿公', '奶奶', '爺爺', '媽媽', '爸爸', '哥哥', '姊姊', '姐姐', '弟弟', '妹妹', '阿姨', '叔叔', '姑姑', '舅舅', '老公', '老婆', '我']
const STOP_CHARS = new Set('把整吃餵給了的些點半一二兩三四五六七八九十個也又再還都剛才那這同樣款跟和與及隻放倒開拿是在裡碗包罐條塊牠他她它說有沒已經過要把就先後今天早晚上中午下0123456789'.split(''))

const RE = {
  correction: /更正|說錯|打錯|記錯|搞錯|應該是|其實是|其實(?:只有|才|只)|改成|改為|不是[^，。,]{0,10}[，,]?是/,
  dupRef: /同一次|同一餐|就是[^，。,]{0,10}(那次|那餐|說的|講的)|剛剛說的|剛才說的|已經說過|重複/,
  notSame: /不是同一次|不同次|不是同一餐|另外餵|另外給|是另一次/,
  isSame: /(^|[^不])(是同一次|同一餐|就是那次|就是同一次|是一樣的那次)/,
  additional: /另外|又|再|多給|加碼|第二次/,
  also: /也/,
  reference: /那罐|那包|那條|那塊|那個|剛剛那|剛才那|同一包|同一罐|這包|這罐|那碗|同款|一樣的/,
  retractWhole: /(後來|結果|最後|其實)(?:就)?(沒有?|不)(餵|給|吃)|取消|不算|撤回|算了/,
  planned: /等一下要|待會要|晚點要|打算|準備要|準備給|等等要|要給|要餵|會給|會餵/,
  negated: /沒(有)?(吃|餵|給)|不吃|不肯吃|還沒(吃|餵|給)/,
  feedVerb: /餵|給|吃|放|倒|開了|添|加了/,
  served: /放了?|倒了?|(?<!包)裝了?|添了?|開了/,
  eatenVerb: /吃了|吃掉|吃完|吃光|吃下|吃/,
  given: /餵|給/,
  leftoverN: new RegExp('(?:吃)?剩(?:下)?(?:了)?(\\d+(?:\\.\\d+)?)\\s*(' + UNIT_RE + ')?'),
  leftoverUnknown: /剩下的?沒吃|沒吃完|有剩|剩(?:下)?(?:一點|一些|一口|不少)/,
  ratio: /只吃了?(一半|半(?:罐|包|碗|份)?|(\d+)分之(\d+)|(\d)成)|吃了?一半|吃了?(\d+)分之(\d+)/,
  allEaten: /(?<![沒未])吃(?:完了?|光)|全部吃/,
  dayBack2: /前天|前晚|前日/,
  dayBack1: /昨天|昨晚|昨日|昨夜/,
  slot: /(早上|早餐|上午|中午|午餐|下午|晚上|晚餐|傍晚|宵夜|半夜|睡前)/
}
const SLOT_MAP = { 早上: 'morning', 早餐: 'morning', 上午: 'morning', 中午: 'noon', 午餐: 'noon', 下午: 'afternoon', 晚上: 'evening', 晚餐: 'evening', 傍晚: 'evening', 宵夜: 'night', 半夜: 'night', 睡前: 'night' }

function unitNorm (u) {
  if (!u) return null
  if (/^(公克|克|g|G)$/.test(u)) return 'g'
  if (/^(公斤|kg|KG)$/.test(u)) return 'kg'
  return u
}

function findItem (clause, pets) {
  for (const [noun, key] of ITEM_NOUNS) {
    const i = clause.indexOf(noun)
    if (i >= 0) return { noun, key, index: i, length: noun.length, brand: brandBefore(clause, i, pets) }
  }
  // 品牌＋單字「罐」：例如「月亮罐」（排除數量後的單位，如「半罐」「1罐」）
  for (const m of clause.matchAll(/([\u4e00-\u9fff]{2,4})罐(?!頭)/g)) {
    const brand = cleanBrand(m[1], pets)
    if (brand && brand.length >= 2) return { noun: '罐', key: 'can', index: m.index + m[1].length - brand.length, length: brand.length + 1, brand }
  }
  return null
}
/* 餵食動詞或份量後面的詞典外名詞（例：「吃了20克地瓜」）；單字只收常見食物字，其餘需兩字以上 */
const FOOD_STOP = /^(東西|一些|一點|一口|多少|什麼|啥|很多|不少|好多|好了?|飽|飯|完|光|掉|過|下|沒有?|囉|喔|啦|了)$/
const FOOD_SINGLE = new Set('蛋魚肉蝦粥麵'.split(''))
function guessUnknownFood (c, pets) {
  let s = c
  for (const p of [...(pets || []), ...PERSONS]) s = s.split(p).join('#')
  const Q = '(?:\\d+(?:\\.\\d+)?\\s*(?:' + UNIT_RE + '))'
  const m = s.match(new RegExp('(?:吃了?|餵了?|給了?|倒了?|加了?|喝了?)#?(?:吃了?)?' + Q + '?的?([\\u4e00-\\u9fff]{1,6})$')) || s.match(new RegExp(Q + '的?([\\u4e00-\\u9fff]{1,6})$'))
  if (!m) return null
  const noun = m[1].replace(/[了啦喔呢吧耶啊呀囉嗎]+$/, '').replace(/^.*的/, '') // 「吃剩的白飯」→「白飯」
  if (!noun || FOOD_STOP.test(noun) || (noun.length === 1 && !FOOD_SINGLE.has(noun)) || [...noun].every(ch => STOP_CHARS.has(ch))) return null
  return { noun, key: 'other', brand: null, unknown: true }
}
function brandBefore (clause, i, pets) { return cleanBrand(clause.slice(Math.max(0, i - 6), i), pets) }
function cleanBrand (s, pets) {
  for (const p of [...(pets || []), ...PERSONS]) { const k = s.lastIndexOf(p); if (k >= 0) s = s.slice(k + p.length) }
  s = s.replace(new RegExp('^.*\\d(?:\\.\\d+)?\\s*' + UNIT_RE), '') // 「40克星星飼料」的品牌是「星星」
  let out = ''
  for (let k = s.length - 1; k >= 0; k--) { if (STOP_CHARS.has(s[k])) break; out = s[k] + out }
  for (const p of PERSONS) if (out.endsWith(p)) out = out.slice(0, -p.length)
  return out.length >= 2 ? out : null
}

function findPets (clause, pets) {
  const found = []
  for (const p of pets || []) { let i = clause.indexOf(p); while (i >= 0) { found.push({ name: p, index: i }); i = clause.indexOf(p, i + p.length) } }
  return found.sort((a, b) => a.index - b.index)
}

function findFeeder (clause, sender) {
  // 轉述：「媽媽說她早上有餵」→ 餵食者是媽媽，回報者是傳訊息的人
  const rel = clause.match(new RegExp('(' + PERSONS.filter(p => p !== '我').join('|') + ')說(?:她|他)?[^，。,]{0,6}?(?:餵|給)'))
  if (rel) return { who: rel[1], self: rel[1] === sender, index: rel.index, quote: rel[1], relayed: true }
  // 「X（已經/有/剛剛）餵/給」或句首人物
  for (const p of PERSONS) {
    // 人物與動詞之間可有至多 4 個修飾字（時間、已經、只、也…），但不得夾著另一位人物
    const re = new RegExp(p + '((?:(?!' + PERSONS.join('|') + ')[^，。,\\d]){0,4}?)(?:餵|給|放|倒|開)')
    const m = clause.match(re)
    if (m) return { who: p === '我' ? sender : p, self: p === '我' || p === sender, index: m.index, quote: p }
  }
  return null
}

function parseLabel (clause) {
  let m
  const K = '(大卡|千卡|kcal|Kcal|KCAL|卡)'
  if ((m = clause.match(new RegExp('每\\s*(公斤|kg|KG)\\s*(\\d+(?:\\.\\d+)?)\\s*' + K)))) return { kcal: +m[2], per: 'kg', index: m.index, length: m[0].length }
  if ((m = clause.match(new RegExp('(\\d+(?:\\.\\d+)?)\\s*' + K + '\\s*/\\s*(公斤|kg|KG)')))) return { kcal: +m[1], per: 'kg', index: m.index, length: m[0].length }
  if ((m = clause.match(new RegExp('(?:^|[^\\d.])1\\s*(公斤|kg|KG)\\s*(?:約|有|是)?\\s*(\\d+(?:\\.\\d+)?)\\s*' + K)))) return { kcal: +m[2], per: 'kg', index: m.index, length: m[0].length }
  if ((m = clause.match(new RegExp('每\\s*100\\s*(公克|克|g)\\s*(\\d+(?:\\.\\d+)?)\\s*' + K)))) return { kcal: +m[2], per: '100g', index: m.index, length: m[0].length }
  if ((m = clause.match(new RegExp('每\\s*(' + COUNT_UNITS.join('|') + ')\\s*(\\d+(?:\\.\\d+)?)\\s*' + K)))) return { kcal: +m[2], per: 'unit', unit: m[1], index: m.index, length: m[0].length }
  if ((m = clause.match(new RegExp('(?:^|[^\\d.])1\\s*(' + COUNT_UNITS.join('|') + ')\\s*(\\d+(?:\\.\\d+)?)\\s*' + K)))) return { kcal: +m[2], per: 'unit', unit: m[1], index: m.index, length: m[0].length, oneUnit: true }
  if ((m = clause.match(new RegExp('(\\d+(?:\\.\\d+)?)\\s*' + K + '\\s*/\\s*(' + COUNT_UNITS.join('|') + ')')))) return { kcal: +m[1], per: 'unit', unit: m[3], index: m.index, length: m[0].length }
  return null
}

function parseQty (clause, label) {
  // 去掉標示片段，避免把「每公斤3600」當份量
  let c = clause
  if (label) c = c.slice(0, label.index) + '#'.repeat(label.length) + c.slice(label.index + label.length)
  c = c.replace(new RegExp('剩(?:下)?(?:了)?\\d+(?:\\.\\d+)?\\s*' + UNIT_RE + '?'), s => '#'.repeat(s.length))
  let m = c.match(new RegExp('(\\d+(?:\\.\\d+)?)\\s*(' + UNIT_RE + ')'))
  const whole = c.match(/(?:一)?整(罐|包|條|塊|碗|份|杯|袋)/)
  if (whole && !m) return { value: 1, unit: whole[1], index: whole.index, length: whole[0].length, whole: true }
  const half = c.match(/半(罐|包|條|塊|碗|份|杯|匙|顆|片|根)/)
  if (half && (!m || half.index < m.index)) return { value: 0.5, unit: half[1], index: half.index, length: half[0].length }
  if (m) {
    const v = +m[1]; const u = unitNorm(m[2])
    if (u === 'kg') return { value: v * 1000, unit: 'g', index: m.index, length: m[0].length }
    return { value: v, unit: u, index: m.index, length: m[0].length }
  }
  m = c.match(/(\d+)分之(\d+)/)
  return null
}

function parseRatio (clause) {
  const m = clause.match(RE.ratio)
  if (!m) return null
  let r = 0.5
  if (m[2] && m[3]) r = +m[3] / +m[2]
  else if (m[4]) r = +m[4] / 10
  else if (m[5] && m[6]) r = +m[6] / +m[5] // 不夾限：>1 交由對帳核心列為「數值待核對」
  return { value: r, index: m.index, length: m[0].length }
}

function splitClauses (t) {
  const out = []; const re = /[^，,。；;！!？?\n]+/g; let m
  while ((m = re.exec(t))) {
    // 「罐頭半罐和肉乾一條」：連接詞兩側都有品項才切，避免切開「小橘和小黑」
    const parts = m[0].split(/(?:和|跟|還有|以及|加上)/)
    const nounRe = new RegExp(ITEM_NOUNS.map(x => x[0]).join('|'))
    if (parts.length > 1 && parts.filter(x => nounRe.test(x)).length > 1) {
      let off = 0; const src = m[0]
      for (const part of parts) { const i = src.indexOf(part, off); out.push({ text: part, start: m.index + i }); off = i + part.length }
    } else out.push({ text: m[0], start: m.index })
  }
  return out
}

/* 主函式
 * msg: { id, sender, ts, text, source?, label? }  ctx: { pets: [] }
 * 回傳 { msgId, sender, mentions, cues, residual, clauses } */
function extractMessage (msg, ctx) {
  const pets = (ctx && ctx.pets) || []
  const norm = normalize(msg.text || '')
  const t = norm.text
  const cues = {
    correction: RE.correction.test(t),
    dupRef: RE.dupRef.test(t),
    isSame: RE.isSame.test(t) && !RE.notSame.test(t),
    notSame: RE.notSame.test(t),
    additional: RE.additional.test(t),
    also: RE.also.test(t),
    reference: RE.reference.test(t),
    retractWhole: RE.retractWhole.test(t),
    oldQty: null,
    dayOffset: RE.dayBack2.test(t) ? 2 : (RE.dayBack1.test(t) ? 1 : 0), // 補登：以 Asia/Taipei 日期回推
    slot: null,
    source: msg.source || 'text'
  }
  const slotM = t.match(RE.slot); if (slotM) cues.slot = SLOT_MAP[slotM[1]]
  const nm = t.match(new RegExp('不是(\\d+(?:\\.\\d+)?)\\s*(' + UNIT_RE + ')'))
  if (nm) cues.oldQty = { value: +nm[1], unit: unitNorm(nm[2]) }

  const mentions = []; const residual = []
  let lastPet = null; let lastItem = null; let lastFeeder = null; let lastVerb = null
  const clauses = splitClauses(t)
  for (const cl of clauses) {
    let c = cl.text
    // 「不是40克」只是被更正的舊值，不當份量
    if (cues.oldQty) c = c.replace(new RegExp('不是\\d+(?:\\.\\d+)?\\s*' + UNIT_RE), s => '#'.repeat(s.length))
    const petHits = findPets(c, pets)
    const negClause = RE.negated.test(c) && !RE.leftoverUnknown.test(c) && !RE.leftoverN.test(c)
    if (negClause && petHits.length && !RE.retractWhole.test(c)) {
      // 「小黑沒吃」：明示某寵物未吃，不產生事件
      for (const p of petHits) mentions.push(blank({ kind: 'negated_pet', pet: p.name, clause: cl, norm, msg }))
      continue
    }
    let item = findItem(c, pets)
    const label = parseLabel(c)
    const qty = parseQty(c, label)
    const ratio = parseRatio(c)
    const allEaten = RE.allEaten.test(c)
    const lo = c.match(RE.leftoverN)
    const leftover = lo ? { value: +lo[1], unit: unitNorm(lo[2]) || (qty && qty.unit) || null } : (RE.leftoverUnknown.test(c) ? 'unknown' : null)
    // 詞典外食物（P0-6）：不忽略、不繼承前一筆品項，記為 other 並交給混合式路由
    if (!item && !label && !ratio && !allEaten && !leftover && RE.feedVerb.test(c) && !RE.negated.test(c) && !RE.planned.test(c)) {
      const u = guessUnknownFood(c, pets)
      if (u) { item = u; residual.push({ text: c, reason: 'unknown_food', ...quoteOf(norm, cl.start, cl.start + cl.text.length) }) }
    }
    const feeder = findFeeder(c, msg.sender)
    let pet = petHits.length ? petHits[0].name : null
    let petInferred = false
    if (!pet && /牠|它|他|她/.test(c) && lastPet) { pet = lastPet; petInferred = true }
    const planned = RE.planned.test(c) && !/已經|剛剛|剛才|了$/.test(c.replace(/要給|要餵/, ''))
    const role = RE.served.test(c) ? 'served' : (RE.eatenVerb.test(c) && !RE.given.test(c) ? 'eaten' : (RE.given.test(c) ? 'given' : null))
    const hasFeedVerb = RE.feedVerb.test(c)

    const isFeeding = !!(item || qty) && (hasFeedVerb || qty || item)
    if (!item && !qty && !label && !ratio && !leftover && !allEaten && cues.correction && petHits.length) {
      const mm = blank({ kind: 'correction_pet', pet: petHits[petHits.length - 1].name, clause: cl, norm, msg }); mentions.push(mm); continue
    }
    if (!item && !qty && !label && !ratio && !leftover && !allEaten) {
      if (hasFeedVerb && !RE.retractWhole.test(c) && !cues.isSame && !cues.notSame && !cues.dupRef) residual.push({ text: c, ...quoteOf(norm, cl.start, cl.start + cl.text.length) })
      if (feeder) {
        lastFeeder = feeder
        // 句尾補述「我餵的／媽媽給的」：補到同則前一筆尚未有明確餵食者的提及
        const p = mentions[mentions.length - 1]
        if (p && p.kind === 'feeding' && !p.feederStated) { p.feeder = feeder.who; p.feederSelf = feeder.self; p.feederStated = true; p.evidence.push(quoteOf(norm, cl.start, cl.start + cl.text.length)) }
      }
      if (pet) lastPet = pet
      if (hasFeedVerb && (role === 'given' || role === 'served')) { lastVerb = { role, feeder: feeder || { who: msg.sender, self: true } }; if (residual.length && pet) residual.pop() }
      continue
    }
    // 只有標示／剩食／比例、沒有份量也沒有新品項 → 附加到同則前一個提及，否則成為「補充型提及」
    const prev = mentions.length ? mentions[mentions.length - 1] : null
    if (!qty && !item && prev && prev.kind !== 'negated_pet') {
      if (label) prev.label = mkLabel(label, cl, norm)
      if (ratio) prev.ratio = ratio.value
      if (allEaten) prev.ratio = 1
      if (leftover) prev.leftover = leftover
      if (ratio || allEaten) prev.eatenStated = true
      prev.evidence.push(quoteOf(norm, cl.start, cl.start + cl.text.length))
      continue
    }
    if (qty && !item && prev && prev.kind === 'feeding' && !prev.qty && !prev.eatenQty && !planned) {
      if (role === 'eaten') { prev.eatenQty = { value: qty.value, unit: qty.unit }; prev.eatenStated = true; if (!prev.role) prev.role = 'eaten' } else prev.qty = { value: qty.value, unit: qty.unit }
      if (pet && !prev.pet) prev.pet = pet
      prev.evidence.push(quoteOf(norm, cl.start, cl.start + cl.text.length))
      continue
    }
    if (qty && !item && prev && prev.kind === 'feeding' && prev.qty && role === 'eaten' && /只|就/.test(c)) {
      prev.eatenQty = { value: qty.value, unit: qty.unit }; prev.eatenStated = true
      prev.evidence.push(quoteOf(norm, cl.start, cl.start + cl.text.length))
      continue
    }
    if (item && label && !qty && !role) {
      const same = mentions.filter(x => x.kind === 'feeding' && x.item && x.item.key === item.key && !x.label)
      if (same.length) { for (const x of same) { x.label = mkLabel(label, cl, norm); x.evidence.push(quoteOf(norm, cl.start, cl.start + cl.text.length)) } continue }
    }
    // 「吃了半罐」且同則前面沒有可補的提及：單位「罐」本身就指罐頭類
    if (!item && qty && qty.unit === '罐' && !label && !(lastItem && petHits.length)) item = { noun: '罐', key: 'can', brand: null }
    const inheritedItem = !item && lastItem && (qty || ratio || leftover)
    const mm = blank({ kind: isFeeding ? 'feeding' : 'supplement', clause: cl, norm, msg })
    mm.pet = pet || (inheritedItem || cues.also ? null : null)
    mm.petInferred = petInferred
    mm.petExplicit = !!petHits.length || petInferred
    mm.item = item ? { noun: item.noun, key: item.key, brand: item.brand, ...(item.unknown ? { unknown: true } : {}) } : null
    mm.itemInherited = false
    if (!item && lastItem && (qty || ratio) && petHits.length) { mm.item = lastItem; mm.itemInherited = true }
    mm.qty = qty ? { value: qty.value, unit: qty.unit } : null
    mm.role = role
    mm.feeder = feeder ? feeder.who : (role === 'given' || role === 'served' ? (pet || item ? msg.sender : null) : null)
    mm.feederSelf = feeder ? feeder.self : (mm.feeder === msg.sender)
    mm.feederStated = !!feeder || ((role === 'given' || role === 'served') && !!mm.feeder)
    if (!feeder && lastFeeder && (role === 'given' || role === 'served')) { mm.feeder = lastFeeder.who; mm.feederSelf = lastFeeder.self }
    if (!role && lastVerb && (item || qty)) { mm.role = lastVerb.role; if (!feeder) { mm.feeder = lastVerb.feeder.who; mm.feederSelf = lastVerb.feeder.self; mm.feederStated = true } if (!mm.pet && lastPet) { mm.pet = lastPet; mm.petInferred = true; mm.petExplicit = true } }
    mm.label = label ? mkLabel(label, cl, norm) : null
    mm.ratio = ratio ? ratio.value : (allEaten ? 1 : null)
    mm.eatenStated = role === 'eaten' || !!ratio || allEaten
    mm.leftover = leftover
    mm.planned = planned
    mm.kind = (mm.item || mm.qty) && !(mm.qty && !mm.item && (cues.correction || cues.oldQty)) ? 'feeding' : 'supplement'
    if (mm.qty && !mm.item && !mm.pet) mm.kind = 'supplement'
    if (!mm.qty && !mm.item) mm.kind = 'supplement'
    if (mm.role === 'eaten' && mm.qty) mm.eatenQty = { value: mm.qty.value, unit: mm.qty.unit }
    if (petHits.length > 1) {
      const names = [...new Set(petHits.map(h => h.name))]
      if (/各/.test(c)) {
        // 「A和B各吃」：份量是每隻的份量，拆成每隻一筆
        mm.scope = 'each'; mm.pet = names[0]
        for (const n of names.slice(1)) mentions.push({ ...mm, pet: n, evidence: [...mm.evidence] })
      } else if (names.length > 1) {
        // 多隻一起吃、分配不明：不歸給任何一隻，交給對帳層追問
        mm.pet = null; mm.sharedPets = names; mm.scope = 'shared'
      }
    }
    mentions.push(mm)
    if (mm.pet) lastPet = mm.pet
    if (mm.item) lastItem = mm.item
    if (feeder) lastFeeder = feeder
  }
  // 同一則訊息內的熱量標示：補到同類品項（或未指明品項時補到全部）尚無標示的提及
  for (const lm of mentions.filter(x => x.label)) {
    for (const x of mentions) {
      if (x === lm || x.label || x.kind === 'negated_pet') continue
      if (!lm.item || !x.item || (lm.item.key === x.item.key && (!lm.item.brand || !x.item.brand || lm.item.brand === x.item.brand))) x.label = { ...lm.label, propagated: true }
    }
  }
  const remaining = mentions.filter(x => !(x.kind === 'supplement' && !x.qty && !x.item && !x.ratio && !x.leftover && x.label && x.label.propagated === undefined && mentions.some(y => y !== x && y.label && y.label.propagated && y.label.evidence === x.label.evidence)))
  mentions.length = 0; mentions.push(...remaining)
  // 照片辨識結果（使用者已核對）：結構化標示，視為補充資訊
  if (msg.label && typeof msg.label === 'object') {
    const L = msg.label
    const key = ITEM_NOUNS.find(([n]) => (L.product || '').includes(n))
    const itm = findItem(L.product || '', pets) || (key ? { noun: key[0], key: key[1], brand: null } : null)
    mentions.push({
      kind: 'supplement', msgId: msg.id, sender: msg.sender, pet: null, item: itm ? { noun: itm.noun, key: itm.key, brand: itm.brand || null } : null,
      qty: null, role: null, label: { kcal: +L.kcal, per: L.per, unit: L.unit || null, source: 'photo', userChecked: !!L.userChecked, evidence: { quote: '[包裝照片辨識] ' + (L.product || ''), start: 0, end: 0 } },
      ratio: null, leftover: null, planned: false, evidence: [{ quote: '[包裝照片辨識] ' + (L.product || ''), start: 0, end: 0 }]
    })
  }
  return { msgId: msg.id, sender: msg.sender, ts: msg.ts, text: msg.text || '', normText: t, mentions, cues, residual }
}

function mkLabel (label, cl, norm) {
  return { kcal: label.kcal, per: label.per, unit: label.unit || null, source: 'text', evidence: quoteOf(norm, cl.start + label.index, cl.start + label.index + label.length) }
}
function blank ({ kind, pet = null, clause, norm, msg }) {
  return { kind, msgId: msg.id, sender: msg.sender, pet, item: null, qty: null, role: null, feeder: null, label: null, ratio: null, leftover: null, planned: false, evidence: [quoteOf(norm, clause.start, clause.start + clause.text.length)] }
}

module.exports = { RE, extractMessage, normalize, cnToNumber, findItem, guessUnknownFood, parseLabel, parseQty, ITEM_NOUNS, PERSONS, unitNorm }
