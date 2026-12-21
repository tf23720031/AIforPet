"use strict";
/* V6 修正驗收：36 題已開卷合成回歸集（不得宣稱獨立準確率）、七題真實抽取
 * 正式路由+強制重播+隔離合併、最小對照變體、冪等/換序、Web/LINE 一致。
 * 失敗非零退出；結果寫 results/core_patch.json 與 results/failures.md。 */
const fs = require("fs"), path = require("path");
const C = require("../review_core.js");
const data = require("./data36.json");
const variants = require("./variants_expected.json");
let pass = 0, fail = 0; const rows = [], failures = [];
function check(name, cond, detail) {
  rows.push({ name, pass: !!cond, detail: String(detail || "") });
  console.log((cond ? "PASS " : "FAIL ") + name + (cond ? "" : " :: " + detail));
  if (cond) pass++; else { fail++; failures.push({ name, detail: String(detail || "") }); }
}
const near = (a, b) => a != null && b != null && Math.abs(a - b) < 0.01;
const asCand = evs => (evs || []).map(a => Object.assign({}, a,
  { qtyMin: a.qmin, qtyMax: a.qmax, evidence: { quote: a.raw } }));

function score36(r, exp) {
  const reasons = [];
  if (exp.known != null) {
    if (r.calc.pending && r.calc.pending.length) {
      const p = r.calc.pending[0];
      if (!(near(p.ifSame.min, exp.known) || near(p.ifSame.min, exp.known + 20))) reasons.push("pending_ifSame");
    } else if (!near(r.calc.min, exp.known)) reasons.push(`known ${r.calc.min}!=${exp.known}`);
  }
  if (exp.group != null && !(r.calc.groupTotal && near(r.calc.groupTotal.min, exp.group)))
    reasons.push(`group ${r.calc.groupTotal && r.calc.groupTotal.min}!=${exp.group}`);
  const expUnknown = exp.unknownItems.filter(u => !/同一|重複/.test(u)).length;
  if (r.calc.unknown.length !== expUnknown)
    reasons.push(`unknownCount ${r.calc.unknown.length}!=${expUnknown} [${r.calc.unknown.map(u => u.ev.item)}]`);
  if (r.canWrite !== exp.canWrite) reasons.push(`canWrite ${r.canWrite}!=${exp.canWrite}`);
  const statusOk = exp.status === "out_of_scope"
    ? ["out_of_scope", "planned", "confirmed_none"].includes(r.status)
    : r.status === exp.status;
  if (!statusOk) reasons.push(`status ${r.status}!=${exp.status}`);
  return reasons;
}

/* ---- 36 題：正式路由（有抽取紀錄才注入；新增路由無紀錄標待線上測試） ---- */
const metrics = { newCorrect: [], regressed: [], stillWrong: [], erroneousWritable: [],
  missedTrigger: [], unnecessaryCall: [], modelNoDataPendingOnline: [],
  formatRejected: [], duplicateEvents: [], kcalDiff: [] };
const detail36 = [];
for (const row of data.rows) {
  const probe = C.reviewInput(row.text);
  let formal = probe, modelCalls = 0, pendingOnline = false;
  if (probe.route === "fallback" && row.extract) {
    formal = C.reviewInput(row.text, { modelCall: () => { modelCalls++; return { events: asCand(row.extract) }; } });
  } else if (probe.route === "fallback" && !row.extract) {
    pendingOnline = true; metrics.modelNoDataPendingOnline.push(row.n);
  }
  const reasons = score36(formal, row.expected);
  const ok = reasons.length === 0;
  if (ok && !row.oldHybridPass) metrics.newCorrect.push(row.n);
  if (!ok && row.oldHybridPass) metrics.regressed.push(row.n);
  if (!ok && !row.oldHybridPass) metrics.stillWrong.push(row.n);
  if (!ok && formal.canWrite) metrics.erroneousWritable.push(row.n);
  if (!ok && formal.route === "local") metrics.missedTrigger.push(row.n);
  if (modelCalls && score36(probe, row.expected).length === 0) metrics.unnecessaryCall.push(row.n);
  if (row.expected.known != null && !near(formal.calc.min, row.expected.known) &&
      !(formal.calc.pending || []).length)
    metrics.kcalDiff.push({ n: row.n, diff: formal.calc.min - row.expected.known });
  const evKeys = formal.events.map(e => [e.item, e.qtyMin, e.unit, e.evidence && e.evidence.start].join("|"));
  if (new Set(evKeys).size !== evKeys.length && !(formal.calc.pending || []).length)
    metrics.duplicateEvents.push(row.n);
  detail36.push({ n: row.n, pass: ok, reasons, status: formal.status, route: formal.route,
    routeCategory: formal.routeCategory, modelCalls, pendingOnline,
    known: formal.calc.min, group: formal.calc.groupTotal ? formal.calc.groupTotal.min : null,
    unknown: formal.calc.unknown.map(u => u.ev.item), canWrite: formal.canWrite,
    headline: formal.headline, oldLocalPass: row.oldLocalPass, oldHybridPass: row.oldHybridPass });
  check(`36題 #${row.n} 正式路由`, ok, reasons.join("; ") + " " + formal.headline);
}
check("36題 新增正確>0且零退步", metrics.newCorrect.length > 0 && metrics.regressed.length === 0,
  JSON.stringify(metrics));
