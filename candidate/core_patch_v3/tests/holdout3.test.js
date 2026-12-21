// holdout3：預期先凍結於 holdout3_預期.md，失敗保留不調校，失敗回非0
const RC = require("../review_core.js");
const fs = require("fs");
const cases = [
  ["阿公早上餵飼料45克，晚上45克，3600 kcal/kg，零食沒有", r => r.status === "ready" && r.calc.min === 324],
  ["三隻狗一起吃乾糧120克，3500 kcal/kg，不知道各吃多少", r => r.status === "needs_confirmation" && r.canWrite === false && r.calc.groupTotal.min === 420],
  ["媽媽和哥哥都說給了潔牙骨，一根40大卡，主食全天70克，3750 kcal/kg，不確定是不是同一根", r => r.status === "needs_confirmation" && r.calc.pending[0].ifSame.min === 302.5 && r.calc.pending[0].ifDiff.min === 342.5],
  ["弟弟給了三片小餅乾，一片8大卡，主食全天60克，每100克330大卡", r => r.status === "ready" && r.calc.min === 222],
  ["小寶主食早晚各35克，3800 kcal/kg，肉乾一條20大卡", r => r.status === "ready" && r.calc.min === 286],
  ["咪咪濕糧一天兩罐，一罐70大卡，乾糧20克，3750 kcal/kg", r => r.status === "ready" && r.calc.min === 215],
  ["阿嬤餵零食但忘記餵什麼，主食全天80克，3750 kcal/kg", r => r.status === "partial" && r.calc.min === 300],
  ["爸爸給肉條兩條，一條25大卡，主食全天50克，3400 kcal/kg", r => r.status === "ready" && r.calc.min === 220],
  ["小寶跟咪咪一起吃主食100克，3750 kcal/kg，不知道誰吃多少", r => r.status === "needs_confirmation" && r.calc.groupTotal.min === 375],
  ["主食40克早晚餵，3750 kcal/kg", r => r.status === "needs_confirmation" && r.questions.some(q => q.type === "basis_ambiguous")],
  ["偶爾給肉乾一到兩條，一條25大卡，主食全天80克，3750 kcal/kg，幾天一次不知道", r => r.calc.min === 300 && r.calc.occMin === 25 && r.calc.occMax === 50],
  ["姐姐給了五顆小零食，一顆6大卡，主食全天55克，每100克360大卡", r => r.status === "ready" && r.calc.min === 228],
];
let pass = 0; const results = [];
cases.forEach(([t, fn], i) => {
  const r = RC.reviewInput(t);
  let ok = false; try { ok = !!fn(r); } catch (e) { ok = false; }
  if (ok) pass++;
  results.push({ n: i + 1, input: t, pass: ok, status: r.status, route: r.route, canWrite: r.canWrite, headline: r.headline });
  console.log(ok ? "PASS" : "FAIL", "M" + (i + 1), r.status, r.headline);
});
fs.writeFileSync(__dirname + "/../results/holdout3.json", JSON.stringify(results, null, 2));
console.log(`holdout3 ${pass}/${cases.length}（預期先凍結，失敗保留，不調校重跑）`);
process.exit(pass === cases.length ? 0 : 1);
