"use strict";
/* 整合檢查（獨立可執行，不依賴 LINE 原型 HTML）：
 * 同一 reviewInput 結果經 renderWeb / renderLine 兩端呈現須一致：
 * 狀態、標題、事件品項/確定性、追問、未知與 confirmed_none 呈現。
 * 另檢查 toPrototypeEvents adapter 欄位形狀。乾淨解壓後可直接執行。
 * 有失敗時程序回非 0。 */
const fs = require("fs");
const P = require("../feeding_parser.js");
const C = require("../review_core.js");

const cases = [
  "小寶早晚各吃 40 克測試主食 A（包裝標示 3,750 kcal/kg），下午我給一條測試肉乾（25 kcal/條）。",
  "媽媽早上餵乾糧三十克晚上也三十克，熱量密度 3500 kcal/kg",
  "小寶今天主食 80 克全天，3750 kcal/kg，偷吃了桌上的雞腿，不知道多少",
  "小寶不吃零食，主食一天 60 克，3400 kcal/kg",
  "小寶飼料一天總共五十克，包裝三千六百大卡每公斤，零食沒有",
  "小寶主食測試 A 早晚各 40 克（3,750 kcal/kg）。阿嬤下午給一條測試肉乾（25 kcal/條），爸爸晚上給一條測試肉條（30 kcal/條），名字很像但不是同一種。",
  "小寶主食測試 D 每天 80 克，包裝寫 350 kcal/100g。零食測試餅乾每天 2 片，包裝寫 3,200 kcal/kg，沒寫每片幾克。",
  "小寶主食測試 A 早晚各 40 克（3,750 kcal/kg），阿嬤說有餵零食但忘記餵什麼。"
];

let pass = 0;
const out = [];
cases.forEach((t, i) => {
  const r = C.reviewInput(t);
  const web = C.renderWeb(r);
  const line = C.renderLine(r);
  const checks = {
    headlineSame: web.headline === r.headline && line.split("\n")[0] === r.headline,
    statusSame: web.status === r.status,
    eventsSame: web.events.length === r.events.length &&
      web.events.every((e, j) => e.item === r.events[j].item && e.certainty === r.events[j].certainty) &&
      r.events.every(e => line.includes(e.item.trim())),
    questionsSame: web.questions.length === r.questions.length &&
      r.questions.every(q => line.includes(q.question)),
    unknownRendered: r.events.filter(e => e.certainty === "unknown")
      .every(e => line.includes(e.item.trim()) && line.includes("未計入")),
    noneRendered: r.events.filter(e => e.certainty === "confirmed_none")
      .every(e => line.includes("確認沒有")),
    disclaimer: /不能取代獸醫師/.test(line) && /不能取代獸醫師/.test(web.disclaimer)
  };
  // adapter 形狀：原型 calcReview 需要的欄位齊全，未知旗標保留
  const proto = P.toPrototypeEvents(P.parseFeedingText(t));
  checks.adapterShape = proto.every(e =>
    ["id", "who", "when", "item", "category", "qtyMin", "qtyMax", "unit", "basis",
     "meals", "kcalPerUnit", "energyPerWeight", "unknownReason", "unknownFood"]
      .every(k => k in e));
  const ok = Object.values(checks).every(Boolean);
  out.push({ id: "I" + (i + 1), text: t, pass: ok, status: r.status, headline: r.headline, checks });
  console.log(`${ok ? "PASS" : "FAIL"} I${i + 1} ${r.status} ${r.headline}` +
    (ok ? "" : " :: " + JSON.stringify(checks)));
  if (ok) pass++;
});
console.log(`\n整合檢查（renderWeb/renderLine 一致性）${pass}/${cases.length} 通過`);
fs.writeFileSync(__dirname + "/../results/integration.json", JSON.stringify(out, null, 2));
if (pass !== cases.length) process.exitCode = 1;
