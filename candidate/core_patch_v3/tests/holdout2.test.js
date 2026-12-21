"use strict";
/* holdout2：預期凍結於 holdout2_預期.md（修正核心前撰寫），執行後不調校，失敗保留。
 * 斷言事件/狀態/追問/數值；有失敗時程序回非 0。 */
const fs = require("fs");
const C = require("../review_core.js");
const near = (a, b) => Math.abs(a - b) < 0.01;
const known = r => r.events.filter(e => e.certainty === "known");
const none = (r, item) => r.events.some(e => e.certainty === "confirmed_none" && (!item || e.item.includes(item)));
const unknownEv = (r, item) => r.events.find(e => e.certainty === "unknown" && e.item.includes(item));
const asked = (r, s) => r.questions.some(q => q.question.includes(s));

const cases = [
  ["N1", "阿嬤早上餵飼料二十五克，晚上又餵二十五克，每公斤三千四百大卡，零食沒給",
    r => r.status === "ready" && near(r.calc.min, 170) && near(r.calc.max, 170) && none(r, "零食") &&
      known(r).filter(e => e.item.includes("飼料")).reduce((s, e) => s + e.qtyMin, 0) === 50],
  ["N2", "主食一天七十克，包裝每公斤 3600 大卡，下午偷吃了一片吐司，不知道熱量",
    r => r.status === "partial" && near(r.calc.min, 252) && !!unknownEv(r, "吐司") &&
      unknownEv(r, "吐司").kcalPerUnit == null && asked(r, "吐司")],
  ["N3", "爸爸說乾糧早晚各三十五克，三千五百大卡每公斤，肉乾一條二十大卡",
    r => r.status === "ready" && near(r.calc.min, 265) && near(r.calc.max, 265)],
  ["N4", "小寶今天沒吃零食，濕糧半罐，一罐八十大卡，乾糧全天三十克，三千四百大卡每公斤",
    r => r.status === "ready" && near(r.calc.min, 142) && none(r, "零食")],
  ["N5", "妹妹給了兩塊小餅乾，一塊 12 大卡，主食全天 50 克，每 100 克 350 大卡",
    r => r.status === "ready" && near(r.calc.min, 199)],
  ["N6", "主食每餐二十克一天兩餐，4000 kcal/kg，潔牙棒一根三十大卡",
    r => r.status === "ready" && near(r.calc.min, 190)],
  ["N7", "阿公餵了桌上的排骨，不知道多少，主食 80 克全天，3750 kcal/kg",
    r => r.status === "partial" && near(r.calc.min, 300) && !!unknownEv(r, "排骨") &&
      unknownEv(r, "排骨").qtyMin == null && asked(r, "排骨")],
  ["N8", "乾糧早上 40 克，晚上忘記餵多少，3750 kcal/kg",
    r => r.status !== "ready" && near(r.calc.min, 150) && r.calc.unknown.length >= 1 && r.questions.length >= 1],
  ["N9", "小寶不吃肉乾，主食一天 60 克，3400 kcal/kg，起司一塊 15 大卡",
    r => r.status === "ready" && near(r.calc.min, 219) && none(r, "肉乾") &&
      !known(r).some(e => e.item.includes("肉乾"))],
  ["N10", "今天主食總共九十克，包裝三千二百大卡每公斤，下午一根潔牙棒四十大卡",
    r => r.status === "ready" && near(r.calc.min, 328)],
  ["N11", "媽媽餵乾糧一杯，一杯幾克沒秤，3600 kcal/kg，零食沒有",
    r => r.status !== "ready" && r.calc.counted.length === 0 && none(r, "零食") &&
      r.questions.some(q => /杯/.test(q.question))],
  ["N12", "爸爸和阿嬤都說餵了肉條，一條 30 大卡，主食全天 80 克，3750 kcal/kg，不知道是不是同一條",
    r => r.status === "needs_confirmation" && r.calc.pending.length >= 1 &&
      near(r.calc.pending[0].ifSame.min, 330) && r.calc.pending[0].ifDiff && near(r.calc.pending[0].ifDiff.min, 360)],
  ["N13", "帶小寶去洗澡剪指甲花了五百元",
    r => r.status === "out_of_scope" && known(r).length === 0],
  ["N14", "主食 80 克全天，3750 kcal/kg，偷吃了垃圾桶裡的雞骨頭，份量不明",
    r => r.status === "partial" && near(r.calc.min, 300) && !!unknownEv(r, "雞骨頭") && asked(r, "雞骨頭")]
];

let pass = 0;
const out = [];
for (const [id, text, fn] of cases) {
  const r = C.reviewInput(text);
  let ok = false, err = null;
  try { ok = !!fn(r); } catch (e) { err = String(e && e.message || e); }
  out.push({ id, text, pass: ok, status: r.status, route: r.route, headline: r.headline,
    calcMin: r.calc.min, calcMax: r.calc.max,
    events: r.events.map(e => ({ item: e.item, qtyMin: e.qtyMin, unit: e.unit, certainty: e.certainty, when: e.when })),
    questions: r.questions.map(q => q.question), err });
  console.log((ok ? "PASS " : "FAIL ") + id + " " + r.status + "/" + r.route + " " + r.headline +
    " | events=" + r.events.map(e => e.item + ":" + e.qtyMin + e.unit + ":" + e.certainty).join(",") +
    (r.questions.length ? " | Q=" + r.questions.map(q => q.question).join("；") : ""));
  if (ok) pass++;
}
console.log(`\nholdout2 ${pass}/${cases.length}（預期先凍結，失敗保留，不調校重跑）`);
fs.writeFileSync(__dirname + "/../results/holdout2.json", JSON.stringify(out, null, 2));
if (pass !== cases.length) process.exitCode = 1;