check("36題 零錯誤可寫", metrics.erroneousWritable.length === 0, JSON.stringify(metrics.erroneousWritable));

/* ---- 七題：強制重播（舊候選注入新版本地事件） ---- */
const seven = {};
for (const n of [5, 6, 15, 22, 29, 30, 36]) {
  const row = data.rows[n - 1];
  const local = C.reviewInput(row.text);
  const merged = C.mergeModelCandidates(local.events, row.text, asCand(row.extract));
  seven[n] = { formalRoute: local.route, formalCategory: local.routeCategory,
    localKnown: local.calc.min, forcedKnown: merged.calc.min,
    forcedUnknown: merged.calc.unknown.map(u => u.ev.item),
    adopted: merged.adopted, rejected: merged.rejected, duplicates: merged.duplicates,
    removedFragments: merged.removedFragments, audit: merged.audit };
  metrics.formatRejected.push(...merged.rejected.map(r => ({ n, item: r.item, errs: r.errs })));
}
check("七題 #5 半罐45不退步", near(seven[5].forcedKnown, 45) && seven[5].forcedUnknown.length === 0, JSON.stringify(seven[5]));
check("七題 #6 還沒吃零誤計", near(seven[6].forcedKnown, 0), JSON.stringify(seven[6]));
check("七題 #15 不默認20（合計30）", near(seven[15].forcedKnown, 30), JSON.stringify(seven[15]));
check("七題 #22 各45全體90", near(seven[22].forcedKnown, 90), JSON.stringify(seven[22]));
check("七題 #29 單一未知濕糧+已知90", near(seven[29].forcedKnown, 90) && seven[29].forcedUnknown.length === 1, JSON.stringify(seven[29]));
check("七題 #30 130無殘留未知", near(seven[30].forcedKnown, 130) && seven[30].forcedUnknown.length === 0, JSON.stringify(seven[30]));
check("七題 #36 已知120不誤報150+羊奶未知", near(seven[36].forcedKnown, 120) && seven[36].forcedUnknown.length === 1, JSON.stringify(seven[36]));

/* ---- 七題隔離合併：拿掉本地已解事件，證明合併本身（非本地掩蓋） ---- */
function isolated(n, keep) {
  const row = data.rows[n - 1];
  const local = C.reviewInput(row.text);
  return C.mergeModelCandidates(local.events.filter(keep), row.text, asCand(row.extract));
}
let m = isolated(5, () => false);
check("隔離 #5 候選補半罐45", near(m.calc.min, 45) && m.adopted.length === 1, JSON.stringify(m.adopted) + m.calc.min);
m = isolated(6, () => false);
check("隔離 #6 候選只能planned已吃0", near(m.calc.min, 0) && near(m.calc.plannedMin, 45), m.calc.min + "/" + m.calc.plannedMin);
m = isolated(15, (e, i) => i === 0);
check("隔離 #15 單一先行詞繼承合計30", near(m.calc.min, 30) &&
  m.adopted.some(a => a.action === "adopted_antecedent_inherited" && a.evidenceSpans.length === 2),
  JSON.stringify(m.adopted) + m.calc.min);
m = isolated(22, () => false);
check("隔離 #22 餐數降級+各吃90", near(m.calc.min, 90) &&
  m.events.some(e => e.scope === "each" && e.petCount === 2 && e.basisDowngraded),
  JSON.stringify(m.events) + m.calc.min);
m = isolated(29, e => e.item.includes("乾糧"));
check("隔離 #29 label缺失拒絕不放寬", near(m.calc.min, 90) &&
  m.rejected.some(r => r.errs.includes("label_not_in_evidence")), JSON.stringify(m.rejected));
m = isolated(30, e => e.item.includes("乾糧"));
check("隔離 #30 候選補濕糧130", near(m.calc.min, 130), String(m.calc.min));
/* #36 碎片模擬：優格未知 + 凍乾已知，候選覆蓋同語段須移除碎片只算一次 */
{
  const row = data.rows[35];
  const local = C.reviewInput(row.text);
  const frag = JSON.parse(JSON.stringify(local.events));
  const yg = frag.find(e => e.item.includes("優格凍乾"));
  const start = row.text.indexOf("優格凍乾");
  const fragA = Object.assign({}, yg, { id: "fragA", item: "優格", qtyMin: 1, qtyMax: 1, unit: "條",
    kcalPerUnit: null, certainty: "unknown", unknownReason: "熱量標示不明",
    evidence: { quote: "又給優格凍乾半包", start: start - 2, end: start + 6, mentionStart: start, mentionEnd: start + 2 } });
  const fragB = Object.assign({}, yg, { id: "fragB", item: "凍乾",
    evidence: { quote: "又給優格凍乾半包", start: start - 2, end: start + 6, mentionStart: start + 2, mentionEnd: start + 4 } });
  const events = frag.filter(e => e !== yg).concat([fragA, fragB]);
  const mm = C.mergeModelCandidates(events, row.text, asCand(row.extract));
  check("隔離 #36 重疊碎片移除只算120", near(mm.calc.min, 120) &&
    mm.calc.unknown.length === 1 && mm.removedFragments.length >= 1,
    mm.calc.min + " " + JSON.stringify(mm.removedFragments) + JSON.stringify(mm.calc.unknown.map(u => u.ev.item)));
}

