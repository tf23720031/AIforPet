"use strict";
/* holdout 回歸題：預期凍結於 holdout_預期.md；H1/H2/H4/H6 依 V32.md 複驗修正單。
 * 斷言事件/狀態/追問/數值，不只比對標題子字串；有失敗時程序回非 0。 */
const fs = require("fs");
const C = require("../review_core.js");
const near = (a, b) => Math.abs(a - b) < 0.01;
const known = r => r.events.filter(e => e.certainty === "known");
const none = (r, item) => r.events.filter(e => e.certainty === "confirmed_none" && (!item || e.item.includes(item)));
const unknownEv = (r, item) => r.events.find(e => e.certainty === "unknown" && e.item.includes(item));
const asked = (r, s) => r.questions.some(q => q.question.includes(s));

const cases = [
  ["H1", "小寶飼料一天總共五十克，包裝三千六百大卡每公斤，零食沒有",
    r => r.status === "ready" && near(r.calc.min, 180) && near(r.calc.max, 180) &&
      known(r).some(e => e.item.includes("飼料") && e.qtyMin === 50 && e.unit === "g") &&
      none(r, "零食").length === 1 && r.calc.unknown.length === 0],
  ["H2", "媽媽早上餵乾糧三十克晚上也三十克，熱量密度 3500 kcal/kg",
    r => r.status === "ready" && near(r.calc.min, 210) && near(r.calc.max, 210) &&
      known(r).filter(e => e.item.includes("乾糧")).length === 2 &&
      known(r).filter(e => e.item.includes("乾糧")).every(e => e.qtyMin === 30) &&
      new Set(known(r).map(e => e.when)).size === 2],
  ["H3", "阿公給小寶吃了一根潔牙棒，包裝寫一根 45 大卡，主食早晚各 40 克 3750 kcal/kg",
    r => r.status === "ready" && near(r.calc.min, 345) && near(r.calc.max, 345)],
  ["H4", "小寶今天主食 80 克全天，3750 kcal/kg，偷吃了桌上的雞腿，不知道多少",
    r => r.status === "partial" && near(r.calc.min, 300) && near(r.calc.max, 300) &&
      !!unknownEv(r, "雞腿") && unknownEv(r, "雞腿").qtyMin == null &&
      unknownEv(r, "雞腿").kcalPerUnit == null && asked(r, "雞腿") &&
      r.questions.some(q => q.type === "unknown_food") && r.route === "fallback"],
  ["H5", "乾糧每餐 25 克一天三餐，3200 kcal/kg",
    r => r.status === "ready" && near(r.calc.min, 240)],
  ["H6", "小寶不吃零食，主食一天 60 克，3400 kcal/kg",
    r => r.status === "ready" && near(r.calc.min, 204) && near(r.calc.max, 204) &&
      none(r, "零食").length === 1 &&
      known(r).filter(e => e.item.includes("主食")).length === 1 &&
      !known(r).some(e => e.item.includes("零食")) && r.calc.unknown.length === 0],
  ["H7", "妹妹餵了半罐濕糧，一罐 90 kcal，乾糧全天 40 克 3750 kcal/kg",
    r => r.status === "ready" && near(r.calc.min, 195)],
  ["H8", "主食早晚各一杯，一杯幾克不知道，3750 kcal/kg",
    r => r.status !== "ready" && r.calc.counted.length === 0 && r.calc.unknown.length >= 1 &&
      r.questions.some(q => /杯/.test(q.question))],
  // 依 holdout_預期.md 原始輸入（舊測試曾改寫輸入，現還原凍結版）
  ["H9", "爸爸說有餵肉乾，阿嬤說她也餵了肉乾，一條 25 大卡，主食 300 大卡份量",
    r => r.status === "needs_confirmation" && r.calc.pending.length >= 1 &&
      near(r.calc.pending[0].ifSame.min, 325) && r.calc.pending[0].ifDiff &&
      near(r.calc.pending[0].ifDiff.min, 350) &&
      r.questions.some(q => q.type === "possible_duplicate")],
  ["H10", "今天天氣很好帶小寶去公園玩",
    r => r.status === "out_of_scope" && known(r).length === 0 && near(r.calc.min, 0)]
];

let pass = 0;
const out = [];
for (const [id, text, fn] of cases) {
  const r = C.reviewInput(text);
  let ok = false, err = null;
  try { ok = !!fn(r); } catch (e) { err = String(e && e.message || e); }
  // route 觸發檢查：未消化子句有 mock 模型時應升級 model，無模型降級 fallback
  let mockRoute = null;
  if (id === "H4") {
    mockRoute = C.reviewInput(text, { modelCall: () => ({ events: [] }) }).route;
    ok = ok && mockRoute === "model";
  }
  out.push({ id, text, pass: ok, status: r.status, route: r.route, mockRoute,
    headline: r.headline, calcMin: r.calc.min, calcMax: r.calc.max,
    events: r.events.map(e => ({ item: e.item, qtyMin: e.qtyMin, unit: e.unit,
      certainty: e.certainty, when: e.when, who: e.who })),
    questions: r.questions.map(q => ({ type: q.type, question: q.question })), err });
  console.log((ok ? "PASS " : "FAIL ") + id + " " + r.status + "/" + r.route + " " + r.headline +
    " | events=" + r.events.map(e => e.item.trim() + ":" + e.qtyMin + e.unit + ":" + e.certainty).join(",") +
    (r.questions.length ? " | Q=" + r.questions.map(q => q.type).join(",") : "") +
    (mockRoute ? " | mockRoute=" + mockRoute : ""));
  if (ok) pass++;
}
console.log(`\nholdout ${pass}/${cases.length}（H1/H2/H4/H6 為 V32 複驗回歸題）`);
fs.writeFileSync(__dirname + "/../results/holdout.json", JSON.stringify(out, null, 2));
if (pass !== cases.length) process.exitCode = 1;
