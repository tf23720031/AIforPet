"use strict";
/* core_patch v3：8 句壓力測試 + 最小對照變體。預期先凍結於
 * variants_v3_expected.json（改碼前），不得姓名/題號/完整句子硬編碼。
 * 合成壓力測試，非盲測。 */
const fs = require("fs"), path = require("path");
const C = require("../review_core.js");
const spec = JSON.parse(fs.readFileSync(path.join(__dirname, "variants_v3_expected.json"), "utf8"));
const near = (a, b) => a != null && Math.abs(a - b) < 0.01;
let pass = 0; const failures = [], rows = [];
for (const c of spec.cases) {
  const r = C.reviewInput(c.text, c.options || {});
  const reasons = [];
  if (r.status !== c.status) reasons.push(`status ${r.status}!=${c.status}`);
  if (r.canWrite !== c.canWrite) reasons.push(`canWrite ${r.canWrite}!=${c.canWrite}`);
  if (c.total == null) {
    // 未確定：不得給定案合計，須列情境並追問、阻止寫入
    if (r.canWrite) reasons.push("未確定卻可寫入");
    const q = r.questions.find(x => x.type === c.questionType);
    const scen = (q && q.scenarios ? q.scenarios.map(x => x.kcal) : []).slice().sort((a, b) => a - b);
    const exp = (c.scenarios || []).slice().sort((a, b) => a - b);
    if (scen.length !== exp.length || scen.some((v, i) => !near(v, exp[i])))
      reasons.push(`scenarios ${JSON.stringify(scen)}!=${JSON.stringify(exp)}`);
    if (/當天合計/.test(r.headline)) reasons.push(`未確定標題誤標當天合計：${r.headline}`);
  } else if (!near(r.calc.min, c.total)) reasons.push(`total ${r.calc.min}!=${c.total}`);
  if (c.group !== undefined) {
    const g = r.calc.groupTotal ? r.calc.groupTotal.min : null;
    if (c.group == null ? g != null : !near(g, c.group)) reasons.push(`group ${g}!=${c.group}`);
  }
  if (c.planned != null && !near(r.calc.plannedMin, c.planned))
    reasons.push(`planned ${r.calc.plannedMin}!=${c.planned}`);
  if (c.perPet === null) {
    if (r.calc.perPet !== null) reasons.push(`perPet 應為 null（不平分）實際 ${JSON.stringify(r.calc.perPet)}`);
  } else if (c.perPet) {
    const rowsPet = {};
    for (const row of r.calc.perPetBreakdown || []) if (row.pet) rowsPet[row.pet] = row.min;
    const expKeys = Object.keys(c.perPet).sort(), gotKeys = Object.keys(rowsPet).sort();
    if (JSON.stringify(expKeys) !== JSON.stringify(gotKeys))
      reasons.push(`perPet 寵物 ${gotKeys}!=${expKeys}`);
    for (const k of expKeys) if (!near(rowsPet[k], c.perPet[k]))
      reasons.push(`perPet ${k} ${rowsPet[k]}!=${c.perPet[k]}`);
  }
  if (c.questionType && !r.questions.some(q => q.type === c.questionType))
    reasons.push(`缺追問 ${c.questionType}，實際 ${r.questions.map(q => q.type)}`);
  if (c.correctionAudit && !(r.corrections && r.corrections.length) &&
      !r.events.some(e => e.corrected))
    reasons.push("缺更正稽核");
  // 待確認/未定案不得標當天合計；Web/LINE headline 一致
  if ((r.status === "needs_confirmation" || r.status === "partial") && /^當天合計/.test(r.headline))
    reasons.push(`待確認標題誤標當天合計：${r.headline}`);
  const web = C.renderWeb(r), line = C.renderLine(r);
  if (web.headline !== r.headline || !line.includes(r.headline)) reasons.push("Web/LINE headline 不一致");
  if (web.canWrite !== r.canWrite || web.status !== r.status) reasons.push("Web status/canWrite 不一致");
  const ok = !reasons.length;
  if (ok) pass++; else failures.push({ id: c.id, text: c.text, reasons });
  rows.push({ id: c.id, text: c.text, options: c.options || {}, ok, reasons,
    status: r.status, canWrite: r.canWrite, headline: r.headline,
    total: c.total == null ? null : r.calc.min, knownMin: r.calc.min,
    planned: r.calc.plannedMin,
    group: r.calc.groupTotal ? r.calc.groupTotal.min : null,
    perPetBreakdown: r.calc.perPetBreakdown || [],
    questions: r.questions.map(q => q.type),
    scenarios: (r.questions.find(q => q.scenarios) || {}).scenarios || null,
    corrections: r.corrections || [] });
  console.log(`${ok ? "PASS" : "FAIL"} ${c.id} ${c.text} => ${r.status} canWrite=${r.canWrite} ${r.headline}${reasons.length ? " :: " + reasons.join("; ") : ""}`);
}