/* ---- 最小對照變體（預期先凍結） ---- */
for (const v of variants.cases) {
  const r = C.reviewInput(v.text);
  const reasons = [];
  if (v.known != null && !near(r.calc.min, v.known)) reasons.push(`known ${r.calc.min}!=${v.known}`);
  if (v.group != null && !(r.calc.groupTotal && near(r.calc.groupTotal.min, v.group))) reasons.push("group");
  if (v.unknownCount != null && r.calc.unknown.length !== v.unknownCount) reasons.push(`unknown ${r.calc.unknown.length}`);
  if (v.unknownMin != null && r.calc.unknown.length < v.unknownMin) reasons.push("unknownMin");
  if (v.canWrite != null && r.canWrite !== v.canWrite) reasons.push(`canWrite ${r.canWrite}`);
  if (v.perPetEach != null && !(r.calc.perPetBreakdown || []).some(x => x.each && near(x.min, v.perPetEach))) reasons.push("perPetEach");
  if (v.distinctPets != null && new Set(r.events.map(e => e.pet).filter(Boolean)).size !== v.distinctPets) reasons.push("distinctPets");
  if (v.noEatenFood && r.events.some(e => e.tense === "eaten" && e.certainty === "known")) reasons.push("eatenFoodPresent");
  check(`變體 ${v.id}`, reasons.length === 0, reasons.join("; ") + " " + r.headline);
}

/* ---- 冪等/換序/重送 ---- */
{
  const row = data.rows[29]; // #30
  const local = C.reviewInput(row.text);
  const cand = asCand(row.extract);
  const once = C.mergeModelCandidates(local.events, row.text, cand);
  const twice = C.mergeModelCandidates(once.events, row.text, cand.slice().reverse().concat(cand));
  check("重送+換序不重計", near(once.calc.min, 130) && near(twice.calc.min, 130) &&
    twice.events.length === once.events.length, once.calc.min + "->" + twice.calc.min);
  const neg = C.mergeModelCandidates([], "本來要給小白肉乾一條，一條二十大卡，後來沒餵。",
    [{ item: "肉乾", unit: "條", qtyMin: 1, qtyMax: 1, label: "一條二十大卡",
       evidence: { quote: "肉乾一條" } }]);
  check("最終否定候選拒絕零誤計", near(neg.calc.min, 0) &&
    neg.rejected.some(r => r.errs.includes("tense_negated_not_eaten")), JSON.stringify(neg.rejected));
  const totalBasis = C.mergeModelCandidates([], "小白吃優格凍乾半包三十大卡。",
    [{ item: "優格凍乾", unit: "包", qtyMin: 0.5, qtyMax: 0.5, label: "三十大卡",
       evidence: { quote: "優格凍乾半包三十大卡" } }]);
  check("半包總量標示只乘一次30", near(totalBasis.calc.min, 30), String(totalBasis.calc.min));
}

/* ---- Web / LINE 表達一致（標題/小計/未知數，不只比標題） ---- */
for (const n of [14, 20, 22, 29, 36]) {
  const r = C.reviewInput(data.rows[n - 1].text);
  const web = C.renderWeb(r), line = C.renderLine(r);
  check(`雙端一致 #${n}`, web.headline === r.headline && line.startsWith(r.headline) &&
    web.calcMin === r.calc.min && web.unknownItems.length === r.calc.unknown.length &&
    web.canWrite === r.canWrite, web.headline + " | " + line.split("\n")[0]);
}

const summary = { suite: "core_patch", pass, total: pass + fail,
  note: "36 題為已開卷合成回歸集，不得宣稱獨立準確率；新增路由無抽取紀錄標待線上測試",
  metrics, detail36, seven, rows };
fs.mkdirSync(path.join(__dirname, "..", "results"), { recursive: true });
fs.writeFileSync(path.join(__dirname, "..", "results", "core_patch.json"), JSON.stringify(summary, null, 2));
fs.writeFileSync(path.join(__dirname, "..", "results", "failures.md"),
  "# 失敗清單\n\n" + (failures.length
    ? failures.map(f => `- ${f.name}：${f.detail}`).join("\n")
    : "- 無失敗（本套件）。36 題仍為已開卷回歸集，不代表獨立準確率。") +
  `\n\n待線上測試（新增路由無抽取紀錄）：residual_reference / compound_overlap 模型路由僅 mock 與舊候選強制重播驗證，無新線上抽取紀錄，標待線上測試；36 題正式路由未觸發模型（本地正規化後結案或本地追問）。\n`);
console.log(`\ncore_patch ${pass}/${pass + fail}`);
console.log("metrics", JSON.stringify(metrics));
process.exit(fail ? 1 : 0);
