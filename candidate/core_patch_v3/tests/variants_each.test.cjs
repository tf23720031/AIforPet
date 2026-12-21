"use strict";
/* core_patch v2：具名 A和B 各吃/合吃/各餵範圍。預期先凍結於
 * variants_each_expected.json（改碼前），不得姓名白名單。 */
const fs = require("fs"), path = require("path");
const C = require("../review_core.js");
const spec = JSON.parse(fs.readFileSync(path.join(__dirname, "variants_each_expected.json"), "utf8"));
const near = (a, b) => a != null && Math.abs(a - b) < 0.01;
let pass = 0; const failures = [], rows = [];
for (const c of spec.cases) {
  const r = C.reviewInput(c.text, c.options || {});
  const reasons = [];
  if (r.status !== c.status) reasons.push(`status ${r.status}!=${c.status}`);
  if (r.canWrite !== c.canWrite) reasons.push(`canWrite ${r.canWrite}!=${c.canWrite}`);
  if (c.known != null && !near(r.calc.min, c.known)) reasons.push(`known ${r.calc.min}!=${c.known}`);
  if (c.group !== undefined) {
    const g = r.calc.groupTotal ? r.calc.groupTotal.min : null;
    if (c.group == null ? g != null : !near(g, c.group)) reasons.push(`group ${g}!=${c.group}`);
  }
  if (c.planned != null && !near(r.calc.plannedMin, c.planned)) reasons.push(`planned ${r.calc.plannedMin}!=${c.planned}`);
  if (c.perPet === null) {
    if (r.calc.perPet !== null) reasons.push(`perPet 應為 null（不平分）實際 ${JSON.stringify(r.calc.perPet)}`);
  } else if (c.perPet) {
    const rowsPet = {};
    for (const row of r.calc.perPetBreakdown || []) if (row.pet) rowsPet[row.pet] = row.min;
    const expKeys = Object.keys(c.perPet).sort(), gotKeys = Object.keys(rowsPet).sort();
    if (JSON.stringify(expKeys) !== JSON.stringify(gotKeys))
      reasons.push(`perPet 寵物 ${gotKeys}!=${expKeys}`);
    for (const k of expKeys) if (!near(rowsPet[k], c.perPet[k])) reasons.push(`perPet ${k} ${rowsPet[k]}!=${c.perPet[k]}`);
  }
  if (c.perPetEach != null &&
      !(r.calc.perPetBreakdown || []).some(x => x.each && near(x.min, c.perPetEach)))
    reasons.push(`perPetEach ${c.perPetEach} 缺`);
  if (c.feeders) {
    const got = Array.from(new Set(r.events.map(e => e.who))).sort();
    if (JSON.stringify(got) !== JSON.stringify(c.feeders.slice().sort()))
      reasons.push(`feeders ${got}!=${c.feeders}`);
  }
  if (c.negatedPets) {
    const got = Array.from(new Set(r.events.flatMap(e => e.negatedPets || []))).sort();
    if (JSON.stringify(got) !== JSON.stringify(c.negatedPets.slice().sort()))
      reasons.push(`negatedPets ${got}!=${c.negatedPets}`);
  }
  if (c.questionType) {
    if (!r.questions.some(q => q.type === c.questionType))
      reasons.push(`缺追問 ${c.questionType}，實際 ${r.questions.map(q => q.type)}`);
  }
  // Web/LINE 表達一致：合計與分寵數字兩端相同
  const web = C.renderWeb(r), line = C.renderLine(r);
  if (web.headline !== r.headline || !line.includes(r.headline)) reasons.push("Web/LINE headline 不一致");
  const ok = !reasons.length;
  if (ok) pass++; else failures.push({ id: c.id, text: c.text, reasons });
  rows.push({ id: c.id, text: c.text, options: c.options || {}, ok, reasons,
    status: r.status, canWrite: r.canWrite, headline: r.headline,
    known: r.calc.min, group: r.calc.groupTotal ? r.calc.groupTotal.min : null,
    perPetBreakdown: r.calc.perPetBreakdown || [],
    questions: r.questions.map(q => q.type) });
  console.log(`${ok ? "PASS" : "FAIL"} ${c.id} ${c.text} => ${r.status} ${r.headline}${reasons.length ? " :: " + reasons.join("; ") : ""}`);
}
fs.mkdirSync(path.join(__dirname, "..", "results"), { recursive: true });
fs.writeFileSync(path.join(__dirname, "..", "results", "variants_each.json"),
  JSON.stringify({ frozenAt: spec.frozenAt, pass, total: spec.cases.length, failures, rows }, null, 2));
console.log(`variants_each 通過 ${pass}/${spec.cases.length}`);
process.exit(failures.length ? 1 : 0);
