/*
 * feeding_parser.js — 《牠吃對了嗎？》本地餵食事件解析演算法
 *
 * 目的：以可解釋、可測試的本地規則管線，接近正式版「LLM 結構化抽取 +
 * 程式換算加總」的行為介面；不呼叫外部 API、不查表補未知值。
 *
 * 管線：
 *   原文正規化 → 子句切分（保留 evidence span）→ 數字/單位正規化
 *   → 品項與標示提及偵測 → 就近綁定欄位 → 歧義/未知狀態化
 *   → 重複偵測（硬約束否決）→ 程式區間加總 → 追問產生
 *
 * 重要原則：
 *   1. 解析器只抽取，不自行補杯重、片重、頻率或食物熱量。
 *   2. 總量永遠由程式加總；未知、偶爾、待確認分開呈現。
 *   3. 每個事件保留 rawText/evidence，方便稽核與改口重算。
 *   4. 這不是 LLM：詞彙表外、省略主詞、跨句指代與口語變體仍會漏抽。
 */
(function (root, factory) {
  "use strict";
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  if (root) root.FeedingParser = api;
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  "use strict";

  const VERSION = "1.4.2"; // core_patch v3：逐子句實吃/打算/取消/更正、剩下沒吃追問、分食分數、同款繼承
  const DEFAULT_MEMBERS = ["阿嬤", "阿公", "爸爸", "媽媽", "弟弟", "妹妹", "哥哥", "姊姊", "姐姐", "我"];
  const DEFAULT_PETS = ["小寶", "花花", "咪咪"];
  const TIME_WORDS = ["清晨", "早上", "上午", "中午", "下午", "傍晚", "晚上", "晚間", "睡前", "夜裡", "昨天", "前天", "今天", "明天", "後天", "晚點"];
  const UNITS = ["公斤", "公克", "克", "g", "kg", "杯", "罐", "條", "根", "片", "塊", "包", "顆", "粒", "匙", "湯匙", "茶匙", "份", "碗", "碟", "盒", "毫升", "ml"];
  const TREAT_WORDS = [
    "雞肉乾", "牛肉乾", "豬肉乾", "魚肉乾", "羊肉乾", "雞肉條", "牛肉條", "豬肉條",
    "潔牙骨", "潔牙棒", "肉乾", "肉條", "肉泥", "餅乾", "凍乾", "起司", "優格",
    "地瓜", "南瓜", "蘋果", "香蕉", "雞肉", "牛肉", "羊肉", "豬肉", "魚肉", "鮭魚", "羊奶", "牛奶",
    "雞蛋", "蛋黃", "零食", "點心"
  ];
  const MAIN_WORDS = ["濕糧", "乾糧", "主食", "飼料", "鮮食", "罐頭"];
  const CN_DIGITS = { 零: 0, 一: 1, 二: 2, 兩: 2, 三: 3, 四: 4, 五: 5, 六: 6, 七: 7, 八: 8, 九: 9 };
  let eventSeq = 0;

  function clone(x) { return JSON.parse(JSON.stringify(x)); }
  function cleanText(text) {
    return String(text == null ? "" : text)
      .replace(/，/g, "，").replace(/。/g, "。")
      .replace(/\s+/g, " ").trim();
  }
  function escapeRegExp(s) { return String(s).replace(/[.*+?^${}()|[\]\\]/g, "\\$&"); }

  /* ---------- 數字正規化：阿拉伯、中文、半、幾分之幾、區間 ---------- */
  function parseChineseNumber(s) {
    s = String(s || "").trim();
    if (!s) return null;
    if (s === "半") return 0.5;
    const frac = s.match(/^([一二兩三四五六七八九十百千萬\d.]+)分之([一二兩三四五六七八九十百千萬\d.]+)$/);
    if (frac) {
      const den = parseChineseNumber(frac[1]), num = parseChineseNumber(frac[2]);
      return den && num != null ? num / den : null;
    }
    if (/^-?[\d,]+(?:\.\d+)?$/.test(s)) return Number(s.replace(/,/g, ""));
    // 阿拉伯數字混中文單位（3千6百）先轉成中文數字再走同一套算法。
    s = s.replace(/\d/g, d => "零一二三四五六七八九"[Number(d)]);
    if (!/^[零一二兩三四五六七八九十百千萬點]+$/.test(s)) return null;
    // 小數點：三點五 = 3.5
    if (s.includes("點")) {
      const [intPart, decPart] = s.split("點");
      const iv = intPart ? parseChineseNumber(intPart) : 0;
      if (iv == null || !/^[零一二兩三四五六七八九]+$/.test(decPart || "")) return null;
      const dec = [...decPart].map(ch => CN_DIGITS[ch]).join("");
      return Number(iv + "." + dec);
    }
    // 通用中文整數：萬/千/百/十/個位，含「三千六百」「一百二十」「二十五」「十」。
    const UNITS_CN = { 十: 10, 百: 100, 千: 1000, 萬: 10000 };
    let total = 0, section = 0, pending = null, seen = false;
    for (const ch of s) {
      if (CN_DIGITS[ch] != null) { pending = CN_DIGITS[ch]; seen = true; continue; }
      const u = UNITS_CN[ch];
      if (u == null) return null;
      seen = true;
      if (u === 10000) {
        section = (section + (pending || 0)) * u;
        total += section; section = 0;
      } else {
        section += (pending == null ? 1 : pending) * u;
      }
      pending = null;
    }
    if (!seen) return null;
    return total + section + (pending || 0);
  }
  const NUM = "-?(?:\\d[\\d,]*(?:\\.\\d+)?|[一二兩三四五六七八九十百千萬]+分之[一二兩三四五六七八九十百千萬]+|半|[零一二兩三四五六七八九十百千萬]+(?:點[零一二兩三四五六七八九]+)?)";
  function num(s) { return parseChineseNumber(s); }

  /* ---------- 子句切分：保留原文 offset 作為 evidence ---------- */
  const TIME_STARTERS = ["清晨", "早上", "上午", "中午", "下午", "傍晚", "晚上", "晚間", "睡前", "夜裡", "早餐", "午餐", "晚餐"];
  function splitClauses(text) {
    const clauses = [];
    const re = /[^，。；！？!?]+[，。；！？!?]?/g;
    let m;
    while ((m = re.exec(text)) !== null) {
      const raw = m[0];
      const trimmed = raw.trim();
      if (!trimmed) continue;
      const lead = raw.indexOf(trimmed);
      clauses.push({ text: trimmed, start: m.index + lead, end: m.index + lead + trimmed.length });
    }
    const base = clauses.length ? clauses : [{ text, start: 0, end: text.length }];
    // 無標點的分餐子句：「乾糧三十克晚上也三十克」在時段詞前切開，
    // 讓每餐份量各自綁定，不把第二餐吞掉。只在前段已以份量/單位結尾、
    // 且後段含份量或餵食動詞時切，避免切碎「今天早上」這類一般敘述。
    const out = [];
    for (const c of base) {
      let rest = c;
      for (;;) {
        let cut = -1;
        for (const tw of TIME_STARTERS) {
          let idx = rest.text.indexOf(tw, 1);
          while (idx > 0) {
            const before = rest.text.slice(0, idx);
            const after = rest.text.slice(idx);
            if (/(克|公克|g|杯|罐|條|根|片|塊|包|顆|份|碗|kcal|大卡)\s*$/i.test(before) &&
                /(克|公克|g|杯|罐|條|根|片|塊|包|顆|份|碗|餵|給|吃|也|又)/.test(after)) {
              if (cut < 0 || idx < cut) cut = idx;
              break;
            }
            idx = rest.text.indexOf(tw, idx + 1);
          }
        }
        if (cut < 0) { out.push(rest); break; }
        out.push({ text: rest.text.slice(0, cut), start: rest.start, end: rest.start + cut });
        rest = { text: rest.text.slice(cut), start: rest.start + cut, end: rest.end };
      }
    }
    return out;
  }
  function clauseAt(clauses, index) {
    return clauses.find(c => index >= c.start && index < c.end) || clauses[clauses.length - 1];
  }

  /* ---------- 時態：已吃 / 預計 / 否定 / 更正（core v4，通用機制） ----------
   * 預計（準備餵、晚點還要再給、明天要餵…）不計入已吃合計，另列 planned；
   * 否定（沒給/不吃）列 confirmed_none；更正子句可把先前事件改為預計/否定/已吃。
   * 只認明示未來標記，不把「晚上給了」「先給了一條」這類過去式誤判預計。 */
  function plannedClause(s) {
    s = String(s || "");
    // v3：打算/準備與動詞之間可隔時間詞（打算晚上餵、剩下半罐打算明天餵）；
    // 可能/或許＋再給餵吃是未確定打算，同樣不計入實吃（晚點可能再給一塊）。
    return /(準備|打算|預計|計畫|計劃)(要|再)?[^，。；]{0,12}?(餵|給|吃|加|開|拿|倒|裝)/.test(s) ||
      /(可能|或許|也許)[^，。；]{0,10}?(再)?(給|餵|吃)/.test(s) ||
      /(晚點|待會兒|待會|等一下|等會|稍後|之後|明天|後天|今晚|晚上|下午|傍晚|睡前)[^，。；]{0,12}?(可能|打算|準備|預計|才要|才會|要再|再給|再餵|要給|要餵|會給|會餵|會再)/.test(s) ||
      /(還要|還會|還想)(再)?(給|餵|吃)/.test(s) ||
      /(晚點|待會兒|待會|等一下|等會|稍後|之後|明天|後天|明早|今晚|睡前|晚上|下午|傍晚)[^，。；]{0,10}?(才要|才會|要再|再給|再餵|要給|要餵|會給|會餵|準備|打算)/.test(s) ||
      /(明天|後天|明早)[^，。；]{0,12}?(餵|給|吃)/.test(s) ||
      /(才要|才會)(給|餵)/.test(s) ||
      /(^|[^不需])要(再)?(給|餵)/.test(s) ||
      /會(再)(給|餵)/.test(s);
  }
  /* 最終否定覆蓋先前計畫（core v5）：「本來要餵但後來沒餵」最終狀態是沒餵，
   * 不得建立正向攝食、也不得列預計。只認明示轉折＋否定，避免誤殺一般否定。 */
  function finalNegationClause(s) {
    s = String(s || "");
    return /(本來|原本|原先|打算|準備|預計|計畫|計劃|要餵|要給)[^，。；]{0,16}?(但|可是|後來|最後|結果|還是)[^，。；]{0,10}?(沒餵|沒給|沒吃|沒有餵|沒有給|不餵了|不給了|決定不|取消|作罷|算了)/.test(s) ||
      /(後來|最後|結果)[^，。；]{0,8}?(沒餵|沒給|根本沒吃|沒有餵|沒有給|不餵了|不給了|取消了?|作罷|決定不)/.test(s) ||
      /(取消|作罷)(了)?(沒餵|沒給|沒吃)?/.test(s) && /(後來|最後|結果|決定|本來|原本|打算|準備)/.test(s);
  }
  function classifyTense(text, clauses, mention) {
    const clause = mention && clauses ? clauseAt(clauses, mention.start) : null;
    const s = clause ? clause.text : String(text || "");
    const idx = clause && clauses ? clauses.indexOf(clause) : -1;
    const next = idx >= 0 && clauses[idx + 1] ? clauses[idx + 1].text : "";
    if (finalNegationClause(s)) return "negated";
    if (clauses && idx >= 0) {
      const ahead = clauses.slice(idx + 1, idx + 4).map(c => c.text).join("，");
      // 後續明示吃完覆蓋先前計畫；後續還沒吃/還沒餵覆蓋為未吃（計畫），不抹掉其他已吃事件
      if (plannedClause(s) && /(吃完了|吃完|吃掉了|已經吃|餵完了|給完了)/.test(ahead) &&
          !/(還沒|尚未)(吃|餵|給)/.test(ahead)) return "eaten";
      if ((plannedClause(s) || /(準備|打算|預計)/.test(s)) && /(還沒|尚未)(吃|餵|給)/.test(ahead)) return "planned";
      if (/(後來|最後|結果)[^，。；]{0,8}?(沒餵|沒給|沒吃|不餵了|不給了|取消)/.test(ahead) && plannedClause(s)) return "negated";
    }
    if (plannedClause(s)) return "planned";
    // 「肉乾還沒給，晚點才要給」：本子句否定、下一子句明示未來 → 預計而非確認沒有
    if (/(還沒|尚未)(給|餵|吃)/.test(s) && plannedClause(next)) return "planned";
    if (mention && mention.negated) return "negated";
    if (/(還沒|尚未)(給|餵|吃)/.test(s)) return "negated";
    return "eaten";
  }

  /* ---------- 餐數：一天3餐/每天餵4次/分三餐/早晚（core v4） ----------
   * 「一餐30克」是每餐份量標記，不是餐數 1；餐數只認一天/每日/分/共 + 數字 + 餐頓次。 */
  function parseMeals(text) {
    const t = String(text || "");
    const pats = [
      new RegExp("(?:一天|每日|每天|一日)(?:分|餵|吃|共)?\\s*(" + NUM + ")\\s*(?:餐|頓|次)", "i"),
      new RegExp("(?:分|共)\\s*(" + NUM + ")\\s*(?:餐|頓)", "i"),
      /(早中晚|早午晚)/,
      /(早晚|兩餐|二餐)/,
      new RegExp("(" + NUM + ")\\s*(?:餐|頓)(?:都|每餐|每頓)", "i")
    ];
    for (let i = 0; i < pats.length; i++) {
      const m = t.match(pats[i]);
      if (!m) continue;
      if (i === 2) return 3;
      if (i === 3) return 2;
      const n = num(m[1]);
      if (n != null && Number.isInteger(n) && n >= 1 && n <= 6) return n;
    }
    return null;
  }
  function findMeals(text, clauses, clause) {
    if (clause) {
      const local = parseMeals(clause.text);
      if (local != null) return local;
      const idx = clauses ? clauses.indexOf(clause) : -1;
      if (idx >= 0 && clauses[idx + 1]) {
        const nxt = parseMeals(clauses[idx + 1].text);
        if (nxt != null) return nxt;
      }
    }
    return parseMeals(text);
  }

  /* ---------- 熱量標示抽取 ---------- */
  function extractLabels(text) {
    const labels = [];
    let m;
    const servingRe = new RegExp("每份\\s*(" + NUM + ")\\s*(?:克|公克|g)[^，。；]{0,16}?每份\\s*(" + NUM + ")\\s*(?:kcal|大卡)", "gi");
    while ((m = servingRe.exec(text))) {
      const grams = num(m[1]), kcal = num(m[2]);
      if (grams > 0 && kcal != null) labels.push({
        kind: "density", kcalPerGram: kcal / grams, desc: `每份 ${grams} 克、每份 ${kcal} kcal`,
        start: m.index, end: m.index + m[0].length, raw: m[0]
      });
    }
    // 密度單位正規化：3750 kcal/kg、三千六百大卡每公斤、3600大卡/公斤 皆同一標示。
    const densityRe = new RegExp("(" + NUM + ")\\s*(?:kcal|大卡)\\s*(?:\\/|每)\\s*(kg|公斤|100\\s*(?:g|克|公克)|百克)", "gi");
    while ((m = densityRe.exec(text))) {
      const v = num(m[1]);
      if (v == null) continue;
      const per100 = /100|百克/.test(m[2]);
      labels.push({
        kind: "density", kcalPerGram: per100 ? v / 100 : v / 1000,
        desc: `${v} kcal/${per100 ? "100g" : "kg"}`,
        start: m.index, end: m.index + m[0].length, raw: m[0]
      });
    }
    // 每公斤三千四百大卡 / 每100克350大卡 / 每公斤熱量3600大卡
    const densityRe2 = new RegExp("(?:每|一)\\s*(kg|公斤|100\\s*(?:克|公克|g)|百克)(?:熱量|含|有|是|為)?\\s*(" + NUM + ")\\s*(?:kcal|大卡)", "gi");
    while ((m = densityRe2.exec(text))) {
      const v = num(m[2]);
      if (v == null) continue;
      if (labels.some(l => m.index >= l.start && m.index < l.end)) continue;
      const per100 = /100|百克/.test(m[1]);
      labels.push({
        kind: "density", kcalPerGram: per100 ? v / 100 : v / 1000,
        desc: `${v} kcal/${per100 ? "100g" : "kg"}`,
        start: m.index, end: m.index + m[0].length, raw: m[0]
      });
    }
    // 無單位密度：「包裝寫3750」「包裝3750」「熱量是 3,750」。
    // 口語常省略 kcal/kg；只在包裝/標示/熱量語境、數值落在乾糧密度合理範圍時推定，
    // 並標記 inferred/needsConfirmation，由上層追問確認，不假裝是明示標示。
    const inferredDensityRe = new RegExp("(?:包裝|標示|熱量)(?:上)?(?:寫|是|為|:|：)?\\s*(" + NUM + ")(?!\\s*(?:kcal|大卡|克|公克|g|kg|公斤|\\/)|[零一二兩三四五六七八九十百千萬點])", "gi");
    while ((m = inferredDensityRe.exec(text))) {
      const v = num(m[1]);
      if (v == null || v < 1000 || v > 6000) continue;
      // 與明示標示重疊時不另建推定標示（避免回溯截斷中文數字誤抓）
      if (labels.some(l => m.index < l.end && (m.index + m[0].length) > l.start)) continue;
      labels.push({
        kind: "density", kcalPerGram: v / 1000, inferred: true, needsConfirmation: true,
        inferredValue: v, desc: `${v} kcal/kg（無單位，推定）`,
        start: m.index, end: m.index + m[0].length, raw: m[0]
      });
    }
    const unitRangeRe = new RegExp("(" + NUM + ")\\s*(?:到|-|~|–|—)\\s*(" + NUM + ")\\s*(?:kcal|大卡)(?:\\s*\\/\\s*(條|根|片|塊|包|顆|粒|份|罐|碟|盒))?", "gi");
    while ((m = unitRangeRe.exec(text))) {
      labels.push({
        kind: "unit_range", kcalMin: num(m[1]), kcalMax: num(m[2]), unit: m[3] || null,
        desc: `約 ${m[1]}–${m[2]} kcal`, start: m.index, end: m.index + m[0].length, raw: m[0]
      });
    }
    const unitRe = new RegExp("(?:每|一|整)?\\s*(條|根|片|塊|包|顆|粒|份|罐|碟|盒)\\s*(" + NUM + ")\\s*(?:kcal|大卡)|(" + NUM + ")\\s*(?:kcal|大卡)\\s*\\/\\s*(條|根|片|塊|包|顆|粒|份|罐|碟|盒)", "gi");
    while ((m = unitRe.exec(text))) {
      const unit = m[1] || m[4], value = num(m[2] || m[3]);
      if (value == null) continue;
      if (labels.some(l => m.index >= l.start && m.index < l.end)) continue;
      labels.push({
        kind: "unit", kcalPerUnit: value, unit, desc: `${value} kcal/${unit}`,
        start: m.index, end: m.index + m[0].length, raw: m[0]
      });
    }
    // 「肉乾 25 kcal」「零食大概 20 大卡」：無單位的單點標示，綁定靠距離，信心較低。
    const bareRe = new RegExp("(?<![\\d,])(" + NUM + ")\\s*(?:kcal|大卡)(?!\\s*\\/)", "gi");
    while ((m = bareRe.exec(text))) {
      if (labels.some(l => m.index >= l.start && m.index < l.end)) continue;
      const v = num(m[1]);
      if (v == null || v >= 1000) continue; // 大數字多半是密度的一部分，不當單份熱量
      labels.push({
        kind: "bare", kcalPerUnit: v, unit: null, desc: `${v} kcal`,
        start: m.index, end: m.index + m[0].length, raw: m[0]
      });
    }
    return labels.sort((a, b) => a.start - b.start);
  }

  function nearestLabel(labels, mention, clauses, predicate) {
    const clause = clauseAt(clauses, mention.start);
    const candidates = labels.filter(l => !predicate || predicate(l));
    if (!candidates.length) return null;
    const scored = candidates.map(l => {
      const sameClause = l.start >= clause.start && l.start < clause.end;
      const after = l.start >= mention.start;
      const dist = Math.abs(l.start - mention.end);
      // 同子句優先；品項之後的標示優先；距離越近越好。
      return { label: l, score: (sameClause ? 0 : 10000) + (after ? 0 : 500) + dist };
    }).sort((a, b) => a.score - b.score);
    // 跨兩個以上子句的標示不硬綁，避免換糧密度誤配零食。
    if (scored[0].score >= 10000 && Math.abs(scored[0].label.start - mention.start) > 80) return null;
    return scored[0].label;
  }

  /* ---------- 品項提及 ---------- */
  function extractMentions(text, options) {
    const mentions = [];
    const mainRe = /(測試主食\s*[A-Z]?|主食\s*[A-Z]?|乾糧\s*[A-Z]?|濕糧|飼料|鮮食|罐頭)/g;
    let m;
    while ((m = mainRe.exec(text))) {
      mentions.push({ item: m[1].replace(/\s+/g, " "), category: "main", start: m.index, end: m.index + m[0].length });
    }
    const treatWords = (options.treatWords || TREAT_WORDS).slice().sort((a, b) => b.length - a.length);
    for (const word of treatWords) {
      const re = new RegExp("(測試)?" + escapeRegExp(word), "g");
      while ((m = re.exec(text))) {
        const start = m.index, end = m.index + m[0].length;
        if (mentions.some(x => start >= x.start && start < x.end)) continue;
        mentions.push({ item: m[0], baseItem: word, category: "treat", start, end });
      }
    }
    // 容器複合品名：半罐<品牌>罐、一包<品牌>包等，數量+量詞後的名詞以同量詞/糧結尾時建提及，
    // 不把寵物名或標示數字當食物（每罐九十大卡的「九十大卡」不符結尾規則）。
    const containerRe = new RegExp("(?:半|" + NUM + ")\\s*(罐|包|盒)\\s*([一-鿿]{1,5}?(?:罐|包|盒|糧))", "g");
    while ((m = containerRe.exec(text))) {
      const noun = m[2];
      const start = m.index + m[0].length - noun.length, end = start + noun.length;
      if (/^(大卡|熱量|包裝)/.test(noun)) continue;
      if (mentions.some(x => start < x.end && end > x.start)) continue;
      mentions.push({ item: noun, category: "main", start, end, containerCompound: true });
    }
    mentions.sort((a, b) => a.start - b.start || (b.end - b.start) - (a.end - a.start));
    // 相鄰複合品名合併：兩個品項提及零間隔相鄰（鮭魚+起司、優格+凍乾）視為單一複合品項，
    // 後接餅/糕等食物後綴一併納入；有數量/動詞/標點間隔者不合併（分開品項保留）。
    for (let i = 0; i < mentions.length - 1; i++) {
      const a = mentions[i], b = mentions[i + 1];
      if (b.start === a.end && a.category === b.category) {
        let end = b.end;
        const suffix = text.slice(end, end + 1);
        if (/[餅糕乾條棒骨泥粉]/.test(suffix) && !mentions.some((y, j) => j !== i && j !== i + 1 && y.start === end)) end += 1;
        mentions.splice(i, 2, { item: text.slice(a.start, end), baseItem: b.baseItem || b.item,
          category: a.category, start: a.start, end, compound: true });
        i--;
      }
    }
    // 原文位置防重（core v5）：重疊提及只保留最長 span。複合品項「雞肉乾」
    // 同時含「雞肉」「肉乾」子字串，若各建事件會把同一份量重算兩次；
    // 真正分開吃（雞肉及肉乾，span 不重疊）則保留兩筆，不合併。
    for (let i = mentions.length - 1; i >= 0; i--) {
      const x = mentions[i];
      const covered = mentions.some((y, j) => j !== i &&
        y.start <= x.start && y.end >= x.end && (y.end - y.start) > (x.end - x.start));
      const overlappedByLonger = mentions.some((y, j) => j !== i &&
        x.start < y.end && x.end > y.start && (y.end - y.start) > (x.end - x.start));
      if (covered || overlappedByLonger) mentions.splice(i, 1);
    }
    // 否定作用範圍：只作用於同一子句內被否定的品項（不吃零食／零食沒給／
    // 沒有零食），標記 negated 供上層建 confirmed_none；不跨子句否定其他品項，
    // 也不把「沒有包裝／沒寫」這類標示缺失誤判成品項不存在。
    const clauses = splitClauses(text);
    for (const x of mentions) {
      const clause = clauseAt(clauses, x.start);
      const beforeInClause = text.slice(clause.start, x.start);
      const afterInClause = text.slice(x.end, clause.end);
      const negBefore = /(不吃|沒吃|沒有吃|未吃|拒吃|不肯吃|不要吃|不給|沒給|沒有給|未給|不餵|沒餵|沒有餵|未餵|沒有|沒|未)\s*(其他|任何|別的)?\s*$/.test(beforeInClause) &&
        !/沒有(包裝|標示)/.test(beforeInClause);
      const negAfter = /^\s*(今天|昨天|這次)?\s*(沒有|沒給|沒餵|沒吃|不吃|不給|未給|沒了|無)(?![包裝標示寫秤看])/.test(afterInClause) &&
        !/^\s*(沒有|無)(包裝|標示)/.test(afterInClause);
      x.negated = !!(negBefore || negAfter);
      if (x.negated) x.negationEvidence = clause.text;
    }
    // 比較提及（跟肉乾不一樣）與標示說明（餅乾一塊 10 kcal）不是新事件。
    return mentions.filter((x, i) => {
      if (x.negated) return true; // 保留給 confirmed_none，不建一般事件
      // 泛稱「零食/點心」後接具體品項或「沒有」時只是類別詞，不建事件。
      if ((x.baseItem === "零食" || x.baseItem === "點心")) {
        const afterText = text.slice(x.end, x.end + 10);
        if (/^\s*(沒有|無|未給|不給|但忘記|但忘了)/.test(afterText)) return false;
        if (mentions.some(y => y !== x && y.category === "treat" && y.start >= x.end && y.start - x.end <= 6)) return false;
      }
      const before = text.slice(Math.max(0, x.start - 8), x.start);
      const after = text.slice(x.end, x.end + 24);
      if (/(跟|和|與)\s*$/.test(before) && /不一樣|不同/.test(after)) return false;
      const prev = mentions[i - 1];
      if (prev && normalizeName(prev.item) === normalizeName(x.item) &&
          /^\s*(?:每|一|整)(?:條|根|片|塊|包|顆|粒)/.test(after)) {
        x.isLabelMention = true;
      }
      return true;
    });
  }

  function normalizeName(t) {
    return String(t || "").replace(/[\s　的了給餵吃測試]/g, "").toLowerCase();
  }
  function findWho(text, mention, clauses, options) {
    const clause = clauseAt(clauses, mention.start);
    const local = text.slice(clause.start, mention.end + 8);
    const members = options.members || DEFAULT_MEMBERS;
    let best = null;
    for (const who of members) {
      const idx = local.lastIndexOf(who);
      if (idx >= 0 && (!best || idx > best.idx)) best = { who, idx };
    }
    if (best) {
      // 寵物名黑名單：who 永遠不接受寵物名（members 本來就不含寵物名，此為雙保險）。
      if ((options.pets || DEFAULT_PETS).includes(best.who)) return options.speaker || "我";
      return best.who;
    }
    return options.speaker || "我";
  }
  /* 寵物歸屬：明示名單優先；否則子句主詞「X吃/X也吃」或接收者「給/餵X」通用偵測。
   * 人名（家人）、時間、食物、代詞不當寵物；缺證據不補造，pet=null。 */
  function detectPet(text, mention, clauses, options) {
    const clause = clauseAt(clauses, mention.start);
    const local = text.slice(clause.start, clause.end);
    const members = options.members || DEFAULT_MEMBERS;
    for (const name of (options.pets || [])) {
      const i = local.indexOf(name);
      if (i >= 0) return { pet: name, evidence: { quote: name, start: clause.start + i, end: clause.start + i + name.length } };
    }
    const bad = x => !x || members.includes(x) || TIME_WORDS.includes(x) ||
      /^(牠|它|他|她|我|兩隻|三隻|四隻|多隻|今天|昨天|明天|早上|晚上|下午|中午|另外|又|再|也|包裝|標示|熱量|主食|乾糧|濕糧|飼料|零食)$/.test(x) ||
      /(吃|餵|給|說|的|了|和|與|跟)$/.test(x);
    // v3：主詞與吃之間可隔時間/順序/打算詞（X今天先吃、X先吃、X打算晚上吃）
    let m = local.match(/^([一-鿿]{2,3}?)(?:今天|昨天|明天|早上|上午|中午|下午|傍晚|晚上|晚點|剛剛|剛才|已經|打算|準備|預計|先|也|就|又|再)*?(?:吃掉|吃完|吃了|吃)/);
    if (!m || bad(m[1])) {
      const bowl = local.match(/^([一-鿿]{2,3}?)(?:的)?(?:碗裡|碗中|盤裡|食盆裡)/);
      if (bowl && !bad(bowl[1]))
        return { pet: bowl[1], evidence: { quote: bowl[1], start: clause.start, end: clause.start + bowl[1].length } };
    }
    if (m && !bad(m[1])) {
      // 主詞後接合吃/一起吃是多寵，不指派單隻
      if (!/(合吃|一起吃|共食)/.test(local.slice(m[1].length, m[1].length + 8)))
        return { pet: m[1], evidence: { quote: m[1], start: clause.start, end: clause.start + m[1].length } };
    }
    m = local.match(/(?:給|餵)([一-鿿]{2,3}?)(?=[一-鿿]{0,6}?(?:半|[一二兩三四五六七八九十\d])|，|。|；|$)/);
    if (m && !bad(m[1]) && !/(肉乾|肉條|餅乾|飼料|乾糧|濕糧|零食|罐|包|塊|條|根|片|杯|碗|碟)/.test(m[1]) &&
        !/^[一二兩三四五六七八九十半\d]/.test(m[1])) {
      const i = local.indexOf(m[1], m.index);
      const absStart = clause.start + i, absEnd = absStart + m[1].length;
      // 接收者候選與食物提及重疊時是食物本身，不是寵物
      if (!(mention && absStart < mention.end && absEnd > mention.start))
        return { pet: m[1], evidence: { quote: m[1], start: absStart, end: absEnd } };
    }
    return { pet: null, evidence: null };
  }

  /* 連接詞主詞範圍（core_patch v2）：以結構判定，不用姓名白名單。
   * 「A和B各吃」主詞是進食者，份量是每隻份量；「A和B合吃」是全體份量、
   * 分配未知；「A和B各餵」主詞是餵食者，份量是每位餵食者給的份量，
   * 寵物只收到合計，不把寵物乘二。時間詞（早上和晚上）、家人稱謂混入
   * 進食者主詞、數量片語（兩隻狗）不當具名主詞。 */
  function conjunctionScope(local, options) {
    const text = String(local || "");
    const m = text.match(/^(.+?)(各吃了|各吃|每隻吃|合吃|一起吃|一起餵|共食|分著吃|分吃|各餵了|各給了|各餵|各給)/);
    if (!m) return null;
    let subj = m[1];
    const verb = m[2];
    // 轉述前綴：阿嬤說A和B合吃 → 主詞在「說」之後
    const sayIdx = Math.max(subj.lastIndexOf("說"), subj.lastIndexOf("講"));
    if (sayIdx >= 0) subj = subj.slice(sayIdx + 1);
    subj = subj.replace(/^(今天|昨天|前天|早上|上午|中午|下午|傍晚|晚上|剛剛|剛才|已經)+/, "")
               .replace(/(剛剛|剛才|已經|也|都)$/, "");
    if (/^[一二兩三四五六七八九十\d]+隻/.test(subj)) return null; // 數量片語走 petCountIn
    const names = subj.split(/和|與|跟|及|、/).map(x => x.trim()).filter(Boolean);
    if (names.length < 2) return null;
    const members = (options && options.members) || DEFAULT_MEMBERS;
    const feeder = /餵|給/.test(verb);
    const badName = x => !/^[一-鿿]{2,4}$/.test(x) || TIME_WORDS.includes(x) ||
      /^(牠|它|他|她|我|我們|你們|他們|早上|晚上|早晚|今天|昨天|明天|主食|乾糧|濕糧|飼料|零食|包裝|標示)$/.test(x) ||
      /(吃|餵|給|說|的|了)$/.test(x);
    if (names.some(badName)) return null;
    // 進食者主詞混入家人稱謂（如小黃和哥哥各吃）範圍不明，不硬判
    if (!feeder && names.some(x => members.includes(x))) return null;
    // 合吃後明示各吃份量（一起吃飯，各吃30克）以各吃為準
    const eachAfter = /合吃|一起|共食|分著|分吃/.test(verb) &&
      /(各吃|每隻吃)/.test(text.slice(m[1].length + verb.length));
    return { verb, names, feeder,
      each: !feeder && (/各吃|每隻吃/.test(verb) || eachAfter),
      shared: !feeder && /合吃|一起|共食|分著|分吃/.test(verb) && !eachAfter };
  }
  /* 明示未吃的具名寵物（A吃了，B沒吃）：B 不計入、不列分寵列。 */
  function negatedPetNames(text, clauses, options) {
    const members = (options && options.members) || DEFAULT_MEMBERS;
    const out = [];
    for (const c of clauses || []) {
      const m = String(c.text).match(/^([一-鿿]{2,3}?)(?:還)?(沒吃|未吃|沒有吃|不吃)/);
      if (!m) continue;
      const name = m[1];
      if (members.includes(name) || TIME_WORDS.includes(name) ||
          /^(牠|它|他|她|我|今天|昨天|主食|乾糧|濕糧|飼料|零食)$/.test(name)) continue;
      if (!out.includes(name)) out.push(name);
    }
    return out;
  }
  function petCountIn(text) {
    const m = String(text).match(/([二兩三四五六])隻/);
    if (m) return parseChineseNumber(m[1]);
    if (/多隻/.test(text)) return null;
    return null;
  }
  function findWhen(text, mention, clauses) {
    const clause = clauseAt(clauses, mention.start);
    const local = text.slice(clause.start, Math.min(clause.end, mention.end + 12));
    const hits = TIME_WORDS.filter(w => local.includes(w));
    if (hits.includes("昨天") || hits.includes("前天")) return hits.find(w => w === "昨天" || w === "前天");
    return hits[hits.length - 1] || "不確定";
  }
  function timeSlot(w) {
    if (/睡前|晚|夜/.test(w || "")) return "evening";
    if (/早|清晨|上午/.test(w || "")) return "morning";
    if (/中午/.test(w || "")) return "noon";
    if (/下午|傍晚/.test(w || "")) return "afternoon";
    return "unknown";
  }

  /* 完整數量片語值：整數+量詞+半 = 整數+0.5（「一罐半」1.5、「兩罐半」2.5）；
   * 「半罐」0.5、「1.5罐」1.5 維持。半必須緊貼量詞且後面不是量詞/時間詞，
   * 避免把「一罐，半罐沒吃完」的剩餘量或相鄰食物半份硬湊進來。 */
  function qtyPhraseValue(numStr, halfSuffix) {
    const v = num(numStr);
    if (v == null) return null;
    return halfSuffix ? v + 0.5 : v;
  }
  /* ---------- 數量抽取：品項前後就近找，區間優先 ---------- */
  function extractQuantity(text, mention, clauses, mentions, labels) {
    const clause = clauseAt(clauses, mention.start);
    // 份量綁定不跨越下一個品項提及：避免被否定/泛稱品項借走下一品項的份量
    // （「不吃零食，主食一天60克」的 60 克只能屬於主食）。
    const nextMention = (mentions || []).filter(y => y.start >= mention.end)
      .sort((a, b) => a.start - b.start)[0];
    const capEnd = nextMention ? nextMention.start : text.length;
    const prevMention = (mentions || []).filter(y => y.end <= mention.start)
      .sort((a, b) => b.end - a.end)[0];
    const beforeStart = Math.max(clause.start, prevMention ? prevMention.end : clause.start);
    const before = text.slice(beforeStart, mention.start);
    const after = text.slice(mention.end, Math.min(clause.end, capEnd));
    const unitAlt = UNITS.join("|");
    const rangeRe = new RegExp("(" + NUM + ")\\s*(?:到|-|~|–|—)\\s*(" + NUM + ")\\s*(" + unitAlt + ")");
    const wideAfter = mention.category === "treat"
      ? text.slice(mention.end, Math.min(text.length, clause.end + 36, capEnd)) : after;
    // 標示 span 內的數量（如一公斤3600大卡的一公斤）不是餵食份量，跳過。
    const inLabel = (absStart, absEnd) => (labels || []).some(l => absStart < l.end && absEnd > l.start);
    let m = (before + " " + wideAfter).match(rangeRe);
    if (m) return { qtyMin: num(m[1]), qtyMax: num(m[2]), unit: normalizeUnit(m[3]), raw: m[0] };
    // 品項後：早晚各 40 克 / 每天 80 克 / 半條 / 一小塊
    const afterRe = new RegExp("(?:各|共|每天|一天|每餐|餵|給|吃)?\\s*(半|" + NUM + ")\\s*(小)?\\s*(" + unitAlt + ")(半)?(?![罐條根片塊包顆粒杯碗份匙小時])", "gi");
    while ((m = afterRe.exec(after)) !== null) {
      const v = qtyPhraseValue(m[1], m[4]);
      if (v == null) continue;
      if (inLabel(mention.end + m.index, mention.end + m.index + m[0].length)) continue;
      const absStart = mention.end + m.index;
      return { qtyMin: v, qtyMax: v, unit: normalizeUnit(m[3]), raw: m[0],
        evidence: { quote: text.slice(absStart, absStart + m[0].length), start: absStart, end: absStart + m[0].length } };
    }
    m = null;
    // 品項前：一條肉乾 / 三塊餅乾 / 40 克主食
    // 品項前數量可隔品牌/修飾前綴（數量+品牌前綴+品名）：
    // 前綴限 1-4 字且不得含標示/動詞/總量詞，避免借用標示或他項數量。
    const beforeRe = new RegExp("(半|" + NUM + ")\\s*(小)?\\s*(" + unitAlt + ")(半)?\\s*(小|大)?\\s*(?:的)?\\s*([一-鿿]{0,4})\\s*$");
    m = before.match(beforeRe);
    if (m && m[5] && /(大卡|包裝|標示|熱量|每|吃|餵|給|共|總|另外|又|再|也)/.test(m[5])) m = null;
    if (m) { const v = qtyPhraseValue(m[1], m[4]); const absStart = beforeStart + m.index;
      return { qtyMin: v, qtyMax: v, unit: normalizeUnit(m[3]), raw: m[0],
        evidence: { quote: text.slice(absStart, absStart + m[0].length), start: absStart, end: absStart + m[0].length } }; }
    // 數量在下一子句：「主食 A（標示），我餵 40 克，早晚餵」（仍不跨下一個品項）
    const nextClause = text.slice(clause.end, Math.min(text.length, clause.end + 40, capEnd));
    m = nextClause.match(new RegExp("(?:餵|給|吃|共|每天|一天)\\s*(半|" + NUM + ")\\s*(" + unitAlt + ")(半)?(?![罐條根片塊包顆粒杯碗份匙小時])"));
    if (m) { const v = qtyPhraseValue(m[1], m[3]); const absStart = clause.end + m.index;
      return { qtyMin: v, qtyMax: v, unit: normalizeUnit(m[2]), raw: m[0],
        evidence: { quote: text.slice(absStart, absStart + m[0].length), start: absStart, end: absStart + m[0].length } }; }
    return null;
  }
  function normalizeUnit(u) {
    if (u === "克" || u === "公克" || u === "g") return "g";
    if (u === "公斤" || u === "kg") return "kg";
    return u;
  }
  function gramsPerUnit(text, unit) {
    if (!unit || unit === "g") return null;
    const re = new RegExp("(?:一|每)" + escapeRegExp(unit) + "(?:大概|約|是|重)?\\s*(" + NUM + ")\\s*(?:克|公克|g)", "i");
    const m = text.match(re);
    return m ? num(m[1]) : null;
  }

  function makeEvent(fields) {
    return Object.assign({
      id: "ev" + (++eventSeq) + "_" + Math.random().toString(36).slice(2, 7),
      who: "我", when: "不確定", item: "", category: "treat",
      qtyMin: null, qtyMax: null, unit: "條", basis: "daily", meals: 1,
      kcalPerUnit: null, kcalMin: null, kcalMax: null,
      energyPerWeight: false, gramsPerUnit: null, energyDesc: "",
      rawText: "", freq: "daily", eatenRatio: 1, unknownReason: null,
      distinct: false, dupStatus: "none", dupResolvedWith: [],
      tense: "eaten", scope: "individual", allocation: null,
      certainty: "medium", evidence: null, quantityEvidence: null, labelEvidence: null, ambiguities: []
    }, fields || {});
  }

  /* ---------- 合理範圍攔截 ---------- */
  function sanityReason(ev, options) {
    options = options || {};
    if (ev.qtyMin == null) return null;
    const q = Number(ev.qtyMin), q2 = ev.qtyMax == null ? q : Number(ev.qtyMax);
    if (!Number.isNaN(q) && (q <= 0 || q2 <= 0)) return "份量不是正數，請確認是不是打錯了";
    const maxDailyGrams = options.maxDailyGrams || 2000;
    const dailyG = ev.unit === "g" ? Math.max(q, q2) * (ev.basis === "per_meal" ? (Number(ev.meals) || 1) : 1)
      : ev.unit === "kg" ? Math.max(q, q2) * 1000 : null;
    if (dailyG != null && dailyG > maxDailyGrams) {
      return `份量看起來異常大（一天 ${Math.round(dailyG)} 克），請確認是不是多打了 0`;
    }
    if (ev.unit !== "g" && ev.unit !== "kg" && Math.max(q, q2) > (options.maxUnits || 50)) {
      return "數量看起來異常大，請確認是不是打錯了";
    }
    const k = Number(ev.kcalPerUnit);
    if (!Number.isNaN(k) && k > 0 && ((ev.energyPerWeight && k > 10) || (!ev.energyPerWeight && k > 2000))) {
      return "熱量標示看起來異常，請確認包裝數字";
    }
    return null;
  }

  function eventKcal(ev, options) {
    const sanity = sanityReason(ev, options);
    if (sanity) return { known: false, reason: sanity, code: "sanity" };
    if (ev.unknownReason) return { known: false, reason: ev.unknownReason, code: ev.missingCode || "unknown" };
    if (ev.qtyMin == null || Number.isNaN(Number(ev.qtyMin))) {
      return { known: false, reason: "份量不明", code: "qty_unknown" };
    }
    const hasRange = ev.kcalMin != null && ev.kcalMax != null;
    if (!hasRange && (ev.kcalPerUnit == null || Number.isNaN(Number(ev.kcalPerUnit)))) {
      return { known: false, reason: "熱量標示不明", code: "label_unknown" };
    }
    let perMin = hasRange ? Number(ev.kcalMin) : Number(ev.kcalPerUnit);
    let perMax = hasRange ? Number(ev.kcalMax) : Number(ev.kcalPerUnit);
    if (ev.energyPerWeight && ev.unit !== "g" && ev.unit !== "kg") {
      if (!(Number(ev.gramsPerUnit) > 0)) {
        return { known: false, reason: `每${ev.unit}幾克不明，無法換算`, code: "unit_weight_unknown" };
      }
      perMin *= Number(ev.gramsPerUnit);
      perMax *= Number(ev.gramsPerUnit);
    }
    if (ev.energyPerWeight && ev.unit === "kg") { perMin *= 1000; perMax *= 1000; }
    const meals = (ev.basis === "per_meal" ? (Number(ev.meals) || 1) : 1) *
      (ev.scope === "each" && Number(ev.petCount) > 1 ? Number(ev.petCount) : 1);
    const ratio = Number(ev.eatenRatio) > 0 ? Number(ev.eatenRatio) : 1;
    const a = Number(ev.qtyMin) * meals;
    const b = (ev.qtyMax == null ? Number(ev.qtyMin) : Number(ev.qtyMax)) * meals;
    return {
      known: true,
      min: Math.min(a, b) * perMin * ratio,
      max: Math.max(a, b) * perMax * ratio,
      perUnitKcal: perMin, effMin: Math.min(a, b), effMax: Math.max(a, b)
    };
  }

  /* ---------- 重複偵測：硬約束否決優先，只標記不自動合併 ---------- */
  function dupScore(a, b) {
    if ((a.dupResolvedWith || []).includes(b.id) || (b.dupResolvedWith || []).includes(a.id)) return { score: 0, reasons: [] };
    if (a.dupStatus === "confirmed_same" || b.dupStatus === "confirmed_same") return { score: 0, reasons: [] };
    if (a.category !== b.category) return { score: 0, reasons: [] };
    if (a.distinct || b.distinct) return { score: 0, reasons: [] };
    const sa = timeSlot(a.when), sb = timeSlot(b.when);
    if (sa !== "unknown" && sb !== "unknown" && sa !== sb) return { score: 0, reasons: [] };
    const na = normalizeName(a.item), nb = normalizeName(b.item);
    if (!na || na !== nb) return { score: 0, reasons: [] };
    let score = 3;
    const reasons = ["品項名稱相同"];
    if (sa !== "unknown" && sa === sb) { score += 1; reasons.push(`時間相近（${a.when}／${b.when}）`); }
    if (a.qtyMin != null && Number(a.qtyMin) === Number(b.qtyMin) && a.unit === b.unit) {
      score += 1; reasons.push("份量相同");
    }
    if (a.who !== b.who) reasons.push("由不同家人提到，可能是重複回報");
    return { score, reasons };
  }
  function detectDuplicates(events) {
    const pairs = [];
    for (let i = 0; i < events.length; i++) {
      for (let j = i + 1; j < events.length; j++) {
        const r = dupScore(events[i], events[j]);
        if (r.score >= 3) pairs.push({ aId: events[i].id, bId: events[j].id, score: r.score, reasons: r.reasons });
      }
    }
    return pairs;
  }

  /* certainty 分離（core v5）：份量已知 ≠ 熱量可換算。
   * quantityKnown：份量欄位有值；kcalConvertible：份量×標示可換算熱量；
   * missingFields：只列真正缺的欄位（label/unit_weight/quantity/meals/allocation…），
   * 追問只問缺的欄位。completeness=partial 表示份量已知但熱量未計入。 */
  function annotateEvent(ev, options) {
    const k = eventKcal(ev, options);
    const missing = [];
    if (ev.qtyMin == null) missing.push("quantity");
    if (k.code === "label_unknown") missing.push("label");
    if (k.code === "unit_weight_unknown") missing.push("unit_weight");
    if (/一天幾餐不明/.test(ev.unknownReason || "")) missing.push("meals");
    if (/多寵共食|分配不明/.test(ev.unknownReason || "")) missing.push("allocation");
    if (/每餐還是全天/.test(ev.unknownReason || "")) missing.push("basis");
    if (k.code === "sanity") missing.push("sanity");
    if (!k.known && !missing.length && ev.qtyMin != null &&
        ev.kcalPerUnit == null && ev.kcalMin == null) missing.push("label");
    ev.quantityKnown = ev.qtyMin != null;
    ev.kcalConvertible = !!k.known;
    ev.missingFields = missing;
    ev.missingCode = k.known ? null : k.code;
    ev.missingReason = k.known ? null : k.reason;
    ev.completeness = k.known ? "complete" : (ev.quantityKnown ? "partial" : "unknown");
    if (!k.known && ev.tense !== "negated") {
      if (ev.certainty === "known") ev.certainty = "unknown";
      else if (ev.certainty === "planned") ev.certainty = "planned_unknown";
      else if (["high", "medium"].includes(ev.certainty)) ev.certainty = "low";
    }
    return ev;
  }
  function calculateReview(events, options) {
    // 預計/否定/過去事件不參與重複偵測，也不計入已吃合計（core v4）
    const pending = detectDuplicates(events.filter(e => e.tense !== "planned" && e.tense !== "negated"));
    const pendingSecond = new Set(pending.map(p => p.bId));
    let min = 0, max = 0, occMin = 0, occMax = 0, plannedMin = 0, plannedMax = 0;
    let groupMin = 0, groupMax = 0;
    const unknown = [], counted = [], occasional = [], planned = [], plannedUnknown = [], groupCounted = [];
    for (const ev of events) {
      if (ev.dupStatus === "confirmed_same") continue;
      if (ev.freq === "past") continue;
      if (ev.tense === "negated") continue;
      if (pendingSecond.has(ev.id)) continue;
      const k = eventKcal(ev, options);
      if (ev.tense === "planned") {
        if (k.known) { planned.push({ ev, kcal: k }); plannedMin += k.min; plannedMax += k.max; }
        else plannedUnknown.push({ ev, reason: k.reason, code: k.code });
        continue;
      }
      if (!k.known) {
        unknown.push({ ev, reason: k.reason, code: k.code });
        // 共食分配不明：個別未知，但整碗全體合計可算（不平分、不推定單隻）
        if (/多寵共食|分配不明/.test(ev.unknownReason || "")) {
          const gk = eventKcal(Object.assign({}, ev, { unknownReason: null }), options);
          if (gk.known) { groupCounted.push({ ev, kcal: gk }); groupMin += gk.min; groupMax += gk.max; }
        }
        continue;
      }
      if (ev.freq === "occasional") {
        occasional.push({ ev, kcal: k }); occMin += k.min; occMax += k.max; continue;
      }
      counted.push({ ev, kcal: k }); min += k.min; max += k.max;
    }
    const pendingDetail = pending.map(p => {
      const a = events.find(e => e.id === p.aId);
      const b = events.find(e => e.id === p.bId);
      const kb = eventKcal(b, options);
      return {
        aId: p.aId, bId: p.bId, a, b, reasons: p.reasons,
        ifSame: { min, max },
        ifDiff: kb.known ? { min: min + kb.min, max: max + kb.max } : null
      };
    });
    // 多寵各吃/分寵已知：全體合計與每隻分列，不均分未知分配
    const perPetBreakdown = [];
    for (const x of counted) {
      if (x.ev.scope === "each" && Number(x.ev.petCount) > 1) {
        if (Array.isArray(x.ev.pets) && x.ev.pets.length >= 2) {
          for (const pet of x.ev.pets)
            perPetBreakdown.push({ pet, each: true, petCount: Number(x.ev.petCount),
              min: x.kcal.min / Number(x.ev.petCount), max: x.kcal.max / Number(x.ev.petCount), item: x.ev.item });
        } else {
          perPetBreakdown.push({ pet: null, each: true, petCount: Number(x.ev.petCount),
            min: x.kcal.min / Number(x.ev.petCount), max: x.kcal.max / Number(x.ev.petCount), item: x.ev.item });
        }
      } else if (x.ev.pet) {
        const row = perPetBreakdown.find(r => r.pet === x.ev.pet);
        if (row) { row.min += x.kcal.min; row.max += x.kcal.max; }
        else perPetBreakdown.push({ pet: x.ev.pet, min: x.kcal.min, max: x.kcal.max });
      }
    }
    const distinctPets = new Set(perPetBreakdown.filter(r => r.pet).map(r => r.pet));
    const hasEach = perPetBreakdown.some(r => r.each);
    const knownGroupTotal = (distinctPets.size >= 2 || hasEach) && counted.length
      ? { min, max } : null;
    return {
      min, max, occMin, occMax, perPetBreakdown,
      knownGroupTotal,
      hasOccasional: occasional.length > 0, occasional,
      unknown, counted, pending: pendingDetail, hasUnknown: unknown.length > 0,
      unknownItems: unknown.map(u => ({ item: u.ev.item, reason: u.reason, code: u.code,
        missingFields: u.ev.missingFields || [], quantityKnown: u.ev.quantityKnown,
        kcalConvertible: false })),
      planned, plannedMin, plannedMax, plannedUnknown,
      hasPlanned: planned.length > 0 || plannedUnknown.length > 0,
      groupCounted,
      groupTotal: groupCounted.length ? { min: groupMin, max: groupMax } : knownGroupTotal,
      perPet: groupCounted.length ? null : (perPetBreakdown.length ? perPetBreakdown : undefined),
      individualUnknown: groupCounted.length > 0
    };
  }
  function fmtRange(min, max) {
    const r = v => Math.round(v);
    return r(min) === r(max) ? String(r(min)) : `${r(min)}–${r(max)}`;
  }
  function reviewHeadline(c) {
    const plannedSuffix = (c.planned && c.planned.length)
      ? `（另有預計 ${fmtRange(c.plannedMin, c.plannedMax)} kcal，未計入已吃）`
      : (c.plannedUnknown && c.plannedUnknown.length ? `（另有 ${c.plannedUnknown.length} 項預計未計入）` : "");
    const servedAmb = c.unknown.find(u => u.ev.servedOrEaten);
    if (servedAmb) {
      const so = servedAmb.ev.servedOrEaten;
      const unitLabel = so.unit === "g" ? "克" : so.unit;
      const scen = so.scenarios.map(x =>
        `若${so.qty} ${unitLabel}是${x.label}，實吃 ${x.eatenQty} ${unitLabel} = ${fmtRange(x.kcal, x.kcal)} kcal`).join("；");
      return `待確認：${so.qty} ${unitLabel}是投放量還是吃下量？${scen}（剩下 ${so.leftoverQty} ${unitLabel}沒吃，確認前不入帳）` + plannedSuffix;
    }
    const qtyAmb = c.unknown.find(u => /多個份量未確認/.test(u.reason));
    if (qtyAmb) return `資料待確認，暫不合計｜「${qtyAmb.ev.item}」同一句有多個份量，是分餐各一份還是重複回報？`;
    const amb = c.unknown.find(u => /每餐還是全天/.test(u.reason));
    if (amb) return `資料待確認，暫不合計｜「${amb.ev.item}」的份量是每餐還是全天？`;
    const sanity = c.unknown.find(u => /異常|不是正數/.test(u.reason));
    if (sanity) return `資料待確認，暫不合計｜${sanity.reason}`;
    if (c.pending.length) {
      return `待確認是否重複：若是同一份 ${fmtRange(c.min, c.max)} kcal` +
        (c.pending[0].ifDiff ? `；若是不同份 ${fmtRange(c.pending[0].ifDiff.min, c.pending[0].ifDiff.max)} kcal` : "") + plannedSuffix;
    }
    if (c.hasOccasional) {
      return `沒吃偶爾零食的日子 ${fmtRange(c.min, c.max)} kcal；有吃的日子 ` +
        `${fmtRange(c.min + c.occMin, c.max + c.occMax)} kcal（頻率不明，不算每日平均）`;
    }
    if (c.groupTotal && !c.counted.length &&
        c.unknown.length && c.unknown.every(u => /多寵共食|分配不明/.test(u.reason))) {
      return `全體合計 ${fmtRange(c.groupTotal.min, c.groupTotal.max)} kcal（多寵共食，分配不明，未推定單隻份量）` + plannedSuffix;
    }
    if (c.hasUnknown && !c.counted.length) {
      return `無法估算總量（沒有可換算的項目，另有 ${c.unknown.length} 項未計入）` + plannedSuffix;
    }
    if (c.hasUnknown) return `已知項目小計 ${fmtRange(c.min, c.max)} kcal（另有 ${c.unknown.length} 項未計入：${c.unknown.map(u => u.ev.item.trim()).join("、")}）` + plannedSuffix;
    if (!c.counted.length && c.planned && c.planned.length) {
      return `尚未餵食：預計 ${fmtRange(c.plannedMin, c.plannedMax)} kcal（未計入已吃）`;
    }
    if (c.knownGroupTotal && c.perPetBreakdown && c.perPetBreakdown.length) {
      const parts = c.perPetBreakdown.map(r => r.pet
        ? `${r.pet} ${fmtRange(r.min, r.max)} kcal`
        : `每隻 ${fmtRange(r.min, r.max)} kcal（共 ${r.petCount} 隻）`).join("、");
      return `全體合計 ${fmtRange(c.min, c.max)} kcal（${parts}）` + plannedSuffix;
    }
    if (c.planned && c.planned.length) return `已吃合計 ${fmtRange(c.min, c.max)} kcal` + plannedSuffix;
    return `當天合計 ${fmtRange(c.min, c.max)} kcal`;
  }

  /* ---------- 未知食物事件：詞彙表外但原文有攝食動詞＋受詞 ----------
   * 通用機制，不針對個別食物寫死：偷吃/餵了/給了＋（地點的）＋（數量單位）＋名詞，
   * 受詞不在已知品項提及內時，建未知事件保留追問，份量/熱量不猜。
   * 否定攝食（沒吃X）改列 confirmed_none；忘記餵什麼等無受詞句不走這裡。 */
  const UNKNOWN_STOP = new Set(["什麼", "多少", "一半", "半", "完", "完了", "其他食物", "其他東西",
    "包裝", "標示", "熱量", "欄位", "水", "藥", "飯後", "早餐", "午餐", "晚餐", "點心欄位"]);
  function cleanUnknownNoun(raw) {
    let s = String(raw || "").replace(/[\s，。；！？!?、：:（）()「」]/g, "");
    s = s.replace(/(不知道|不確定|不清楚|沒秤|沒稱|份量不明|熱量不明).*$/, "");
    s = s.replace(/(吃完|完了|下去|掉|了|的|嗎|呢|啊|吧)$/, "");
    // 受詞後接數量（那個東西兩塊）時切掉尾端數量單位
    s = s.replace(new RegExp("(半|" + NUM + ")\\s*(小)?\\s*(克|公克|g|杯|罐|條|根|片|塊|包|顆|粒|份|碗)$", "i"), "");
    return s;
  }
  function extractUnknownFoods(text, clauses, mentions, options) {
    const found = [];
    const pets = options.pets || DEFAULT_PETS;
    const members = options.members || DEFAULT_MEMBERS;
    const knownSpan = (start, end) => mentions.some(y => start < y.end && end > y.start);
    const verbRe = /(偷吃|偷餵|吃掉|咬了|啃了|舔了|吞了|餵了|給了|加了|吃了|餵|給|吃)/g;
    let m;
    while ((m = verbRe.exec(text)) !== null) {
      const verb = m[1];
      const clause = clauseAt(clauses, m.index);
      const beforeVerb = text.slice(Math.max(clause.start, m.index - 4), m.index);
      const negated = /(不|沒|未|不要|不肯)$/.test(beforeVerb);
      let pos = m.index + verb.length;
      // 受詞前綴：了／地點的／數量單位／一點一些
      let qty = null, unit = null;
      let rest = text.slice(pos, clause.end);
      let mm;
      if ((mm = rest.match(/^(了|掉)/))) { pos += mm[0].length; rest = text.slice(pos, clause.end); }
      if ((mm = rest.match(/^(桌上|餐桌上|地上|碗裡|盤子裡|冰箱裡|垃圾桶裡|廚房|鄰居給|家人給)的/))) {
        pos += mm[0].length; rest = text.slice(pos, clause.end);
      }
      if ((mm = rest.match(new RegExp("^(半|" + NUM + ")\\s*(小)?\\s*(克|公克|g|杯|罐|條|根|片|塊|包|顆|粒|份|碗)\\s*(的)?", "i")))) {
        qty = num(mm[1]); unit = normalizeUnit(mm[3]);
        pos += mm[0].length; rest = text.slice(pos, clause.end);
      } else if ((mm = rest.match(/^(一點|一些|很多|幾口|一口)/))) {
        pos += mm[0].length; rest = text.slice(pos, clause.end);
      }
      // 受詞：連續中文至多 6 字，遇停用詞尾巴切斷
      const nounMatch = rest.match(/^[一-鿿]{1,6}/);
      if (!nounMatch) continue;
      let nounRaw = nounMatch[0];
      // 切掉受詞後接的敘述尾巴（不知道/沒秤/多少/吃完…）
      nounRaw = nounRaw.replace(/(不知道|不確定|不清楚|沒秤|沒稱|多少|吃完|完了).*$/, "");
      // 受詞後接數量（那個東西兩塊）：擷取數量但熱量仍未知
      if (qty == null) {
        const trail = nounRaw.match(new RegExp("(半|" + NUM + ")\\s*(小)?\\s*(克|公克|g|杯|罐|條|根|片|塊|包|顆|粒|份|碗|隻|個)$", "i"));
        if (trail && nounRaw.length > trail[0].length) { qty = num(trail[1]); unit = normalizeUnit(trail[3]); }
      }
      if (/^(但|可是|後來|最後|結果|還是|就|決定|取消|沒|不)/.test(rest)) continue;
      // 受詞含數量+量詞片語（寵物名+半包+品牌）是已建事件的殘片，不是新食物
      if (new RegExp("(半|" + NUM + ")\\s*(小)?\\s*(克|公克|g|杯|罐|條|根|片|塊|包|顆|粒|份|碗|碟)").test(nounRaw)) continue;
      // 「<數量食物>給<受詞>」受詞是寵物接收者，不是食物
      if ((verb === "給" || verb === "餵" || verb === "給了" || verb === "餵了") &&
          new RegExp("(半|" + NUM + ")\\s*(小)?\\s*(克|公克|g|杯|罐|條|根|片|塊|包|顆|份|碗)").test(text.slice(clause.start, m.index))) continue;
      // v3：同款/同樣的指涉前項（由省略子句繼承）、剩下是剩餘量、分數是分配比例，
      // 都不是新食物，不建未知食物事件。
      if (/^(同款|同樣|同一款|一樣|剩下|剩|還剩)/.test(rest)) continue;
      if (/分之/.test(nounRaw)) continue;
      let noun = cleanUnknownNoun(nounRaw);
      // 受詞後接動詞敘述（小寶吃了／雞腿吃完了）：切在動詞前再判定
      noun = noun.split(/(吃|餵|給)/)[0];
      if (!noun || noun.length < 1) continue;
      if (UNKNOWN_STOP.has(noun)) continue;
      if (pets.includes(noun) || members.includes(noun)) continue;
      if (pets.some(p => noun.startsWith(p)) || members.some(p => noun.startsWith(p))) continue;
      if (TIME_WORDS.includes(noun) || /^(今天|昨天|明天|早上|晚上|下午|中午)/.test(noun)) continue;
      if (/^(包裝|標示|熱量|欄位|份量|數量|其他|別的|東西以外)/.test(noun) && noun !== "那個東西") continue;
      if (/^(一|兩|三|四|五|六|七|八|九|十|半|幾|多|少)/.test(noun) && qty == null) continue;
      const nounStart = pos, nounEnd = pos + noun.length;
      if (knownSpan(nounStart, nounEnd)) continue; // 已知品項已建事件
      if (mentions.some(y => noun.includes(y.baseItem || y.item.trim()))) continue;
      // 「給小寶吃…」給的受詞是寵物、後面還有動詞，已由 pets 檢查擋下；
      // 「吃一半/吃完」等由停用詞與尾巴切斷擋下。
      if (found.some(f => f.item === noun && Math.abs(f.start - nounStart) < 8)) continue;
      found.push({ item: noun, qty, unit, negated, start: nounStart, end: nounEnd,
        clause, verb });
    }
    // 被動式：「桌上的雞腿被牠偷吃了」受詞在動詞前
    const passiveRe = /([一-鿿]{2,6})被[^，。；]{0,6}?(偷吃|吃掉|吃了|啃了)/g;
    while ((m = passiveRe.exec(text)) !== null) {
      let noun = cleanUnknownNoun(m[1].replace(/^(桌上|餐桌上|地上|碗裡|盤子裡|冰箱裡|垃圾桶裡)的/, ""));
      noun = noun.replace(/^.*的/, "");
      if (!noun || UNKNOWN_STOP.has(noun) || pets.includes(noun) || members.includes(noun)) continue;
      const start = m.index + m[0].indexOf(noun);
      if (knownSpan(start, start + noun.length)) continue;
      if (found.some(f => f.item === noun)) continue;
      found.push({ item: noun, qty: null, unit: null, negated: false,
        start, end: start + noun.length, clause: clauseAt(clauses, m.index), verb: m[2] });
    }
    return found;
  }

  /* ---------- 主解析 ---------- */
  function parseFeedingText(text, options) {
    options = options || {};
    const t = cleanText(text);
    const clauses = splitClauses(t);
    const labels = extractLabels(t);
    const mentions = extractMentions(t, options);
    const events = [];
    const ambiguities = [];
    const confirmedNone = [];
    const corrections = []; // v3 更正/取消/實吃覆蓋稽核（保留被取代的舊值與證據位置）
    const cancelledPlannedClauses = new Set();

    const distinct = /不是同一種|不同種|不一樣|不同條|不同根|不同份|不是同一/.test(t) &&
      !/不知道是不是|是不是同一|是否同一|不知道.*同一/.test(t);
    const sharedEating = /(一起吃|一起餵|共食|共同吃|合吃|分著吃|分吃|共用|共享|合用|同碗|共用一碗|分一罐|分一碗|分一包)/.test(t);
    const multiPetText = /(兩隻|三隻|四隻|多隻|兩貓|兩狗)/.test(t) ||
      (options.pets || DEFAULT_PETS).filter(n => t.includes(n)).length >= 2;
    const allocationUnknown = ((sharedEating || multiPetText) &&
      /(誰吃多少|各吃多少|分配不明|分配不清楚|分配不明確|不清楚[^。；]*分配|不知道[^。；]*分配|不確定[^。；]*分配|不清楚誰吃|不知道誰吃)/.test(t) ||
      clauses.some(c => { const cs = conjunctionScope(c.text, options); return cs && cs.shared; })) &&
      !/(^|[^不])知道(誰|各)吃多少/.test(t) && !/(^|[^不])分配清楚/.test(t);
    const eatenRatio = /(只吃(?:了)?一半|吃一半|剩一半|吃剩一半|只吃半(?![罐包條根片塊杯碗份顆粒]))/.test(t) ? 0.5 : 1; // 只吃半罐份量已是0.5，不再乘一半
    const negatedPets = negatedPetNames(t, clauses, options);
    const frequencyUnknown = /(幾天給一次|多久給一次|頻率).{0,8}(不知道|不確定|不清楚)|不知道.{0,8}(幾天|頻率)/.test(t);

    // 換糧情境：想換成 X（密度），一樣餵 N 克 → 情境，不新增事件、不覆寫歷史。
    let scenario = null;
    const switchM = t.match(/(?:想換成|換成|改成|替換成)\s*(測試主食\s*[A-Z]?|主食\s*[A-Z]?|乾糧\s*[A-Z]?)/);
    if (switchM) {
      const afterSwitch = labels.filter(l => l.kind === "density" && l.start > switchM.index);
      const sameGrams = t.match(/一樣(?:餵|吃)?\s*(-?[\d.]+|[一二兩三四五六七八九十]+)\s*(?:克|公克|g)/);
      if (afterSwitch.length) {
        scenario = {
          type: "food_switch", item: switchM[1].replace(/\s+/g, " "),
          kcalPerGram: afterSwitch[0].kcalPerGram,
          grams: sameGrams ? num(sameGrams[1]) : null,
          evidence: { quote: switchM[0], start: switchM.index, end: switchM.index + switchM[0].length }
        };
      }
    }

    for (const mention of mentions) {
      const tense = classifyTense(t, clauses, mention);
      if (mention.negated && tense !== "planned") {
        // 否定只作用於此品項：列 confirmed_none，不建事件、不借份量/標示。
        if (!confirmedNone.some(c => normalizeName(c.item) === normalizeName(mention.item))) {
          confirmedNone.push({ item: mention.item.trim(), category: mention.category,
            evidence: { quote: mention.negationEvidence || mention.item, start: mention.start, end: mention.end } });
        }
        continue;
      }
      if (mention.isLabelMention) continue;
      if (scenario && mention.start >= scenario.evidence.start &&
          normalizeName(mention.item) === normalizeName(scenario.item)) continue;
      const clause = clauseAt(clauses, mention.start);
      const local = clause.text;
      const who = findWho(t, mention, clauses, options);
      const when = findWhen(t, mention, clauses);
      const qty = extractQuantity(t, mention, clauses, mentions, labels);
      const isWet = /濕糧|罐頭/.test(mention.item) || mention.containerCompound || /罐$/.test(mention.item.trim());
      const mealsCount = findMeals(t, clauses, clause);
      const perMeal = mention.category === "main" &&
        (/每餐|(?<![同這那])一餐|每頓|(?<![同這那])一頓|早晚各|各\s*(?:半|[一二兩三四五六七八九十\d.]+)\s*(?:克|公克|g|杯)/.test(local) ||
         (/每餐|(?<![同這那])一餐|每頓|(?<![同這那])一頓/.test(t) && qty && qty.unit === "g"));
      const ambiguousBasis = mention.category === "main" && qty && (qty.unit === "g" || qty.unit === "杯") &&
        /早晚(?:餵|吃)/.test(t) && !/早晚各|每餐|全天|一天共|每天共|共\s*[\d一二兩]/.test(t);
      const occasional = /偶爾|有時|不定期|想到才|隔天/.test(local) ||
        (mention.category === "treat" && /偶爾|有時/.test(t.slice(Math.max(0, mention.start - 16), mention.end + 24)));
      const isPast = /昨天|前天/.test(local) && /今天沒有|今天沒|今天未/.test(t);

      // 標示綁定不跨越其他品項提及：標示與品項之間若隔著另一個品項，
      // 該標示屬於那個品項，不借用（否定零食借主食密度 408 的根源之一）。
      const labelBlocked = l => mentions.some(y => y !== mention && !y.isLabelMention &&
        normalizeName(y.item) !== normalizeName(mention.item) &&
        ((y.start >= mention.end && y.start < l.start) || (y.end <= mention.start && y.end > l.end)));
      let label = null;
      if (mention.category === "main" && !isWet) {
        label = nearestLabel(labels, mention, clauses, l => l.kind === "density" &&
          !(scenario && l.start > scenario.evidence.start));
        // 無密度、無克數但明示總熱量（「主食 300 大卡份量」）：以一份計，不猜克數。
        if (!label && !qty) {
          label = nearestLabel(labels, mention, clauses, l => l.kind === "bare" && !labelBlocked(l));
        }
      } else if (isWet) {
        label = nearestLabel(labels, mention, clauses, l => (l.kind === "unit" || l.kind === "bare") &&
          (!l.unit || l.unit === (qty && qty.unit) || l.unit === "罐" || l.unit === "包") && !labelBlocked(l));
      } else {
        // 零食標示只取同子句附近，避免主食密度誤配零食（6-2 回歸教訓）。
        label = nearestLabel(labels, mention, clauses, l =>
          l.start >= clause.start - 4 && l.start < Math.min(text.length, mention.end + 56) && !labelBlocked(l) &&
          (l.kind !== "unit" || !qty || !l.unit || l.unit === qty.unit));
        if (label && label.kind === "density" && mention.category === "treat" &&
            !new RegExp(escapeRegExp(mention.baseItem || mention.item) + "[^，。；]{0,24}$").test(t.slice(clause.start, label.start))) {
          // 密度若不是緊跟在零食品項後，多半屬於主食。
          if (!/餅乾|零食|肉乾|肉條|潔牙/.test(t.slice(clause.start, label.start))) label = null;
        }
      }

      const ev = makeEvent({
        who, when, item: mention.item, category: mention.category,
        qtyMin: qty ? qty.qtyMin : (mention.category === "treat" ? 1 : null),
        qtyMax: qty ? qty.qtyMax : (mention.category === "treat" ? 1 : null),
        unit: qty ? qty.unit : (isWet ? "罐" : "條"),
        basis: perMeal ? "per_meal" : "daily",
        meals: perMeal ? mealsCount : 1,
        tense,
        rawText: t,
        freq: isPast ? "past" : (occasional ? "occasional" : "daily"),
        eatenRatio: mention.category === "main" ? eatenRatio : 1,
        distinct,
        evidence: { quote: clause.text, start: clause.start, end: clause.end, mentionStart: mention.start, mentionEnd: mention.end },
        quantityEvidence: qty && qty.evidence ? qty.evidence : null
      });

      const petInfo = detectPet(t, mention, clauses, options);
      ev.pet = petInfo.pet; ev.petEvidence = petInfo.evidence;
      const pc = petCountIn(t);
      if (pc && pc > 1 && /(隻)[^，。；]{0,10}各(吃|餵|給)/.test(t) && tense === "eaten") {
        ev.scope = "each"; ev.petCount = pc; ev.allocation = "each_known";
      }
      // 具名連接詞主詞範圍：各吃=每隻份量分寵列；合吃=全體分配未知；
      // 各餵=餵食者分列（寵物不乘二）。見 conjunctionScope。
      const conj = tense === "eaten" ? conjunctionScope(local, options) : null;
      if (conj && conj.each) {
        ev.scope = "each"; ev.petCount = conj.names.length; ev.allocation = "each_known";
        ev.pets = conj.names.slice(); ev.pet = null;
        ev.petEvidences = conj.names.map(n => { const i = local.indexOf(n);
          return { quote: n, start: clause.start + i, end: clause.start + i + n.length }; });
        ev.petEvidence = ev.petEvidences[0] || null;
      } else if (conj && conj.shared) {
        ev.scope = "group"; ev.petCount = conj.names.length; ev.allocation = "unknown";
        ev.pets = conj.names.slice(); ev.pet = null;
        ev.petEvidences = conj.names.map(n => { const i = local.indexOf(n);
          return { quote: n, start: clause.start + i, end: clause.start + i + n.length }; });
        ev.petEvidence = ev.petEvidences[0] || null;
      } else if (conj && conj.feeder) {
        ev.scope = "feeder_each"; ev.feeders = conj.names.slice();
        ev.who = conj.names[0]; ev.distinct = true;
      }
      if (tense === "eaten" && negatedPets.length)
        ev.negatedPets = negatedPets.filter(n => n !== ev.pet &&
          !(Array.isArray(ev.pets) && ev.pets.includes(n)));
      if (label) {
        ev.labelEvidence = { quote: t.slice(label.start, label.end), start: label.start, end: label.end };
        ev.energyDesc = "包裝標示 " + label.desc + (label.needsConfirmation ? "，待確認單位" : "");
        if (label.inferred) {
          ev.ambiguities.push({
            type: "label_unit_inferred",
            question: `包裝寫 ${label.inferredValue}，是指 ${label.inferredValue} kcal/kg 嗎？`,
            options: ["是，kcal/kg", "不是，我再確認"]
          });
        }
        if (label.kind === "density") {
          ev.kcalPerUnit = label.kcalPerGram;
          ev.energyPerWeight = true;
          ev.gramsPerUnit = gramsPerUnit(t, ev.unit);
        } else if (label.kind === "unit_range") {
          ev.kcalMin = label.kcalMin; ev.kcalMax = label.kcalMax;
        } else {
          ev.kcalPerUnit = label.kcalPerUnit;
          if (label.unit && !qty) ev.unit = label.unit;
          if (!qty && ev.qtyMin == null) { ev.qtyMin = 1; ev.qtyMax = 1; ev.unit = label.unit || "份"; }
        }
      } else {
        ev.energyDesc = mention.category === "treat" ? "熱量標示未提供" : "包裝熱量未提供";
      }

      // 剩餘量不明：「一罐，半罐沒吃完」半是剩餘不是加量，禁硬湊1.5，追問實際吃多少。
      const leftoverHit = qty && qty.unit && new RegExp("[，,、]\\s*半" + escapeRegExp(qty.unit) + "\\s*(?:沒吃完|沒吃|未吃完|剩下|剩|沒喝完)").test(t.slice(clause.start, Math.min(t.length, clause.end + 24)));
      if (tense === "eaten" && leftoverHit) {
        ev.unknownReason = "剩餘量不明，實際吃多少待確認，不硬湊份量";
        ev.ambiguities.push({ type: "leftover_unknown",
          question: `「${ev.item}」實際吃了多少？剩下的不算，確認前不入帳。`,
          options: ["吃了半份", "吃了一份", "不確定"] });
      } else if (perMeal && mealsCount == null && tense === "eaten") {
        ev.unknownReason = "每餐份量已知，但一天幾餐不明，不猜餐數";
        ev.ambiguities.push({ type: "meals_unknown",
          question: `「${ev.item}」每餐 ${ev.qtyMin} ${ev.unit === "g" ? "克" : ev.unit}，一天吃幾餐？`,
          options: ["一天2餐", "一天3餐", "一天4餐"] });
      } else if (allocationUnknown && tense === "eaten" && ev.scope !== "each" &&
          (ev.scope === "group" ||
           /(一起吃|一起餵|共食|共同吃|合吃|分著吃|分吃|共用|共享|合用|同碗|分一罐|分一碗|分一包)/.test(local) ||
           mentions.filter(y => !y.negated && !y.isLabelMention).length === 1)) {
        ev.unknownReason = "多寵共食，分配不明，不平分";
        ev.scope = "group"; ev.allocation = "unknown";
        ev.ambiguities.push({ type: "allocation_unknown", question: "每隻各吃了多少？確認個別份量前不入帳，也不會平均分配。" });
      } else if (ambiguousBasis && tense === "eaten") {
        ev.unknownReason = "份量是每餐還是全天待確認";
        ev.ambiguities.push({
          type: "basis_ambiguous",
          question: `${ev.qtyMin} ${ev.unit === "g" ? "克" : ev.unit}是每餐還是全天？`,
          options: ["每餐", "全天"]
        });
      }
      if (ev.freq === "occasional" && frequencyUnknown) {
        ev.ambiguities.push({ type: "frequency_unknown", state: "user_unknown", question: null });
      }
      // 同品項第二次提及未重述標示時，繼承前一筆同名標示（3-1 點心欄位）。
      if (ev.kcalPerUnit == null && ev.kcalMin == null) {
        const prevSame = events.find(e => normalizeName(e.item) === normalizeName(ev.item) &&
          (e.kcalPerUnit != null || e.kcalMin != null));
        if (prevSame) {
          ev.kcalPerUnit = prevSame.kcalPerUnit; ev.kcalMin = prevSame.kcalMin; ev.kcalMax = prevSame.kcalMax;
          ev.energyPerWeight = prevSame.energyPerWeight; ev.gramsPerUnit = prevSame.gramsPerUnit;
          ev.energyDesc = prevSame.energyDesc + "（同品項標示）";
        }
      }
      // 各餵但每次份量未明示（各餵了一次餅乾）：次是場合不是份量，不假定一塊
      if (ev.scope === "feeder_each" && !qty && !ev.unknownReason) {
        ev.qtyMin = null; ev.qtyMax = null;
        ev.unknownReason = "多位餵食者各餵一次，但每次份量不明，不假定份量";
        ev.ambiguities.push({ type: "feeder_portion_unknown",
          question: `${ev.feeders.join("和")}每次各餵幾${ev.unit}「${ev.item.trim()}」？確認前不入帳。`,
          options: [`每次一${ev.unit}`, "每次份量不同", "還不確定"] });
      }
      ev.certainty = ev.unknownReason ? "low" :
        (qty && label && !label.inferred ? "high" : (qty || label ? "medium" : "low"));
      ambiguities.push(...ev.ambiguities.map(a => Object.assign({ eventId: ev.id, item: ev.item }, a)));
      events.push(ev);
      // 各餵明示份量：每位餵食者各一筆（distinct，不觸發重複偵測），寵物收到合計
      if (ev.scope === "feeder_each" && qty && !ev.unknownReason && ev.feeders.length > 1) {
        for (const feederName of ev.feeders.slice(1)) {
          const cloneEv = clone(ev);
          cloneEv.id = "ev" + (++eventSeq) + "_" + Math.random().toString(36).slice(2, 7);
          cloneEv.who = feederName; cloneEv.distinct = true;
          events.push(cloneEv);
        }
      }
    }

    // 後置同單位標示共享：標示子句無品項（如句末「一塊十大卡」）時，
    // 同單位且缺標示的先前事件共用此標示；單位不同不借用。
    for (const l of labels) {
      if (l.kind !== "unit" || !l.unit) continue;
      const lc = clauseAt(clauses, l.start);
      if (mentions.some(y => y.start >= lc.start && y.start < lc.end && !y.isLabelMention)) continue;
      for (const ev of events) {
        if (ev.unit === l.unit && ev.kcalPerUnit == null && ev.kcalMin == null && !ev.unknownReason &&
            !/(不知道多少|份量不明|熱量不明|沒寫|無包裝)/.test(ev.evidence ? ev.evidence.quote : "") &&
            ev.evidence && ev.evidence.start < l.start) {
          ev.kcalPerUnit = l.kcalPerUnit; ev.energyPerWeight = false;
          ev.energyDesc = "包裝標示 " + l.desc + "（後置同單位標示）";
          ev.labelEvidence = { quote: t.slice(l.start, l.end), start: l.start, end: l.end };
        }
      }
    }
    // 同品項標示繼承（前後提及皆可）：「爸爸餵肉乾，阿嬤也餵肉乾，一條25大卡」
    for (const ev of events) {
      if (ev.kcalPerUnit == null && ev.kcalMin == null && !ev.unknownReason) {
        const same = events.find(e => e !== ev && normalizeName(e.item) === normalizeName(ev.item) &&
          (e.kcalPerUnit != null || e.kcalMin != null));
        if (same) {
          ev.kcalPerUnit = same.kcalPerUnit; ev.kcalMin = same.kcalMin; ev.kcalMax = same.kcalMax;
          ev.energyPerWeight = same.energyPerWeight; ev.gramsPerUnit = same.gramsPerUnit;
          ev.energyDesc = same.energyDesc + "（同品項標示）";
        }
      }
    }

    /* 更正份量/品項（v3）：「更正，是20克」取代先前同單位份量（舊30克不計入，
     * 稽核保留 from/to 與證據）；「更正，是雞肉乾，每條20大卡」取代品項與標示，
     * 份量沿用原筆。只認更正詞彙類別，不認題號/姓名/完整句子。 */
    for (let ci = 0; ci < clauses.length; ci++) {
      const clause = clauses[ci];
      if (!/(更正|講錯|說錯|應該是|其實是)/.test(clause.text)) continue;
      const bare = clause.text.replace(/[，。；！？!?\s]/g, "").length <= 4;
      const windowClauses = clauses.slice(ci, ci + (bare ? 2 : 1));
      const winStart = clause.start, winEnd = windowClauses[windowClauses.length - 1].end;
      const target = events.filter(e => e.evidence && e.evidence.start < clause.start &&
        e.tense !== "negated").pop();
      if (!target) continue;
      const corrEv = events.find(e => e !== target && e.evidence &&
        e.evidence.start >= winStart && e.evidence.start < winEnd &&
        normalizeName(e.item) !== normalizeName(target.item));
      if (corrEv) {
        corrections.push({ type: "item", from: target.item, to: corrEv.item,
          evidence: { quote: windowClauses.map(c => c.text).join(""), start: winStart, end: winEnd } });
        target.item = corrEv.item; target.category = corrEv.category;
        if (corrEv.kcalPerUnit != null || corrEv.kcalMin != null) {
          target.kcalPerUnit = corrEv.kcalPerUnit; target.kcalMin = corrEv.kcalMin;
          target.kcalMax = corrEv.kcalMax; target.energyPerWeight = corrEv.energyPerWeight;
          target.energyDesc = corrEv.energyDesc; target.labelEvidence = corrEv.labelEvidence;
        }
        target.corrected = true;
        target.correctionEvidence = { quote: windowClauses.map(c => c.text).join(""), start: winStart, end: winEnd };
        events.splice(events.indexOf(corrEv), 1);
      }
      const winText = t.slice(winStart, winEnd);
      const qtyRe = new RegExp("(半|" + NUM + ")\\s*(克|公克|g|杯|罐|條|根|片|塊|包|顆|份|碗)", "gi");
      let qm;
      while ((qm = qtyRe.exec(winText)) !== null) {
        const absStart = winStart + qm.index, absEnd = absStart + qm[0].length;
        if (labels.some(l => absStart < l.end && absEnd > l.start)) continue;
        const unit = normalizeUnit(qm[2]);
        if (unit !== normalizeUnit(target.unit) &&
            !(unit === "g" && target.unit === "kg") && !(unit === "kg" && target.unit === "g")) continue;
        const v = num(qm[1]);
        if (v == null || v <= 0) continue;
        if (Number(target.qtyMin) !== v) {
          corrections.push({ type: "qty", from: target.qtyMin, to: v, unit: target.unit,
            evidence: { quote: qm[0], start: absStart, end: absEnd } });
          target.supersededQuantityEvidence = target.quantityEvidence || null;
          target.qtyMin = v; target.qtyMax = v;
          target.quantityEvidence = { quote: qm[0], start: absStart, end: absEnd };
          target.corrected = true;
          target.correctionEvidence = { quote: windowClauses.map(c => c.text).join(""), start: winStart, end: winEnd };
        }
        break;
      }
    }

    /* 分食分數分配（v3）：「兩隻貓分食一罐90大卡的罐頭，A吃了三分之一，
     * 其他B吃完」→ A=總量×分數、B=總量×(1-分數)，個體歸屬與證據位置保留，
     * scope=shared_split。分數或剩餘者不明時不指派個體，維持分配未知追問。 */
    for (const clause of clauses) {
      if (!/(分食|分吃|合吃|共食|一起吃)/.test(clause.text)) continue;
      if (/(不知道|不確定|不清楚)[^。；]*?(各吃多少|誰吃多少|分配)/.test(t)) continue;
      const sharedEv = events.find(e => e.evidence && e.evidence.start === clause.start &&
        e.tense === "eaten" && e.qtyMin != null && (e.kcalPerUnit != null || e.kcalMin != null));
      if (!sharedEv || sharedEv.scope === "each" || sharedEv.scope === "shared_split") continue;
      const members = options.members || DEFAULT_MEMBERS;
      const badPet = x => !x || members.includes(x) || TIME_WORDS.includes(x) ||
        /^(牠|它|他|她|我|兩隻|三隻|其他|剩下|其餘)$/.test(x);
      let fracEater = null, remainderEater = null;
      for (const c2 of clauses) {
        if (c2.start <= clause.start) continue;
        const fm = c2.text.match(/^([一-鿿]{2,3}?)(?:吃了|吃掉|吃)\s*(半|[一二兩三四五六七八九十百千萬]+分之[一二兩三四五六七八九十百千萬]+|\d+\s*\/\s*\d+)\s*(?:罐|包|條|根|片|塊|顆|份|碗)?[。；，]?$/);
        if (fm && !badPet(fm[1]) && !fracEater) {
          let frac = null;
          if (fm[2].includes("/")) { const [a, b] = fm[2].split("/").map(Number); frac = b ? a / b : null; }
          else frac = num(fm[2]);
          if (frac != null && frac > 0 && frac < 1)
            fracEater = { pet: fm[1], frac, clause: c2 };
          continue;
        }
        const rm = c2.text.match(/^(?:其他|剩下|剩下的|其餘|剩)([一-鿿]{2,3}?)(?:吃完|吃掉|吃了|吃)[。；，]?$/) ||
          c2.text.match(/^([一-鿿]{2,3}?)(?:吃完|吃掉)(?:剩下|剩下的|其他|其餘)[。；，]?$/);
        if (rm && !badPet(rm[1]) && !remainderEater)
          remainderEater = { pet: rm[1], clause: c2 };
      }
      if (!fracEater || !remainderEater || fracEater.pet === remainderEater.pet) continue;
      const totalQty = Number(sharedEv.qtyMin);
      const mkSplit = (who, frac) => {
        const ev = clone(sharedEv);
        ev.id = "ev" + (++eventSeq) + "_" + Math.random().toString(36).slice(2, 7);
        ev.qtyMin = totalQty * frac; ev.qtyMax = totalQty * frac;
        ev.pet = who.pet;
        const pi = who.clause.text.indexOf(who.pet);
        ev.petEvidence = { quote: who.pet, start: who.clause.start + pi, end: who.clause.start + pi + who.pet.length };
        ev.scope = "shared_split"; ev.allocation = "known_fraction";
        ev.pets = [fracEater.pet, remainderEater.pet];
        ev.petEvidences = [fracEater, remainderEater].map(w => {
          const i = w.clause.text.indexOf(w.pet);
          return { quote: w.pet, start: w.clause.start + i, end: w.clause.start + i + w.pet.length };
        });
        ev.distinct = true; ev.unknownReason = null;
        ev.ambiguities = (ev.ambiguities || []).filter(a => a.type !== "allocation_unknown");
        ev.sharedEvidence = { quote: clause.text, start: clause.start, end: clause.end };
        ev.evidence = { quote: who.clause.text, start: who.clause.start, end: who.clause.end,
          mentionStart: sharedEv.evidence.mentionStart, mentionEnd: sharedEv.evidence.mentionEnd };
        ev.quantityEvidence = { quote: who.clause.text.replace(/[。；，]$/, ""),
          start: who.clause.start, end: who.clause.end };
        return ev;
      };
      const a = mkSplit(fracEater, fracEater.frac);
      const b = mkSplit(remainderEater, 1 - fracEater.frac);
      events.splice(events.indexOf(sharedEv), 1, a, b);
      corrections.push({ type: "shared_fraction_split",
        pets: [fracEater.pet, remainderEater.pet], fraction: fracEater.frac,
        evidence: { quote: clause.text, start: clause.start, end: clause.end } });
    }

    /* 最終否定覆蓋（core v5）：轉折後明示沒餵/沒給，最終狀態為確認沒有，
     * 移除先前同品項正向/預計事件，不建立攝食、不列預計。 */
    for (const clause of clauses) {
      if (!finalNegationClause(clause.text)) continue;
      // v3：取消的是「可能/打算再給」的那一份、前面已有實吃時，只取消打算，
      // 不抹掉實吃（晚點可能再給一塊，後來決定不給了 → 實吃照算、預計歸零）。
      const prevClause = clauses[clauses.indexOf(clause) - 1];
      if (prevClause && plannedClause(prevClause.text) &&
          /(再給|再餵|再吃)/.test(prevClause.text) &&
          !events.some(e => e.evidence && e.evidence.start === prevClause.start) &&
          events.some(e => e.tense === "eaten" && e.evidence && e.evidence.start < prevClause.start &&
            /(吃了|吃掉|吃完|餵了|給了)/.test(e.evidence.quote))) {
        cancelledPlannedClauses.add(prevClause.start);
        corrections.push({ type: "planned_cancelled",
          evidence: { quote: prevClause.text, start: prevClause.start, end: prevClause.end },
          cancellationEvidence: { quote: clause.text, start: clause.start, end: clause.end } });
        continue;
      }
      const named = mentions.filter(y => y.start >= clause.start && y.start < clause.end).pop();
      let target = named
        ? events.filter(e => normalizeName(e.item) === normalizeName(named.item) &&
            e.evidence && e.evidence.start <= clause.start).pop()
        : events.filter(e => e.evidence && e.evidence.start <= clause.start &&
            e.tense !== "negated").pop();
      if (!target) continue;
      events.splice(events.indexOf(target), 1);
      if (!events.some(e => e.tense === "eaten" &&
            normalizeName(e.item) === normalizeName(target.item)) &&
          !confirmedNone.some(c => normalizeName(c.item) === normalizeName(target.item)))
        confirmedNone.push({ item: target.item.trim(), category: target.category,
          finalNegation: true,
          evidence: { quote: clause.text, start: clause.start, end: clause.end } });
    }

    /* 同一次待確認（core v5）：第二位家人說也餵了、是否同一餐/同一次不明時，
     * 保留第一筆已知份量與合計，追問是否同一次；不假定第二位份量、
     * 不誤問餐數（「同一餐」不是每餐標記，見 perMeal 修正）。 */
    const sameUnknownReport =
      /(不確定|不知道|不清楚|不曉得)[^。；]{0,10}?(是不是|是否)?同一(餐|次|份|條|根|塊)/.test(t) ||
      /是不是同一(餐|次)/.test(t);
    const secondFeeder = (options.members || DEFAULT_MEMBERS)
      .find(w => new RegExp(w + "[^，。；]{0,6}?(也餵|也給|都餵|都給)").test(t));
    if (sameUnknownReport && secondFeeder) {
      // 第二位回報若只重述品項、未給份量，是回報指涉不是第二筆事件
      for (let i = events.length - 1; i >= 0; i--) {
        const e = events[i];
        if (e.qtyMin == null && events.some(o => o !== e &&
            normalizeName(o.item) === normalizeName(e.item) && o.qtyMin != null))
          events.splice(i, 1);
      }
      const target = events.find(e => e.tense === "eaten" && e.qtyMin != null && !e.unknownReason) ||
        events.find(e => e.tense === "eaten" && e.qtyMin != null);
      if (target && !target.ambiguities.some(a => a.type === "possible_duplicate")) {
        target.dupStatus = "pending_confirmation";
        target.sameMealUnknown = true;
        target.ambiguities.push({ type: "possible_duplicate",
          question: `${secondFeeder}說也餵了，和這筆「${target.item.trim()}」是同一次餵食嗎？先保留這筆，未假定${secondFeeder}餵的份量。`,
          options: ["同一次", "不同次", "還不確定"] });
        ambiguities.push({ type: "possible_duplicate", eventId: target.id, item: target.item,
          question: target.ambiguities[target.ambiguities.length - 1].question });
      }
    }

    const unknownFoods = extractUnknownFoods(t, clauses, mentions, options);

    // 省略品項的分餐子句：「晚上也三十克」「晚上又餵二十五克」「晚上忘記餵多少」
    // 通用機制：時段/也又再＋份量（或明示忘記份量）、子句內無品項提及時，
    // 繼承相鄰已知事件的品項與標示，各餐分開計；份量不明保留未知，不猜。
    for (const clause of clauses) {
      if (cancelledPlannedClauses.has(clause.start)) continue; // v3 已取消的打算不建事件
      if (mentions.some(y => y.start >= clause.start && y.start < clause.end)) continue;
      // 子句已有未知食物受詞時由未知食物事件處理，不再繼承前項品項重複建構
      if (unknownFoods.some(f => !f.negated && f.clause.start === clause.start)) continue;
      const hasTime = TIME_STARTERS.some(tw => clause.text.includes(tw));
      const additive = /也|又|再|另外/.test(clause.text);
      // v3 省略品項子句觸發詞彙類別：剩下（剩餘份量）、同款/同樣的（指涉前項）、
      // 打算/可能（未計入打算）、最後/後來/實際＋只吃（實吃覆蓋先前打算）。
      const anaphora = /剩下|剩下的|同款|同樣|打算|準備|可能|最後|後來|結果|實際|只吃|只餵/.test(clause.text);
      if (!hasTime && !additive && !anaphora) continue;
      // 剩下沒吃（非打算）由剩下沒吃機制追問/相減，不另建實吃事件
      if (/^(剩下|還剩|吃剩|剩)\s*(半|[一二兩三四五六七八九十百千萬\d.]+)\s*(克|公克|g|杯|罐|條|根|片|塊|包|顆|份|碗)/.test(clause.text) &&
          !plannedClause(clause.text)) continue;
      if (/包裝|標示/.test(clause.text)) continue;
      const sorted = events.slice().sort((a, b) => (a.evidence.start - b.evidence.start));
      const prev = sorted.filter(e => e.evidence.end <= clause.start).pop();
      const next = sorted.find(e => e.evidence.start >= clause.end);
      let ref = prev || next;
      if (!ref || ref.unknownReason) continue;
      const qtyM = clause.text.match(new RegExp("(半|" + NUM + ")\\s*(小)?\\s*(克|公克|g|杯|罐|條|根|片|塊|包|顆|份|碗)", "i"));
      const qtyInLabel = qtyM && labels.some(l => clause.start + qtyM.index >= l.start &&
        clause.start + qtyM.index < l.end);
      const isDefinition = /(一|每)(杯|罐|條|根|片|塊|包|顆)[^，。；]{0,6}(克|公克|g)/.test(clause.text) && !additive;
      const memberInClause = (options.members || DEFAULT_MEMBERS).find(w => clause.text.includes(w));
      const whenInClause = TIME_WORDS.filter(w => clause.text.includes(w)).pop() || ref.when;
      // 省略品項指涉：同單位先行品項不唯一時不默認，保留未知追問
      if (qtyM && !qtyInLabel && !isDefinition) {
        const unit0 = normalizeUnit(qtyM[3]);
        const antecedents = [];
        for (const e of sorted.filter(e => e.evidence.end <= clause.start && e.unit === unit0 && e.tense === "eaten"))
          if (!antecedents.some(a => normalizeName(a.item) === normalizeName(e.item))) antecedents.push(e);
        if (antecedents.length === 1) ref = antecedents[0];
        if (antecedents.length !== 1 && antecedents.length > 0) {
          events.push(makeEvent({
            who: memberInClause || null, when: whenInClause, item: "未明示品項", category: "treat",
            pet: (antecedents[0] && antecedents[0].pet) || null,
            qtyMin: num(qtyM[1]), qtyMax: num(qtyM[1]), unit: unit0, basis: "daily", meals: 1,
            rawText: t, tense: classifyTense(clause.text), certainty: "low",
            unknownReason: "省略品項指涉不明，多個先行詞待確認",
            ambiguities: [{ type: "antecedent_ambiguous",
              question: `這一${unit0}是指${antecedents.map(a => "「" + a.item.trim() + "」").join("還是")}？確認前不入帳。`,
              options: antecedents.map(a => a.item.trim()).concat("還不確定") }],
            evidence: { quote: clause.text, start: clause.start, end: clause.end }
          }));
          continue;
        }
      }
      if (qtyM && !qtyInLabel && !isDefinition && num(qtyM[1]) != null) {
        let unit = normalizeUnit(qtyM[3]);
        let qtyVal = num(qtyM[1]);
        // 「打算再餵一份」的一份指與前項相同份量：繼承前項數量與單位，
        // 不把「1份」當未知單位（已吃 150 + 預計 150 分列）。
        if (unit === "份" && ref.unit !== "份" && ref.qtyMin != null &&
            /(再|又|也|一樣|同樣|另一份)/.test(clause.text)) {
          qtyVal = Number(ref.qtyMin) * qtyVal;
          unit = ref.unit;
        }
        // v3 實吃覆蓋打算：本來要餵兩條、最後只吃一條 → 打算事件改為實吃一條，
        // 開頭「本來要」不蓋掉後面實吃；被取代的打算份量留稽核、不列預計。
        const outcome = /(最後|後來|結果|實際)/.test(clause.text) &&
          /(只)?(吃|餵|給)/.test(clause.text) && !plannedClause(clause.text);
        if (outcome && ref.tense === "planned" && unit === ref.unit) {
          corrections.push({ type: "planned_outcome", from: ref.qtyMin, to: qtyVal, unit,
            evidence: { quote: clause.text, start: clause.start, end: clause.end } });
          ref.supersededQuantityEvidence = ref.quantityEvidence || null;
          ref.supersededPlannedQty = ref.qtyMin;
          ref.qtyMin = qtyVal; ref.qtyMax = qtyVal; ref.tense = "eaten"; ref.distinct = true;
          ref.quantityEvidence = { quote: qtyM[0], start: clause.start + qtyM.index,
            end: clause.start + qtyM.index + qtyM[0].length };
          ref.outcomeEvidence = { quote: clause.text, start: clause.start, end: clause.end };
          const petOut = detectPet(t, { start: clause.start }, clauses, options);
          if (!ref.pet && petOut.pet) { ref.pet = petOut.pet; ref.petEvidence = petOut.evidence; }
          continue;
        }
        const petInClause = detectPet(t, { start: clause.start }, clauses, options);
        const ev = makeEvent({
          who: memberInClause || ref.who, when: whenInClause,
          pet: petInClause.pet || ref.pet || null, petEvidence: petInClause.evidence || ref.petEvidence || null,
          item: ref.item, category: ref.category,
          qtyMin: qtyVal, qtyMax: qtyVal, unit,
          basis: "daily", meals: 1, rawText: t, tense: classifyTense(clause.text),
          freq: /偶爾|有時/.test(clause.text) ? "occasional" : "daily",
          eatenRatio: 1, distinct: additive || timeSlot(whenInClause) !== timeSlot(ref.when),
          kcalPerUnit: ref.kcalPerUnit, kcalMin: ref.kcalMin, kcalMax: ref.kcalMax,
          energyPerWeight: ref.energyPerWeight, gramsPerUnit: ref.gramsPerUnit,
          energyDesc: ref.energyDesc + "（省略子句繼承同品項標示）",
          evidence: { quote: clause.text, start: clause.start, end: clause.end },
          certainty: "medium"
        });
        if (unit !== ref.unit && !(unit === "g" && ref.unit === "kg") && !(unit === "kg" && ref.unit === "g")) {
          ev.unknownReason = "省略子句份量單位與前項不一致，待確認";
          ev.certainty = "low";
        }
        // v3 剩下份量由另一隻吃：同一單位分給兩隻，各自歸屬（scope=shared_split），
        // 是不同物理份量，distinct 不觸發重複偵測；同款/同樣的繼承前項品名與標示。
        if (/剩下|同款|同樣/.test(clause.text)) ev.distinct = true;
        if (/剩下/.test(clause.text) && ev.pet && ref.pet && ev.pet !== ref.pet &&
            ev.tense === "eaten" && ref.tense === "eaten") {
          ev.scope = "shared_split"; ref.scope = "shared_split";
          ev.allocation = "known_remainder"; ref.allocation = "known_remainder";
          ev.pets = [ref.pet, ev.pet]; ref.pets = [ref.pet, ev.pet];
          ev.petEvidences = [ref.petEvidence, ev.petEvidence].filter(Boolean);
          ref.petEvidences = ev.petEvidences.slice();
        }
        events.push(ev);
      } else if (!qtyM && hasTime && /(忘記|忘了|不記得|不知道|不清楚)/.test(clause.text) &&
                 /(餵|吃|多少|幾克)/.test(clause.text)) {
        events.push(makeEvent({
          who: memberInClause || ref.who, when: whenInClause,
          item: ref.item, category: ref.category,
          qtyMin: null, qtyMax: null, unit: ref.unit,
          basis: "daily", meals: 1, rawText: t, freq: "daily", distinct: true,
          kcalPerUnit: ref.kcalPerUnit, energyPerWeight: ref.energyPerWeight,
          energyDesc: ref.energyDesc, certainty: "low",
          unknownReason: "該餐份量忘記或不明，保留未知追問",
          evidence: { quote: clause.text, start: clause.start, end: clause.end }
        }));
      }
    }

    // 未知食物事件：詞彙表外攝食受詞保留未知並追問（見 extractUnknownFoods）。
    for (const f of unknownFoods) {
      if (f.negated) {
        if (!confirmedNone.some(c => normalizeName(c.item) === normalizeName(f.item))) {
          confirmedNone.push({ item: f.item, category: "treat",
            evidence: { quote: f.clause.text, start: f.start, end: f.end } });
        }
        continue;
      }
      if (events.some(e => normalizeName(e.item) === normalizeName(f.item) &&
          e.evidence && e.evidence.start === f.clause.start)) continue;
      const memberInClause = (options.members || DEFAULT_MEMBERS)
        .filter(w => f.clause.text.includes(w)).pop();
      events.push(makeEvent({
        who: memberInClause || options.speaker || "我",
        when: TIME_WORDS.filter(w => f.clause.text.includes(w)).pop() || "不確定",
        item: f.item, category: "treat",
        qtyMin: f.qty, qtyMax: f.qty, unit: f.unit || "份",
        basis: "daily", meals: 1, rawText: t, freq: "daily",
        tense: classifyTense(t, clauses, { start: f.start, negated: false }),
        energyDesc: "無包裝標示", certainty: "low",
        unknownFood: true, undigested: true,
        unknownReason: f.qty == null
          ? "未知食物事件：份量與熱量不明，不猜重、不估算"
          : "未知食物事件：熱量標示不明，不估算",
        evidence: { quote: f.clause.text, start: f.clause.start, end: f.clause.end,
          mentionStart: f.start, mentionEnd: f.end }
      }));
    }

    /* 實吃子句覆蓋先前打算（v3，品項有重述時）：最後只吃半罐魚罐 →
     * 先前同品項打算事件被取代，不列預計、不重複計。 */
    for (const ev of events.slice()) {
      if (ev.tense !== "eaten" || !ev.evidence) continue;
      if (!/(最後|後來|結果|實際)/.test(ev.evidence.quote) ||
          !/(只)?(吃|餵|給)/.test(ev.evidence.quote)) continue;
      const plannedPrev = events.filter(e => e !== ev && e.tense === "planned" &&
        normalizeName(e.item) === normalizeName(ev.item) &&
        e.evidence && e.evidence.start < ev.evidence.start).pop();
      if (plannedPrev) {
        corrections.push({ type: "planned_outcome", from: plannedPrev.qtyMin, to: ev.qtyMin,
          unit: ev.unit, evidence: { quote: ev.evidence.quote, start: ev.evidence.start, end: ev.evidence.end } });
        ev.supersededQuantityEvidence = plannedPrev.quantityEvidence || null;
        if (!ev.pet && plannedPrev.pet) { ev.pet = plannedPrev.pet; ev.petEvidence = plannedPrev.petEvidence; }
        events.splice(events.indexOf(plannedPrev), 1);
      }
    }

    /* 剩下沒吃（v3）：「吃乾糧30克，剩下10克沒吃」30克是投放量還是吃下量不明，
     * 追問並阻止寫入，列兩種情境（投放→實吃20克；吃下→30克），不直接合計。
     * 明示投放（碗裡放了40克，吃剩10克）才可相減。剩下打算餵是打算事件，不走這裡；
     * 剩下由另一隻吃（主詞＋吃了剩下）已由省略子句分寵處理，子句不以剩下開頭。 */
    for (const clause of clauses) {
      const lm = clause.text.match(new RegExp("^(剩下|還剩|吃剩|剩)\\s*(半|" + NUM + ")\\s*(克|公克|g|杯|罐|條|根|片|塊|包|顆|份|碗)\\s*(沒吃完|沒吃|未吃完|未吃|沒喝完)?"));
      if (!lm) continue;
      if (plannedClause(clause.text) || /(打算|準備|可能|晚上餵|明天餵|晚點餵)/.test(clause.text)) continue;
      const leftoverQty = num(lm[2]), unit = normalizeUnit(lm[3]);
      if (leftoverQty == null || leftoverQty <= 0) continue;
      const target = events.filter(e => e.evidence && e.evidence.start < clause.start &&
        e.tense === "eaten" && normalizeUnit(e.unit) === unit && e.qtyMin != null &&
        !e.leftoverEvidence).pop();
      if (!target) continue;
      const lStart = clause.start + clause.text.indexOf(lm[2]);
      target.leftoverEvidence = { quote: lm[0], start: clause.start, end: clause.start + lm[0].length };
      target.leftoverQty = leftoverQty;
      const servedExplicit = /(放了|投放|倒了|裝了|盛了|碗裡放|盤裡放|食盆裡放)/.test(target.evidence.quote);
      if (servedExplicit && leftoverQty < Number(target.qtyMin)) {
        corrections.push({ type: "leftover_subtracted", from: target.qtyMin,
          to: Number(target.qtyMin) - leftoverQty, unit: target.unit,
          evidence: target.leftoverEvidence });
        target.supersededQuantityEvidence = target.quantityEvidence || null;
        target.qtyMin = Number(target.qtyMin) - leftoverQty;
        target.qtyMax = target.qtyMin;
      } else {
        const k = eventKcal(Object.assign({}, target, { unknownReason: null }), options);
        const perUnit = k.known && Number(target.qtyMin) > 0 ? k.min / Number(target.qtyMin) : null;
        const unitLabel = target.unit === "g" ? "克" : target.unit;
        target.servedOrEaten = { qty: Number(target.qtyMin), unit: target.unit,
          leftoverQty, scenarios: perUnit == null ? [] : [
            { label: "投放量", eatenQty: Number(target.qtyMin) - leftoverQty,
              kcal: (Number(target.qtyMin) - leftoverQty) * perUnit },
            { label: "吃下量", eatenQty: Number(target.qtyMin),
              kcal: Number(target.qtyMin) * perUnit }] };
        target.unknownReason = "投放量或吃下量待確認，剩下量未確認前不入帳";
        target.certainty = "low";
        const amb = { type: "served_or_eaten_unknown",
          question: `${target.qtyMin} ${unitLabel}是投放量（放進碗裡的量）還是吃下量？剩下 ${leftoverQty} ${unitLabel}沒吃，確認前不入帳。`,
          options: [`${target.qtyMin} ${unitLabel}是投放量`, `${target.qtyMin} ${unitLabel}是吃下量`, "還不確定"],
          scenarios: target.servedOrEaten.scenarios };
        target.ambiguities.push(amb);
        ambiguities.push(Object.assign({ eventId: target.id, item: target.item }, amb));
      }
    }

    // 更正時態（core v4）：「已經給了，更正還沒給，晚點才要給」把先前同品項
    // 事件改為預計；「更正已經給了」改回已吃；單純否定更正則移除並列 confirmed_none。
    for (let ci = 0; ci < clauses.length; ci++) {
      const clause = clauses[ci];
      if (!/(更正|講錯|說錯|其實還沒|不是已經|不是吃過)/.test(clause.text)) continue;
      const windowClauses = clauses.slice(ci, ci + 4);
      const windowText = windowClauses.map(c => c.text).join("，");
      const future = plannedClause(windowText);
      const negatedCorr = /(還沒|尚未|沒給|沒餵|沒有給|沒有餵)/.test(windowText);
      const eatenCorr = /(已經|其實已經)(給|餵|吃)了/.test(windowText) && !negatedCorr;
      if (!future && !negatedCorr && !eatenCorr) continue;
      const named = mentions.find(y => y.start >= clause.start && y.start < clause.end);
      let target = named
        ? events.filter(e => normalizeName(e.item) === normalizeName(named.item) &&
            e.evidence && e.evidence.start < clause.start).pop()
        : events.filter(e => e.evidence && e.evidence.start < clause.start &&
            e.category === "treat").pop() ||
          events.filter(e => e.evidence && e.evidence.start < clause.start).pop();
      if (!target) continue;
      target.corrected = true;
      target.correctionEvidence = { quote: clause.text, start: clause.start, end: clause.end };
      if (future || (negatedCorr && plannedClause(windowText))) {
        target.tense = "planned";
        for (let i = confirmedNone.length - 1; i >= 0; i--)
          if (normalizeName(confirmedNone[i].item) === normalizeName(target.item)) confirmedNone.splice(i, 1);
      } else if (negatedCorr) {
        target.tense = "negated";
        if (!confirmedNone.some(c => normalizeName(c.item) === normalizeName(target.item)))
          confirmedNone.push({ item: target.item.trim(), category: target.category,
            evidence: { quote: clause.text, start: clause.start, end: clause.end } });
        events.splice(events.indexOf(target), 1);
      } else if (eatenCorr) {
        target.tense = "eaten";
        for (let i = confirmedNone.length - 1; i >= 0; i--)
          if (normalizeName(confirmedNone[i].item) === normalizeName(target.item)) confirmedNone.splice(i, 1);
      }
    }

    // 安全網：同一子句有多個份量但只綁到一個事件時，不直接 ready，
    // 標記待確認（分餐各一份還是重複回報），避免錯誤確定性。
    for (const clause of clauses) {
      const clauseEvents = events.filter(e => e.evidence && e.evidence.start === clause.start && !e.unknownFood);
      if (!clauseEvents.length) continue;
      const tokenRe = new RegExp("(半|" + NUM + ")\\s*(小)?\\s*(克|公克|g|杯|罐|條|根|片|塊|包|顆|碗)", "gi");
      const tokens = [];
      let tm;
      while ((tm = tokenRe.exec(clause.text)) !== null) {
        const absStart = clause.start + tm.index;
        if (labels.some(l => absStart >= l.start && absStart < l.end)) continue;
        // 單位重定義（一罐85克／一杯80克的克數）不是第二份份量
        const beforeTok = clause.text.slice(Math.max(0, tm.index - 8), tm.index);
        if (/(克|公克|g)$/i.test(tm[3]) && /(一|每)(杯|罐|條|根|片|塊|包|顆)\s*$/.test(beforeTok)) continue;
        if (/(克|公克|g)$/i.test(tm[3]) && new RegExp("(半|" + NUM + ")\\s*(小)?\\s*(杯|罐|條|根|片|塊|包|顆)\\s*$", "i").test(beforeTok)) continue;
        tokens.push(tm[0]);
      }
      if (tokens.length > clauseEvents.length) {
        const ev = clauseEvents[0];
        if (!ev.unknownReason) {
          ev.unknownReason = "同一子句有多個份量未確認綁定";
          ev.certainty = "low";
          ev.ambiguities.push({ type: "qty_unaccounted",
            question: `「${ev.item}」同一句出現多個份量（${tokens.join("、")}），是分餐各一份還是重複回報？` });
          ambiguities.push({ type: "qty_unaccounted", eventId: ev.id, item: ev.item,
            question: ev.ambiguities[ev.ambiguities.length - 1].question });
        }
      }
    }
    events.sort((a, b) => (a.evidence.start - b.evidence.start));

    // 無品項零食區間：「零食大概 20 到 30 大卡」
    if (!events.some(e => e.category === "treat")) {
      const gr = t.match(new RegExp("零食[^，。；]{0,12}?(" + NUM + ")\\s*(?:到|-|~|–)\\s*(" + NUM + ")\\s*(?:kcal|大卡)", "i"));
      if (gr) events.push(makeEvent({
        who: options.speaker || "我", item: "零食", category: "treat",
        qtyMin: 1, qtyMax: 1, unit: "份", kcalMin: num(gr[1]), kcalMax: num(gr[2]),
        energyDesc: `飼主估計約 ${gr[1]}–${gr[2]} kcal（區間，沒看包裝）`,
        rawText: t, certainty: "medium",
        evidence: { quote: gr[0], start: gr.index, end: gr.index + gr[0].length }
      }));
    }
    // 有餵但忘記餵什麼：保留未知，不猜品項。
    if (/(有餵零食|餵了零食|有給零食|餵了|給了)/.test(t) && /(忘記|忘了|不記得)/.test(t) &&
        !events.some(e => e.item === "未知零食" || e.unknownFood ||
          /該餐份量忘記/.test(e.unknownReason || ""))) {
      events.push(makeEvent({
        who: /阿嬤/.test(t) ? "阿嬤" : (options.speaker || "我"),
        item: "未知零食", category: "treat", qtyMin: 1, qtyMax: 1, unit: "份",
        energyDesc: "家人有餵，但忘記餵什麼", rawText: t, certainty: "low",
        unknownReason: "有餵零食但忘記餵什麼，無法估算",
        evidence: { quote: t, start: 0, end: t.length }
      }));
    }
    // 無標示餐桌食物已由詞彙表建立事件；補上未知原因，避免被當一般缺標示。
    for (const ev of events) {
      if (/雞肉|牛肉|羊肉|豬肉|魚肉|蘋果|香蕉|地瓜|南瓜|羊奶|牛奶/.test(ev.item) &&
          ev.kcalPerUnit == null && ev.kcalMin == null && !ev.unknownReason) {
        ev.unknownReason = "無包裝標示，份量與熱量不明，不估算";
        ev.energyDesc = "無包裝標示";
        ev.certainty = "low";
      }
    }

    events.forEach(ev => annotateEvent(ev, options));
    const calc = calculateReview(events, options);
    const questions = buildQuestions(events, calc, options);
    let scenarioResult = null;
    if (scenario) {
      const main = events.find(e => e.category === "main");
      const grams = scenario.grams != null ? scenario.grams :
        (main && main.unit === "g" ? Number(main.qtyMin) * (main.basis === "per_meal" ? main.meals : 1) : null);
      if (grams != null) {
        const treatKcal = calc.counted.filter(x => x.ev.category === "treat")
          .reduce((s, x) => s + (x.kcal.min + x.kcal.max) / 2, 0);
        const afterMain = grams * scenario.kcalPerGram;
        scenarioResult = Object.assign({}, scenario, {
          grams, beforeTotal: calc.min, afterTotal: afterMain + treatKcal,
          diff: (afterMain + treatKcal) - calc.min
        });
      }
    }
    return {
      version: VERSION, text: t, clauses, events, calc, confirmedNone,
      headline: reviewHeadline(calc), questions, ambiguities, corrections,
      scenario: scenarioResult,
      limitations: [
        "本地詞彙與子句規則解析；詞彙表外品項、跨句指代、省略主詞可能漏抽。",
        "未知不補值；正式版仍建議以 Gemini 做口語理解，程式負責換算、加總與稽核。"
      ]
    };
  }

  function buildQuestions(events, calc, options) {
    options = options || {};
    const knownUnknown = new Set(options.knownUnknown || []); // 已知未知槽位，不重複追問
    const questions = [];
    for (const p of calc.pending) {
      questions.push({
        type: "possible_duplicate", eventIds: [p.aId, p.bId],
        question: `「${p.a.item}」提到兩次，是同一份還是不同份？`,
        options: ["同一份", "不同份"], reasons: p.reasons,
        ifSame: p.ifSame, ifDiff: p.ifDiff
      });
    }
    if (!calc.pending.length) {
      for (const ev of events) {
        const amb = (ev.ambiguities || []).find(a => a.type === "possible_duplicate");
        if (amb) questions.push({ type: "possible_duplicate", eventId: ev.id,
          question: amb.question, options: amb.options });
      }
    }
    for (const u of calc.unknown) {
      if (knownUnknown.has(u.code) || knownUnknown.has(u.ev.id)) continue;
      if (/一天幾餐不明/.test(u.reason)) {
        questions.push({ type: "meals_unknown", eventId: u.ev.id,
          question: `「${u.ev.item}」每餐 ${u.ev.qtyMin} ${u.ev.unit === "g" ? "克" : u.ev.unit}，一天吃幾餐？`,
          options: ["一天2餐", "一天3餐", "一天4餐"] });
      } else if (/多寵共食|分配不明/.test(u.reason)) {
        questions.push({ type: "allocation_unknown", eventId: u.ev.id,
          question: "每隻各吃了多少？確認個別份量前不入帳，也不會平均分配。",
          options: ["我知道個別份量", "還不確定"] });
      } else
      if (/每餐還是全天/.test(u.reason)) {
        questions.push({
          type: "basis_ambiguous", eventId: u.ev.id,
          question: `${u.ev.qtyMin} ${u.ev.unit === "g" ? "克" : u.ev.unit}是每餐還是全天？`,
          options: ["每餐", "全天"]
        });
      } else if (u.code === "unit_weight_unknown") {
        questions.push({
          type: "unit_weight_unknown", eventId: u.ev.id,
          question: `「${u.ev.item.trim()}」一${u.ev.unit}大概幾克？能秤一次嗎？只缺每${u.ev.unit}重量，補上就能換算。`
        });
      } else if (/每次份量不明/.test(u.reason)) {
        const amb = (u.ev.ambiguities || []).find(a => a.type === "feeder_portion_unknown");
        questions.push({ type: "feeder_portion_unknown", eventId: u.ev.id,
          question: amb ? amb.question : "每次各餵多少？確認前不入帳。",
          options: amb ? amb.options : ["還不確定"] });
      } else if (/投放量或吃下量/.test(u.reason)) {
        const amb = (u.ev.ambiguities || []).find(a => a.type === "served_or_eaten_unknown");
        questions.push({ type: "served_or_eaten_unknown", eventId: u.ev.id,
          question: amb ? amb.question : "這份量是投放量還是吃下量？確認前不入帳。",
          options: amb ? amb.options : ["還不確定"],
          scenarios: u.ev.servedOrEaten ? u.ev.servedOrEaten.scenarios : [] });
      } else if (/剩餘量不明/.test(u.reason)) {
        questions.push({ type: "leftover_unknown", eventId: u.ev.id,
          question: `「${u.ev.item}」實際吃了多少？剩下的不算，確認前不入帳。`,
          options: ["吃了半份", "吃了一份", "不確定"] });
      } else if (/多個份量未確認/.test(u.reason)) {
        const amb = (u.ev.ambiguities || []).find(a => a.type === "qty_unaccounted");
        questions.push({ type: "qty_unaccounted", eventId: u.ev.id,
          question: amb ? amb.question : `「${u.ev.item}」有多個份量，是分餐各一份還是重複回報？` });
      } else if (u.ev.unknownFood || /未知食物事件/.test(u.reason)) {
        questions.push({
          type: "unknown_food", eventId: u.ev.id,
          question: `「${u.ev.item}」大概吃了多少？熱量知道嗎？不知道也沒關係，會列未計入，不會猜重量。`
        });
      } else if (/該餐份量忘記/.test(u.reason)) {
        questions.push({
          type: "meal_qty_unknown", eventId: u.ev.id,
          question: `「${u.ev.item}」${u.ev.when && u.ev.when !== "不確定" ? u.ev.when : "那一餐"}大概餵了多少？不知道會列未計入。`
        });
      } else if (u.code === "label_unknown" || /無包裝|忘記餵什麼/.test(u.reason)) {
        questions.push({
          type: "label_unknown", eventId: u.ev.id,
          // 只追問缺的欄位：份量已知時只問熱量標示，不重問份量
          question: u.ev.qtyMin != null
            ? `「${u.ev.item.trim()}」份量已記 ${u.ev.qtyMin} ${u.ev.unit === "g" ? "克" : u.ev.unit}，只缺包裝熱量標示：標示是多少（kcal/kg 或每份大卡）？不知道會列未計入。`
            : `「${u.ev.item}」大概多少、包裝熱量多少？不知道也沒關係，會列未計入。`
        });
      } else if (/指涉不明/.test(u.reason)) {
        const amb = (u.ev.ambiguities || []).find(a => a.type === "antecedent_ambiguous");
        questions.push({ type: "antecedent_ambiguous", eventId: u.ev.id,
          question: amb ? amb.question : "這一項是指哪個品項？確認前不入帳。",
          options: amb ? amb.options : ["還不確定"] });
      } else if (u.code === "sanity") {
        questions.push({ type: "sanity_check", eventId: u.ev.id, question: u.reason });
      }
    }
    for (const ev of events) {
      const inferred = (ev.ambiguities || []).find(a => a.type === "label_unit_inferred");
      if (inferred && !knownUnknown.has("label_unit_inferred") && !knownUnknown.has(ev.id)) {
        questions.push({
          type: "label_unit_inferred", eventId: ev.id,
          question: inferred.question, options: inferred.options
        });
      }
      if (ev.freq === "occasional" && !knownUnknown.has("frequency") &&
          !ev.ambiguities.some(a => a.type === "frequency_unknown")) {
        questions.push({
          type: "frequency_unknown", eventId: ev.id,
          question: `「${ev.item}」大概幾天給一次？不知道就保留情境分列。`
        });
      }
    }
    return questions;
  }

  /* ---------- 改口重算與確認 ---------- */
  function applyCorrection(events, text, options) {
    const t = cleanText(text);
    if (!/更正|改口|講錯|不是每餐|是全天|全天總量|改成|應該是/.test(t)) return null;
    const beforeEvents = clone(events);
    const next = clone(events);
    const main = next.find(e => e.category === "main");
    if (!main) return null;
    const changes = [];
    const g = t.match(new RegExp("(" + NUM + ")\\s*(?:克|公克|g)", "i"));
    if (g && num(g[1]) !== Number(main.qtyMin)) {
      changes.push({ field: "qty", from: main.qtyMin, to: num(g[1]) });
      main.qtyMin = num(g[1]); main.qtyMax = num(g[1]); main.unit = "g";
    }
    if (/全天|一天共|總量|不是每餐/.test(t) && main.basis !== "daily") {
      changes.push({ field: "basis", from: main.basis, to: "daily" });
      main.basis = "daily"; main.meals = 1;
    }
    if (/每餐/.test(t) && !/不是每餐/.test(t) && main.basis !== "per_meal") {
      changes.push({ field: "basis", from: main.basis, to: "per_meal" });
      main.basis = "per_meal"; main.meals = /三餐/.test(t) ? 3 : 2;
    }
    if (/每餐還是全天/.test(main.unknownReason || "")) main.unknownReason = null;
    const before = calculateReview(beforeEvents, options);
    const after = calculateReview(next, options);
    return {
      events: next, before, after, changes,
      audit: {
        correctionText: t, changes,
        beforeHeadline: reviewHeadline(before), afterHeadline: reviewHeadline(after)
      },
      text: `修正前 ${fmtRange(before.min + before.occMin, before.max + before.occMax)} kcal → ` +
        `修正後 ${fmtRange(after.min + after.occMin, after.max + after.occMax)} kcal`
    };
  }
  function resolveDuplicate(events, aId, bId, same, options) {
    const next = clone(events);
    const a = next.find(e => e.id === aId), b = next.find(e => e.id === bId);
    if (!a || !b) return null;
    a.dupResolvedWith = Array.from(new Set([...(a.dupResolvedWith || []), bId]));
    b.dupResolvedWith = Array.from(new Set([...(b.dupResolvedWith || []), aId]));
    if (same) b.dupStatus = "confirmed_same";
    const calc = calculateReview(next, options);
    return { events: next, calc, headline: reviewHeadline(calc) };
  }
  function applyBasisAnswer(events, eventId, answer, meals, options) {
    const next = clone(events);
    const ev = next.find(e => e.id === eventId);
    if (!ev) return null;
    if (/每餐/.test(answer)) { ev.basis = "per_meal"; ev.meals = meals || 2; }
    if (/全天|一天共|總量/.test(answer)) { ev.basis = "daily"; ev.meals = 1; }
    if (/每餐還是全天/.test(ev.unknownReason || "")) ev.unknownReason = null;
    const calc = calculateReview(next, options);
    return { events: next, calc, headline: reviewHeadline(calc) };
  }

  /* 與 LINE 原型事件欄位相容的 adapter（原型 makeEvent 可直接吃這些欄位）。 */
  function toPrototypeEvents(result) {
    const events = Array.isArray(result) ? result : result.events;
    return events.map(ev => ({
      id: ev.id, who: ev.who, when: ev.when, item: ev.item, category: ev.category,
      qtyMin: ev.qtyMin, qtyMax: ev.qtyMax, unit: ev.unit, basis: ev.basis, meals: ev.meals,
      kcalPerUnit: ev.kcalPerUnit, kcalMin: ev.kcalMin, kcalMax: ev.kcalMax,
      energyPerWeight: ev.energyPerWeight, gramsPerUnit: ev.gramsPerUnit,
      energyDesc: ev.energyDesc, rawText: ev.rawText, freq: ev.freq,
      eatenRatio: ev.eatenRatio, unknownReason: ev.unknownReason, distinct: ev.distinct,
      dupStatus: ev.dupStatus, dupResolvedWith: ev.dupResolvedWith,
      unknownFood: !!ev.unknownFood, undigested: !!ev.undigested,
      tense: ev.tense || "eaten", scope: ev.scope || "individual", allocation: ev.allocation || null
    }));
  }

  return {
    VERSION, parseFeedingText, calculateReview, reviewHeadline, fmtRange,
    eventKcal, sanityReason, detectDuplicates, dupScore,
    applyCorrection, resolveDuplicate, applyBasisAnswer,
    extractLabels, splitClauses, parseChineseNumber, toPrototypeEvents,
    buildQuestions, classifyTense, plannedClause, parseMeals, annotateEvent, finalNegationClause, detectPet, petCountIn, conjunctionScope, negatedPetNames,
    _internals: { extractMentions, extractQuantity, normalizeName, timeSlot }
  };
});