/* 模型不可用/降級：headline 不可標「當天合計」，Web/LINE 一致，阻止寫入 */
const degradedChecks = [];
{
  const t = "小寶主食測試 A 早晚各40克（3,750 kcal/kg），阿嬤餵了那個東西兩塊";
  const r = C.reviewInput(t, { modelCall: () => { throw new Error("503"); } });
  const web = C.renderWeb(r), line = C.renderLine(r);
  const ok = !/^當天合計/.test(r.headline) && web.headline === r.headline &&
    line.includes(r.headline) && r.canWrite === false;
  degradedChecks.push({ name: "model_unavailable_headline", ok, status: r.status,
    canWrite: r.canWrite, headline: r.headline });
  console.log(`${ok ? "PASS" : "FAIL"} degraded 模型不可用標題不誤標當天合計 => ${r.status} ${r.headline}`);
  if (ok) pass++; else failures.push({ id: "degraded", text: t, reasons: [r.headline] });
  // 無模型 fallback（殘留未解）同樣不得標當天合計
  const r2 = C.reviewInput(t);
  const ok2 = !/^當天合計/.test(r2.headline) && r2.canWrite === false &&
    C.renderWeb(r2).headline === r2.headline && C.renderLine(r2).includes(r2.headline);
  degradedChecks.push({ name: "fallback_headline", ok: ok2, status: r2.status,
    canWrite: r2.canWrite, headline: r2.headline });
  console.log(`${ok2 ? "PASS" : "FAIL"} fallback 無模型標題不誤標當天合計 => ${r2.status} ${r2.headline}`);
  if (ok2) pass++; else failures.push({ id: "fallback", text: t, reasons: [r2.headline] });
}

const total = spec.cases.length + degradedChecks.length;
fs.mkdirSync(path.join(__dirname, "..", "results"), { recursive: true });
fs.writeFileSync(path.join(__dirname, "..", "results", "variants_v3.json"),
  JSON.stringify({ frozenAt: spec.frozenAt, pass, total, failures, rows, degradedChecks }, null, 2));
/* 失敗清單附註：core_patch 套件先重寫 failures.md，本套件在其後附加 v3 誠實標示 */
{
  const fp = path.join(__dirname, "..", "results", "failures.md");
  let md = fs.existsSync(fp) ? fs.readFileSync(fp, "utf8") : "# 失敗清單\n";
  if (!md.includes("core_patch v3 附註")) {
    md += "\n## core_patch v3 附註\n\n" +
      (failures.length
        ? failures.map(f => `- v3 失敗 ${f.id}：${f.reasons.join("; ")}`).join("\n") + "\n"
        : `- v3 無失敗（8 句壓力測試 + 變體 + 降級標題 ${pass}/${total}）。\n`) +
      "- 36 題為已開卷合成回歸集，不得宣稱獨立準確率；8 句與 v3 變體為合成壓力測試（預期改碼前凍結），非盲測、非家庭口語實測。\n" +
      "- 模型路由（residual_reference / compound_overlap）僅 mock 與舊候選強制重播驗證，待線上測試；本包未呼叫網路/模型/付費服務，未改 LINE/網站/帳號/雲端。\n" +
      "- 已知界線：分食分數需明示分數且剩餘者具名才分寵，否則分配未知追問；剩下沒吃一律追問投放量或吃下量（明示投放才相減）；同款繼承需單一同單位先行詞；更正份量需同單位、更正品項需明示品名；record_target 攔截同一單位分食/各吃，各自獨立份量維持原行為。\n";
    fs.writeFileSync(fp, md);
  }
}
console.log(`variants_v3 通過 ${pass}/${total}`);
process.exit(failures.length ? 1 : 0);
