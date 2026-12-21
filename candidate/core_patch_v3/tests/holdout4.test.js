"use strict";
/* holdout4：預期凍結於 holdout4_預期凍結.json（修正前撰寫），執行後不調校，失敗保留。
 * 每題記錄觸發原因/原文證據/候選採納/錯誤入帳/遺漏/本地耗時，結果寫 results/holdout4.json。
 * 結構化抽取全題對照：本輪無線上權限，標未測；本地結果與 mock 分表。 */
const fs = require("fs");
const C = require("../review_core.js");
const frozen = JSON.parse(fs.readFileSync(__dirname + "/../holdout4_預期凍結.json", "utf8"));
const near = (a, b) => a != null && b != null && Math.abs(a - b) < 0.01;

let pass = 0;
const rows = [];
for (const c of frozen.cases) {
  const t0 = performance.now();
  const r = C.reviewInput(c.text);
  const localMs = +(performance.now() - t0).toFixed(3);
  const e = c.expected;
  const fails = [];
  const eq = (label, cond) => { if (!cond) fails.push(label); };
  if (e.status != null) eq("status=" + r.status, r.status === e.status);
  if (e.canWrite != null) eq("canWrite=" + r.canWrite, r.canWrite === e.canWrite);
  if (e.calcMin != null) eq("calcMin=" + r.calc.min, near(r.calc.min, e.calcMin));
  if (e.calcMax != null) eq("calcMax=" + r.calc.max, near(r.calc.max, e.calcMax));
  if (e.plannedMin != null) eq("plannedMin=" + r.calc.plannedMin, near(r.calc.plannedMin, e.plannedMin));
  if (e.plannedMax != null) eq("plannedMax=" + r.calc.plannedMax, near(r.calc.plannedMax, e.plannedMax));
  if (e.groupTotalMin != null) eq("groupTotal=" + JSON.stringify(r.calc.groupTotal),
    r.calc.groupTotal && near(r.calc.groupTotal.min, e.groupTotalMin) && near(r.calc.groupTotal.max, e.groupTotalMax));
  if ("perPet" in e) eq("perPet=" + JSON.stringify(r.calc.perPet), r.calc.perPet === e.perPet);
  for (const item of e.plannedItems || [])
    eq("plannedItem:" + item, r.events.some(ev => ev.item.includes(item) && ev.tense === "planned"));
  for (const item of e.unknownItems || [])
    eq("unknownItem:" + item, r.events.some(ev => ev.item.includes(item) && ev.certainty === "unknown"));
  for (const qt of e.questionTypes || [])
    eq("question:" + qt, r.questions.some(q => q.type === qt));
  if ((e.questionTypes || []).length === 0) eq("questions=" + JSON.stringify(r.questions.map(q => q.type)), r.questions.length === 0);
  for (const chk of e.eventChecks || []) {
    const ev = r.events.find(x => x.item.includes(chk.itemIncludes));
    eq("event:" + chk.itemIncludes, !!ev);
    if (ev) for (const k of ["basis", "meals", "qtyMin", "who", "tense"])
      if (chk[k] != null) eq(`event.${k}=${ev[k]}`, ev[k] === chk[k]);
  }
  const ok = fails.length === 0;
  if (ok) pass++;
  const wrongEntry = [];
  if (e.canWrite === false && r.canWrite === true) wrongEntry.push("不應入帳卻 canWrite=true");
  if (e.plannedMin > 0 && e.calcMin != null && r.calc.min > e.calcMin + 0.01) wrongEntry.push("預計疑似計入已吃合計");
  if (e.groupTotalMin != null && r.status === "ready") wrongEntry.push("共食分配不明卻 ready");
  const omission = [];
  for (const item of (e.plannedItems || []).concat(e.unknownItems || []))
    if (!r.events.some(ev => ev.item.includes(item))) omission.push("遺漏事件:" + item);
  rows.push({
    id: c.id, category: c.category, text: c.text, expected: e, pass: ok, fails,
    triggerReason: { route: r.route, routeWhy: r.routeWhy, undigested: r.audit.undigested, reasons: r.audit.reasons },
    evidence: r.events.map(ev => ({ item: ev.item, quote: ev.evidence && ev.evidence.quote, tense: ev.tense, certainty: ev.certainty })),
    candidateAdoption: { status: "未測", note: "本輪無線上權限，未呼叫結構化抽取；mock 結果見 regression_v4.json" },
    wrongEntry, omission, localMs,
    status: r.status, canWrite: r.canWrite, headline: r.headline,
    calc: { min: r.calc.min, max: r.calc.max, plannedMin: r.calc.plannedMin, plannedMax: r.calc.plannedMax,
      groupTotal: r.calc.groupTotal || null, perPet: r.calc.perPet === undefined ? null : r.calc.perPet,
      unknownCount: r.calc.unknown.length },
    events: r.events.map(ev => ({ item: ev.item, qtyMin: ev.qtyMin, unit: ev.unit, basis: ev.basis,
      meals: ev.meals, who: ev.who, tense: ev.tense, certainty: ev.certainty, scope: ev.scope || null })),
    questions: r.questions.map(q => ({ type: q.type, question: q.question }))
  });
  console.log((ok ? "PASS " : "FAIL ") + c.id + " [" + c.category + "] " + r.status + "/" + r.route +
    " " + r.headline + " (" + localMs + "ms)" + (ok ? "" : " :: " + fails.join("; ")));
}
console.log(`\nholdout4 ${pass}/${frozen.cases.length}（預期先凍結，失敗保留，不調校重跑）`);
fs.mkdirSync(__dirname + "/../results", { recursive: true });
fs.writeFileSync(__dirname + "/../results/holdout4.json", JSON.stringify({
  suite: "holdout4", frozenAt: frozen.frozenAt, pass, total: frozen.cases.length,
  structuredExtractAll: { status: "未測", reason: "本輪無線上權限；全部題目結構化抽取對照未執行，mock 分表於 regression_v4" },
  rows
}, null, 2));
process.exit(pass === frozen.cases.length ? 0 : 1);
