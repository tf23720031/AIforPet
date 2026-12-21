/*
 * review_core.js — 《牠吃對了嗎？》V3.2 共用餵食解析核心
 * 零依賴，瀏覽器 + Node。包裝既有 FeedingParser（feeding_parser.js），
 * 新增 reviewInput / renderWeb / renderLine / 冪等確認 / petNutritionV2 相容讀取。
 * 核心不直接打 LINE 或 Gemini API；模型以依賴注入，預設離線。
 */
(function (root, factory) {
  "use strict";
  const parser = (typeof module === "object" && module.exports)
    ? require("./feeding_parser.js")
    : root.FeedingParser;
  const api = factory(parser);
  if (typeof module === "object" && module.exports) module.exports = api;
  if (root) root.FeedingReviewCore = api;
})(typeof globalThis !== "undefined" ? globalThis : this, function (P) {
  "use strict";
  const VERSION = "3.2.5"; // core v6 凍結前修正
  const MAX_LEN = 2000;

  function clone(x) { return JSON.parse(JSON.stringify(x)); }
  function hash(s) { let h = 5381; s = String(s); for (let i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) >>> 0; return h.toString(36); }

  /* 欄位對照：既有事件欄位 → V3.2 概念（adapter 補齊，不改原呼叫者）
   * id→穩定ID(內容雜湊) who→餵食者 when→時段 qtyMin/Max→上下限 unit→單位
   * basis/meals→每餐或全天/餐次 freq→每日或偶爾 eatenRatio→實吃比例
   * energyDesc/kcalPerUnit/energyPerWeight→熱量標示 evidence/rawText→原句位置
   * 新增 certainty: known|unknown|confirmed_none|zero，區分無從得知/確認沒有/份量為零 */
  function adaptEvent(ev, text) {
    const e = clone(ev);
    e.stableId = "ev_" + hash([e.item, e.who || "", e.when || "", e.qtyMin, e.qtyMax, e.unit, e.basis].join("|"));
    e.tense = e.tense || "eaten";
    // certainty 分離（core v5）：份量已知但缺熱量標示/杯重時熱量不可換算，
    // certainty 不得為 known；quantityKnown/kcalConvertible/missingFields 分列。
    if (P.annotateEvent) P.annotateEvent(e);
    e.certainty = e.tense === "negated" ? "confirmed_none"
      : e.tense === "planned" ? (e.kcalConvertible ? "planned" : "planned_unknown")
      : !e.kcalConvertible ? "unknown"
      : (e.qtyMax === 0 ? "zero" : "known");
    if (!e.evidence && e.rawText) {
      const i = String(text || e.rawText).indexOf(String(e.item).split(" ")[0]);
      e.evidence = i >= 0 ? { quote: e.item, start: i, end: i + String(e.item).length } : { quote: e.rawText, start: 0, end: String(e.rawText).length };
    }
    return e;
  }

  const FEED_HINT = /餵|吃|飼料|主食|乾糧|濕糧|零食|肉乾|肉條|潔牙|罐|克|kcal|大卡|杯|餐/;
  const SENSITIVE = /身分證|信用卡|密碼|token|secret|api[ _-]?key/i;

  function classify(text, parsed) {
    const t = String(text || "").trim();
    if (!t) return { status: "invalid", reasons: ["empty_input"] };
    if (t.length > MAX_LEN) return { status: "invalid", reasons: ["too_long"] };
    if (SENSITIVE.test(t)) return { status: "invalid", reasons: ["sensitive_content"] };
    if (!FEED_HINT.test(t) || (!parsed.events.length && !(parsed.confirmedNone || []).length))
      return { status: "out_of_scope", reasons: ["no_feeding_event"] };
    const c = parsed.calc;
    const sanity = (c.unknown || []).some(u => u.code === "sanity");
    if (sanity) return { status: "invalid", reasons: ["sanity_rejected"] };
    if ((c.pending || []).length || parsed.questions.some(q =>
        q.type === "basis_ambiguous" || q.type === "possible_duplicate" || q.type === "qty_unaccounted" ||
        q.type === "meals_unknown" || q.type === "allocation_unknown" || q.type === "model_conflict"))
      return { status: "needs_confirmation", reasons: ["pending_confirmation"] };
    if ((c.unknown || []).length) return { status: "partial", reasons: ["unknown_items_retained"] };
    const evs = parsed.events || [];
    // 只有確認沒有（最終否定覆蓋計畫等）：無正向事件，不可寫入
    if (!evs.some(e => e.certainty !== "confirmed_none" && e.tense !== "negated") &&
        ((parsed.confirmedNone || []).length || evs.length))
      return { status: "confirmed_none", reasons: ["confirmed_none_only"] };
    if (evs.some(e => e.tense === "planned") &&
        !evs.some(e => e.tense !== "planned" && e.certainty !== "confirmed_none"))
      return { status: "planned", reasons: ["planned_not_eaten"] };
    return { status: "ready", reasons: [] };
  }

  /* 路由（任務書第3節）：本地明確不呼叫LLM；資料不存在問人；
   * 原文有資料但指涉不清才考慮模型；敏感/非餵食/超長/共食分配不明不送模型。 */
  function decideRoute(text, parsed, cls, options) {
    const t = String(text || "");
    if (cls.status === "invalid" || cls.status === "out_of_scope") return { route: "local", escalate: false, why: "不送模型：" + cls.reasons.join(",") };
    if (cls.status === "planned") return { route: "local", escalate: false, why: "預計未餵，不計入已吃，不送模型" };
    if (cls.status === "confirmed_none") return { route: "local", escalate: false, why: "確認沒有餵食，不送模型" };
    if (/一起吃|一起餵|共食|共同吃|合吃|分著吃|分吃|共用|共享|同碗|兩隻|三隻|多隻/.test(t) && /不知道|不確定|不清楚|分配|誰吃多少|各吃多少/.test(t)) return { route: "local", escalate: false, why: "共食分配不明，問人，不送模型" };
    const undigested = undigestedClauses(t, parsed);
    if (cls.status === "ready" && !undigested.length) return { route: "local", escalate: false, why: "本地明確，不呼叫 LLM" };
    if (undigested.length) {
      return options && options.modelCall
        ? { route: "model", escalate: true, why: "有餵食子句未消化，語意指涉不清", undigested }
        : { route: "fallback", escalate: false, why: "有未消化子句但無模型，降級保留未知並追問", undigested };
    }
    return { route: "local", escalate: false, why: "缺資料屬資料不存在，問人或保留未知" };
  }
  function undigestedClauses(text, parsed) {
    const clauses = P.splitClauses ? P.splitClauses(text) : [];
    // 未知食物事件（詞彙表外攝食受詞）屬未消化子句：有模型時升級模型
    // 結構化候選，無模型時降級保留未知並追問，絕不猜重量/熱量。
    const fromUnknown = (parsed.events || []).filter(e => e.undigested || e.unknownFood)
      .map(e => (e.evidence && e.evidence.quote) || e.item);
    const fromClauses = clauses.filter(c => /餵|吃|給/.test(c.text) && /克|條|根|罐|杯|塊|片/.test(c.text) &&
      !parsed.events.some(e => c.text.includes(String(e.item).split(" ")[0])) &&
      // 省略子句事件（證據子句即本子句）已消化，不再列未消化
      !parsed.events.some(e => !e.unknownFood && e.evidence && e.evidence.start === c.start))
      .map(c => c.text);
    return Array.from(new Set(fromUnknown.concat(fromClauses)));
  }

  /* 模型候選驗證：只收事件候選，引述須回溯原文，型別/範圍/單位檢查，不採信心算 */
  function validateModelEvents(candidates, text) {
    const ok = [], rejected = [];
    for (const c of candidates || []) {
      const errs = [];
      if (!c || typeof c.item !== "string" || !c.item) errs.push("item_missing");
      if (!c.evidence || typeof c.evidence.quote !== "string" || !String(text).includes(c.evidence.quote)) errs.push("evidence_not_in_input");
      if (c.qtyMin != null && (typeof c.qtyMin !== "number" || c.qtyMin < 0 || c.qtyMin > 2000)) errs.push("qty_out_of_range");
      if (c.meals != null && ![1, 2, 3, 4].includes(c.meals)) errs.push("meals_invalid");
      if (c.unit && !["g", "克", "杯", "罐", "條", "根", "片", "塊", "包", "顆", "份", "碗", "個"].includes(c.unit)) errs.push("unit_invalid");
      (errs.length ? rejected : ok).push(errs.length ? { candidate: c, errs } : c);
    }
    return { ok, rejected };
  }



  /* 模型候選合併（core v4）：驗證原句證據/份量/單位標示後，才替換本地未知事件
   * 或新增本地漏項並重算；已知事件重複候選不重複加總，衝突不默默選一方，
   * 模型漏掉的本地未知保留。標示/份量必須能在原文找到，不採模型自報熱量。 */
  const NUM_RE = "-?(?:\\d[\\d,]*(?:\\.\\d+)?|[一二兩三四五六七八九十百千萬]+分之[一二兩三四五六七八九十百千萬]+|半|[零一二兩三四五六七八九十百千萬]+(?:點[零一二兩三四五六七八九]+)?)";
  function normUnit(u) {
    if (u === "克" || u === "公克") return "g";
    if (u === "公斤") return "kg";
    return u || null;
  }
  function normItem(x) { return String(x || "").replace(/[\s　的了給餵吃測試小]/g, "").toLowerCase(); }
  function qtyTokens(quote) {
    const labels = P.extractLabels(quote);
    const re = new RegExp("(半|" + NUM_RE + ")\\s*(小)?\\s*(克|公克|g|kg|公斤|杯|罐|條|根|片|塊|包|顆|粒|份|碗|個)", "gi");
    const out = []; let m;
    while ((m = re.exec(quote)) !== null) {
      if (labels.some(l => m.index >= l.start && m.index < l.end)) continue;
      const q = P.parseChineseNumber(m[1]);
      if (q != null) out.push({ qty: q, unit: normUnit(m[3]), raw: m[0] });
    }
    return out;
  }
  function deriveLabel(cand, quote, text, unit) {
    let labels = P.extractLabels(quote);
    if (!labels.length && cand.label &&
        String(text).replace(/\s+/g, "").includes(String(cand.label).replace(/\s+/g, "")))
      labels = P.extractLabels(String(cand.label));
    if (!labels.length) {
      const qi = String(text).indexOf(quote);
      if (qi >= 0) labels = P.extractLabels(text).filter(l =>
        l.start >= qi && l.start < qi + quote.length);
    }
    for (const l of labels) {
      if (l.kind === "density" && (unit === "g" || unit === "kg" || Number(cand.grams) > 0 ||
          Number(cand.gramsPerUnit) > 0))
        return { kcalPerUnit: l.kcalPerGram, kcalMin: null, kcalMax: null,
          energyPerWeight: true, desc: l.desc };
      if (l.kind === "unit" && l.unit === unit)
        return { kcalPerUnit: l.kcalPerUnit, kcalMin: null, kcalMax: null,
          energyPerWeight: false, desc: l.desc };
      if (l.kind === "unit_range" && (!l.unit || l.unit === unit))
        return { kcalPerUnit: null, kcalMin: l.kcalMin, kcalMax: l.kcalMax,
          energyPerWeight: false, desc: l.desc };
      if (l.kind === "bare")
        return { kcalPerUnit: l.kcalPerUnit, kcalMin: null, kcalMax: null,
          energyPerWeight: false, desc: l.desc };
    }
    return null;
  }
  function mergeModelCandidates(eventsIn, text, candidates, options) {
    options = options || {};
    const t = String(text || "");
    const events = clone(eventsIn || []);
    const adopted = [], rejected = [], conflicts = [], duplicates = [], retained = [];
    const seenCand = new Set();
    const candItems = [];
    for (const cand of candidates || []) {
      const item = cand && cand.item;
      const quote = (cand && cand.evidence && cand.evidence.quote) || (cand && cand.raw) || "";
      const qtyMin = cand && cand.qtyMin != null ? cand.qtyMin : (cand ? cand.qmin : null);
      const qtyMax = cand && cand.qtyMax != null ? cand.qtyMax : (cand ? cand.qmax : null);
      const unit = normUnit(cand && cand.unit);
      if (item) candItems.push(item);
      const key = [item, qtyMin, qtyMax, unit, quote].join("|");
      if (seenCand.has(key)) { duplicates.push({ item, reason: "duplicate_candidate" }); continue; }
      seenCand.add(key);
      const errs = [];
      if (!item || typeof item !== "string") errs.push("item_missing");
      if (!quote || !t.includes(quote)) errs.push("evidence_not_in_input");
      else if (item && !quote.includes(item)) errs.push("item_not_in_evidence");
      if (qtyMin != null && (typeof qtyMin !== "number" || qtyMin < 0 || qtyMin > 2000)) errs.push("qty_out_of_range");
      if (unit && !["g", "kg", "杯", "罐", "條", "根", "片", "塊", "包", "顆", "粒", "份", "碗", "個"].includes(unit)) errs.push("unit_invalid");
      if (errs.length) { rejected.push({ item: item || null, errs }); continue; }

      const qi = t.indexOf(quote);
      const matches = events.filter(e => {
        const a = normItem(e.item), b = normItem(item);
        return a && b && (a === b || a.includes(b) || b.includes(a));
      });
      const local = matches.find(e => e.evidence && qi >= 0 &&
          qi < e.evidence.end && (qi + quote.length) > e.evidence.start) ||
        matches.find(e => e.certainty === "unknown" || e.certainty === "planned_unknown" || e.unknownReason) ||
        matches[0] || null;

      if (qtyMin == null) {
        // 份量未知候選（如 T3 蛋糕）：不採納為已知，本地未知保留；本地漏項則補未知事件
        if (local) retained.push({ item, reason: "qty_unknown_retained_local" });
        else {
          const ev = { id: "ev_model_" + hash(item + quote), stableId: "ev_model_" + hash(item + quote),
            who: "我", when: "不確定", item, category: cand.cat || cand.category || "treat",
            qtyMin: null, qtyMax: null, unit: unit || "份", basis: "daily", meals: 1,
            kcalPerUnit: null, kcalMin: null, kcalMax: null, energyPerWeight: false,
            gramsPerUnit: null, energyDesc: "無包裝標示", rawText: t, freq: "daily",
            eatenRatio: 1, tense: P.classifyTense(quote), scope: "individual", allocation: null,
            unknownReason: "未知食物事件：份量與熱量不明，不猜重、不估算",
            unknownFood: true, undigested: true, certainty: "unknown", source: "model_merged",
            evidence: { quote, start: qi, end: qi + quote.length }, ambiguities: [] };
          events.push(ev);
          adopted.push({ item, action: "adopted_unknown" });
        }
        continue;
      }
      // 份量證據：候選份量+單位必須在引述中出現（半塊=0.5塊）
      const tokens = qtyTokens(quote);
      const qtyOk = tokens.some(tok => Math.abs(tok.qty - qtyMin) < 0.001 &&
        (!unit || tok.unit === unit));
      if (!qtyOk) {
        if (local && local.qtyMin != null && Math.abs(local.qtyMin - qtyMin) > 0.001)
          conflicts.push({ item, localQty: local.qtyMin, modelQty: qtyMin,
            reason: "qty_conflict_with_evidence", action: "呈現疑點供確認，不默默選一方" });
        rejected.push({ item, errs: ["qty_not_in_evidence"] });
        continue;
      }
      const label = deriveLabel(cand, quote, t, unit);
      if (!label) { rejected.push({ item, errs: ["label_not_in_evidence"] }); continue; }
      // 模型自報標示與原文標示不一致（如原文每塊60、模型報每塊80）：衝突呈現，不採納
      if (cand.label) {
        const claimed = deriveLabel({ label: cand.label }, String(cand.label), String(cand.label), unit);
        const mismatch = claimed && ((claimed.kcalPerUnit != null && label.kcalPerUnit != null &&
            Math.abs(claimed.kcalPerUnit - label.kcalPerUnit) > 0.01) ||
          (claimed.energyPerWeight !== label.energyPerWeight));
        if (mismatch) {
          conflicts.push({ item, localKcal: label.kcalPerUnit, modelLabel: cand.label,
            reason: "label_conflict_with_evidence", action: "呈現疑點供確認，不默默選一方" });
          rejected.push({ item, errs: ["label_conflict_with_evidence"] });
          continue;
        }
      }
      if (cand.kcalPerUnit != null && label.kcalPerUnit != null &&
          Math.abs(Number(cand.kcalPerUnit) - label.kcalPerUnit) > 0.01) {
        conflicts.push({ item, localKcal: label.kcalPerUnit, modelKcal: cand.kcalPerUnit,
          reason: "label_conflict", action: "呈現疑點供確認，不默默選一方" });
        rejected.push({ item, errs: ["label_conflict"] });
        continue;
      }
      const basis = cand.basis || (local && local.basis) || "daily";
      let meals = 1;
      if (basis === "per_meal") {
        meals = cand.meals != null ? cand.meals : P.parseMeals(t);
        const textMeals = P.parseMeals(t);
        if (!meals || (textMeals != null && meals !== textMeals)) {
          rejected.push({ item, errs: ["meals_not_in_evidence"] }); continue;
        }
      }
      const tense = P.classifyTense(quote);
      const fields = {
        qtyMin, qtyMax: qtyMax == null ? qtyMin : qtyMax, unit: unit || (local && local.unit) || "份",
        basis, meals, tense,
        kcalPerUnit: label.kcalPerUnit, kcalMin: label.kcalMin, kcalMax: label.kcalMax,
        energyPerWeight: label.energyPerWeight,
        gramsPerUnit: Number(cand.gramsPerUnit || cand.grams) > 0
          ? Number(cand.gramsPerUnit || cand.grams) : (local ? local.gramsPerUnit : null),
        energyDesc: "包裝標示 " + label.desc,
        unknownReason: null, unknownFood: false, undigested: false,
        certainty: tense === "planned" ? "planned" : "known", source: "model_merged",
        modelEvidence: { quote, start: qi, end: qi + quote.length }
      };
      if (local && !local.unknownReason && local.qtyMin != null &&
          (local.kcalPerUnit != null || local.kcalMin != null)) {
        const sameQty = Math.abs(local.qtyMin - qtyMin) < 0.001 && normUnit(local.unit) === fields.unit;
        const sameKcal = label.kcalPerUnit == null || local.kcalPerUnit == null ||
          Math.abs(local.kcalPerUnit - label.kcalPerUnit) < 0.01;
        if (sameQty && sameKcal && (local.tense || "eaten") === tense) {
          duplicates.push({ item, reason: "already_counted_local" });
        } else {
          conflicts.push({ item, localQty: local.qtyMin, modelQty: qtyMin,
            reason: "known_event_conflict", action: "呈現疑點供確認，不默默選一方" });
        }
        continue;
      }
      if (local) {
        Object.assign(local, fields);
        adopted.push({ item, action: "replaced_unknown", tense });
      } else {
        const ev = Object.assign({
          id: "ev_model_" + hash(item + quote), stableId: "ev_model_" + hash(item + quote),
          who: cand.who && t.includes(cand.who) ? cand.who : "我",
          when: cand.when || "不確定", item,
          category: cand.cat || cand.category || "treat",
          rawText: t, freq: cand.freq || "daily", eatenRatio: 1,
          scope: "individual", allocation: null, distinct: false,
          dupStatus: "none", dupResolvedWith: [],
          evidence: { quote, start: qi, end: qi + quote.length }, ambiguities: []
        }, fields);
        events.push(ev);
        adopted.push({ item, action: "adopted_new", tense });
      }
    }
    if (P.annotateEvent) events.forEach(e => P.annotateEvent(e, options));
    const calc = P.calculateReview(events, options);
    const questions = P.buildQuestions(events, calc, options);
    for (const cf of conflicts)
      questions.push({ type: "model_conflict", item: cf.item,
        question: `「${cf.item}」本地與模型抽取不一致（${cf.reason}），請確認原文份量/標示，未自動選一方。` });
    const missed = calc.unknown
      .filter(u => !candItems.some(ci => normItem(ci) === normItem(u.ev.item) ||
        normItem(u.ev.item).includes(normItem(ci))))
      .map(u => ({ item: u.ev.item, reason: "model_omitted_local_unknown" }));
    return { events, calc, questions, adopted, rejected, conflicts, duplicates, retained, missed,
      remainingUnknown: calc.unknown.map(u => ({ item: u.ev.item, reason: u.reason })) };
  }

  /* ready 前檢查（V3.2 v3）：個體歸屬、事件重複、數量證據。
   * 三題都在本地直接結案，僅加 Gemini fallback 無法處理，必須在 ready 前攔截。 */
  const DEFAULT_MEMBERS = ["媽媽","爸爸","阿嬤","阿公","奶奶","爺爺","哥哥","姐姐","姊姊","弟弟","妹妹","我"];
  const DEFAULT_PETS = ["小寶","咪咪"];
  function readyGate(text, parsed, events, options) {
    const t = String(text || "");
    const extraQuestions = [], warnings = [];
    let statusOverride = null, headlineOverride = null;
    const calc = parsed.calc;
    // 1) 個體歸屬：多寵共食分配不明 → 可列全體合計，禁止推定單隻/平分，未確認不得入帳
    const pets = (options && options.pets) || DEFAULT_PETS;
    const petHits = pets.filter(n => t.includes(n));
    const multiPet = /(兩隻|三隻|四隻|多隻|兩隻貓|兩隻狗|兩隻毛孩|兩貓|兩狗)/.test(t) || petHits.length >= 2;
    const shared = /一起吃|一起餵|共食|共同吃|合吃|分著吃|分吃|共用|共享|合用|同碗|共用一碗|分一罐|分一碗|分一包|一起.*吃/.test(t);
    const allocUnknown = /(誰吃多少|各吃多少|分配不明|分配不清楚|分配不明確|不清楚[^。；]*分配|不知道[^。；]*分配|不確定[^。；]*分配|不清楚誰吃|不知道誰吃)/.test(t) &&
      !/(^|[^不])知道(誰|各)吃多少/.test(t) && !/(^|[^不])分配清楚/.test(t);
    const hasGroupCalc = !!(calc.groupTotal && calc.groupCounted && calc.groupCounted.length);
    if ((multiPet && shared && allocUnknown) || hasGroupCalc) {
      for (const e of events)
        if (e.tense !== "planned" && e.certainty !== "confirmed_none" &&
            (e.certainty === "known" || /多寵共食|分配不明/.test(e.unknownReason || ""))) {
          e.scope = "group"; e.allocation = "unknown";
          if (e.certainty === "known") e.certainty = "unknown";
          e.missingFields = Array.from(new Set((e.missingFields || []).concat("allocation")));
          e.completeness = "partial";
        }
      calc.scope = "group";
      // 整碗全體合計：parser 已算 groupTotal 時用之，否則用已計入合計；個別仍未知
      if (!hasGroupCalc && calc.counted && calc.counted.length)
        calc.groupTotal = { min: calc.min, max: calc.max };
      calc.perPet = null; // 禁止推定單隻份量或平均分配
      calc.individualUnknown = true;
      statusOverride = "needs_confirmation";
      headlineOverride = calc.groupTotal
        ? `全體合計 ${calc.groupTotal.min === calc.groupTotal.max ? calc.groupTotal.min : calc.groupTotal.min + "–" + calc.groupTotal.max} kcal（多寵共食，分配不明，未推定單隻份量）`
        : "多寵共食分配不明，且份量基準待確認，未推定單隻份量"; // 無可換算項目不顯示0
      extraQuestions.push({ type: "allocation_unknown",
        question: "每隻各吃了多少？確認個別份量前不入帳，也不會平均分配。",
        options: ["我知道個別份量", "還不確定"] });
      warnings.push("共食分配不明：僅列全體合計，未確認不得入帳");
    }
    // 2) 事件重複：兩位家人都回報同一品項、是否同一份不明 → 待確認，不自動合併
    const members = ((options && options.members) || DEFAULT_MEMBERS).filter(m => t.includes(m));
    const bothReport = /(都說|都餵了|都給了|各說|分別說|兩個人都|兩位都)/.test(t);
    const sameUnknown = /不知道[^。；，]*?同一|是否同一|是不是同一|不確定[^。；，]*?同一|同一(條|份|根|塊)嗎/.test(t);
    const distinctStated = /不同(條|份|根|塊)|明示不同|確定不是同一|明說不是同一/.test(t); // 「是不是同一」是疑問不是明示不同
    if (members.length >= 2 && bothReport && sameUnknown && !distinctStated && !(calc.pending || []).length) {
      const target = events.find(e => e.category === "treat" && e.certainty === "known" && e.tense !== "planned") ||
                     events.find(e => e.certainty === "known" && e.tense !== "planned");
      if (target) {
        const counted = (calc.counted || []).find(x => x.ev.id === target.id);
        const per = counted ? counted.kcal : { min: 0, max: 0 };
        target.who = members[0];
        const cloneEv = clone(target);
        cloneEv.id = target.id + "_report2";
        cloneEv.stableId = target.stableId + "_report2";
        cloneEv.who = members[1];
        cloneEv.dupStatus = "pending_confirmation";
        cloneEv.reportOf = target.id;
        target.dupStatus = "pending_confirmation";
        events.push(cloneEv);
        calc.pending = [{ aId: target.id, bId: cloneEv.id, a: target, b: cloneEv,
          reasons: ["兩位家人都回報同一品項", "是否同一份不明"],
          ifSame: { min: calc.min, max: calc.max },
          ifDiff: { min: calc.min + per.min, max: calc.max + per.max } }];
        statusOverride = "needs_confirmation";
        headlineOverride = `待確認是否重複：若是同一份 ${calc.min} kcal；若是不同份 ${calc.min + per.min} kcal`;
        extraQuestions.push({ type: "possible_duplicate", eventIds: [target.id, cloneEv.id],
          question: `「${target.item}」${members[0]}和${members[1]}都說餵了，是同一份還是不同份？`,
          options: ["同一份", "不同份", "還不確定"],
          ifSame: calc.pending[0].ifSame, ifDiff: calc.pending[0].ifDiff });
        warnings.push("雙人回報同一品項，未自動合併，待確認");
      }
    }
    return { statusOverride, headlineOverride, extraQuestions, warnings };
  }

  function reviewInput(text, options) {
    options = options || {};
    const t = String(text == null ? "" : text);
    const parsed = P.parseFeedingText(t, options);
    let events = parsed.events.map(e => adaptEvent(e, t));
    // 確認沒有：否定作用範圍由 parser 判定（同子句被否定品項），
    // 每個被否定品項各建一筆 confirmed_none（不計入、不當未知、不重複）。
    for (const c of parsed.confirmedNone || []) {
      if (events.some(e => e.certainty === "confirmed_none" && e.item === c.item)) continue;
      if (events.some(e => e.tense === "planned" && e.item.trim() === String(c.item).trim())) continue;
      events.push({ stableId: "ev_none_" + hash(c.item), item: c.item, category: c.category,
        certainty: "confirmed_none", tense: "negated", qtyMin: 0, qtyMax: 0, unit: "份", basis: "daily",
        meals: 1, freq: "daily", eatenRatio: 1, evidence: c.evidence, rawText: t });
    }
    // 舊 parser 相容 fallback：無 confirmedNone 資訊時才用零食否定片語補一筆。
    if (!(parsed.confirmedNone || []).length &&
        /(不吃零食|沒有零食(?!包裝|標示)|零食沒有(?!包裝|標示)|沒給零食|不給零食|零食沒給|沒吃零食)/.test(t) &&
        !events.some(e => e.category === "treat" && e.certainty === "known")) {
      events.push({ stableId: "ev_none_treat", item: "零食", category: "treat", certainty: "confirmed_none",
        tense: "negated", qtyMin: 0, qtyMax: 0, unit: "份", basis: "daily", meals: 1, freq: "daily", eatenRatio: 1,
        evidence: { quote: "零食", start: t.indexOf("零食"), end: t.indexOf("零食") + 2 }, rawText: t });
    }
    let calc = parsed.calc;
    let questions = parsed.questions;
    const cls0 = classify(t, parsed);
    const routing = decideRoute(t, parsed, cls0, options);
    const warnings = [];
    let model = null;
    if (routing.escalate && options.modelCall) {
      try {
        const cand = options.modelCall(t, { undigested: routing.undigested });
        const merged = mergeModelCandidates(events, t, cand && cand.events, options);
        events = merged.events; calc = merged.calc; questions = merged.questions;
        model = { candidates: (cand && cand.events) || [], adopted: merged.adopted,
          rejected: merged.rejected, conflicts: merged.conflicts, duplicates: merged.duplicates,
          retained: merged.retained, missed: merged.missed,
          remainingUnknown: merged.remainingUnknown };
        if (model.conflicts.length) warnings.push("本地與模型衝突，需確認");
        if (model.missed.length) warnings.push("模型漏項，本地未知保留：" + model.missed.map(m => m.item).join("、"));
      } catch (err) {
        // 斷線/429/503/超時/JSON無效：可解釋降級，不無限重試
        model = { error: String(err && err.message || err), degraded: true };
        warnings.push("模型不可用（" + model.error + "），已降級為本地結果，未重試");
        routing.route = "fallback";
      }
    }
    const cls = classify(t, { events, calc, questions, confirmedNone: parsed.confirmedNone });
    const gate = readyGate(t, { calc }, events, options);
    if (gate.statusOverride) { cls.status = gate.statusOverride; cls.reasons = cls.reasons.concat("ready_gate"); }
    warnings.push(...gate.warnings);
    if (routing.undigested && routing.undigested.length && !(model && model.adopted && model.adopted.length))
      warnings.push("有餵食子句未消化：" + routing.undigested.join("；"));
    const noData = !events.some(e => e.certainty === "known");
    // 追問去重：共食分配只問一次（parser 與 ready gate 不重複）
    const dedupedQuestions = [];
    for (const q of questions.concat(gate.extraQuestions)) {
      if (q.type === "allocation_unknown" &&
          dedupedQuestions.some(x => x.type === "allocation_unknown")) continue;
      dedupedQuestions.push(q);
    }
    const sameMealEv = events.find(e => e.sameMealUnknown);
    const headline = gate.headlineOverride ||
      (cls.status === "confirmed_none" ? "確認沒有餵食（未計入任何熱量）"
        : sameMealEv && !(calc.pending || []).length
          ? `已知小計 ${calc.min === calc.max ? calc.min : calc.min + "–" + calc.max} kcal，待確認是否同一次餵食（未假定第二位餵食者份量）`
          : (model && !model.error ? P.reviewHeadline(calc)
            : (noData && cls.status === "out_of_scope"
              ? "無法估算總量（沒有可換算的項目）" : parsed.headline)));
    return {
      version: VERSION, status: cls.status, route: routing.route, routeWhy: routing.why,
      events, questions: dedupedQuestions, calc,
      unknownItems: calc.unknownItems || [],
      planned: events.filter(e => e.tense === "planned"),
      groupTotal: calc.groupTotal || null,
      perPet: calc.perPet === undefined ? null : calc.perPet,
      canWrite: cls.status === "ready",
      // ready 只表示可進入確認卡，不等同使用者同意；確認卡按下確認後才寫入
      confirmationRequired: true,
      readyIsNotConsent: true,
      writePolicy: "confirmation_card_only",
      headline,
      ambiguities: parsed.ambiguities, scenario: parsed.scenario,
      warnings, model,
      audit: { inputHash: hash(t), reasons: cls.reasons, undigested: routing.undigested || [],
        triggerReason: routing.why,
        note: "跨訊息追問無可靠狀態儲存時，要求完整更正同一則重送；ready 不等同使用者同意，確認卡按下確認後才寫入；預計不計入已吃，試算不自動寫入" }
    };
  }

  /* 冪等確認：同一確認重送不重複入帳。無持久儲存時以確認鍵集合（呼叫端保存）達成，
   * 限制：程序重啟後集合遺失，需呼叫端持久化 appliedKeys。 */
  function idempotent(appliedKeys, key, fn) {
    const keys = appliedKeys || [];
    if (keys.includes(key)) return { duplicate: true, appliedKeys: keys, result: null };
    return { duplicate: false, appliedKeys: keys.concat(key), result: fn() };
  }
  function applyCorrection(events, text, options) {
    options = options || {};
    const key = "corr_" + hash(text + "|" + events.map(e => e.stableId || e.id).join(","));
    const r = idempotent(options.appliedKeys, key, () => P.applyCorrection(events, text, options));
    if (r.duplicate) return { duplicate: true, events, appliedKeys: r.appliedKeys, audit: { note: "同一更正重送，未重複入帳" } };
    if (!r.result) return null;
    return Object.assign({}, r.result, { appliedKeys: r.appliedKeys, idempotencyKey: key });
  }
  function resolveDuplicate(events, aId, bId, same, options) {
    options = options || {};
    const key = "dup_" + hash([aId, bId, same].join("|"));
    const r = idempotent(options.appliedKeys, key, () => P.resolveDuplicate(events, aId, bId, same, options));
    if (r.duplicate) return { duplicate: true, events, appliedKeys: r.appliedKeys };
    if (!r.result) return null;
    return Object.assign({}, r.result, { appliedKeys: r.appliedKeys, idempotencyKey: key,
      audit: { resolved: same ? "同一份" : "不同份", evidenceRetained: true } });
  }
  function applyBasisAnswer(events, eventId, answer, meals, options) {
    options = options || {};
    const key = "basis_" + hash([eventId, answer, meals || ""].join("|"));
    const r = idempotent(options.appliedKeys, key, () => P.applyBasisAnswer(events, eventId, answer, meals, options));
    if (r.duplicate) return { duplicate: true, events, appliedKeys: r.appliedKeys };
    if (!r.result) return null;
    return Object.assign({}, r.result, { appliedKeys: r.appliedKeys, idempotencyKey: key });
  }

  /* petNutritionV2 相容讀取：只讀不覆寫，測試用隔離資料 */
  function readPetNutritionV2(storage) {
    try {
      const raw = storage && storage.getItem ? storage.getItem("petNutritionV2") : null;
      if (!raw) return { found: false, data: null };
      return { found: true, data: JSON.parse(raw), note: "唯讀相容，不覆寫既有紀錄" };
    } catch (e) { return { found: false, data: null, error: String(e.message || e) }; }
  }

  function fmtCalc(r) {
    const c = r.calc || {};
    if (c.pending && c.pending.length) return c.pending.map(p => `同一份 ${p.ifSame}／不同份 ${p.ifDiff} kcal`).join("；");
    return r.headline;
  }
  function renderWeb(result) {
    const c = result.calc || {};
    return { type: "web", status: result.status, headline: result.headline, calcText: fmtCalc(result),
      canWrite: result.canWrite,
      confirmationRequired: true, readyIsNotConsent: true,
      writePolicy: "confirmation_card_only",
      unknownItems: result.unknownItems || (c.unknownItems || []),
      calcMin: c.min, calcMax: c.max,
      plannedMin: c.plannedMin || 0, plannedMax: c.plannedMax || 0,
      groupTotal: c.groupTotal || null, perPet: c.perPet === undefined ? null : c.perPet,
      events: result.events.map(e => ({ item: e.item, who: e.who || null, certainty: e.certainty,
        tense: e.tense || "eaten", scope: e.scope || "individual", allocation: e.allocation || null,
        quantityKnown: e.quantityKnown, kcalConvertible: e.kcalConvertible,
        missingFields: e.missingFields || [], completeness: e.completeness || null,
        qty: e.qtyMin === e.qtyMax ? e.qtyMin : [e.qtyMin, e.qtyMax], unit: e.unit, evidence: e.evidence })),
      planned: (result.planned || []).map(e => ({ item: e.item, qty: e.qtyMin, unit: e.unit })),
      questions: result.questions, warnings: result.warnings,
      disclaimer: "僅供輔助參考，不能取代獸醫師" };
  }
  function renderLine(result) {
    const lines = [result.headline];
    const c = result.calc || {};
    for (const e of result.events) {
      if (e.certainty === "confirmed_none") lines.push(`・${e.item}：確認沒有`);
      else if (e.scope === "group" && c.groupTotal) {
        lines.push(`・${e.item}（整碗）：全體合計 ${c.groupTotal.min === c.groupTotal.max ? c.groupTotal.min : c.groupTotal.min + "–" + c.groupTotal.max} kcal`);
        lines.push(`・${e.item}（個別）：未知，未計入個別合計（不平分）`);
      }
      else if (e.tense === "planned") lines.push(`・預計：${e.item} ${e.qtyMin === e.qtyMax ? e.qtyMin : e.qtyMin + "–" + e.qtyMax} ${e.unit}（未計入已吃）${e.who ? "（" + e.who + "）" : ""}`);
      else if (e.certainty === "unknown") lines.push(`・${e.item}：未計入（${e.unknownReason || e.missingReason || "資料不足"}${e.quantityKnown && !e.kcalConvertible ? "；份量已知、熱量不可換算" : ""}）`);
      else lines.push(`・${e.item} ${e.qtyMin === e.qtyMax ? e.qtyMin : e.qtyMin + "–" + e.qtyMax} ${e.unit}${e.who ? "（" + e.who + "）" : ""}`);
    }
    for (const q of result.questions) lines.push("？ " + q.question);
    for (const w of result.warnings) lines.push("注意：" + w);
    lines.push("寫入需經確認卡：ready 只是可確認狀態，不等同已同意；按下確認後才寫入。");
    lines.push("僅供輔助參考，不能取代獸醫師");
    return lines.join("\n");
  }

  return { VERSION, parseFeedingText: P.parseFeedingText, reviewInput, renderWeb, renderLine,
    applyCorrection, resolveDuplicate, applyBasisAnswer, readPetNutritionV2,
    validateModelEvents, mergeModelCandidates, adaptEvent, _parser: P };
});
