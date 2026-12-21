// V3.2 v3 回歸：三優先修正，斷言事件數/數量/狀態/追問/可否入帳
const RC = require("../review_core.js");
let pass = 0, fail = 0;
function check(name, cond, detail) {
  if (cond) { pass++; console.log("PASS", name); }
  else { fail++; console.log("FAIL", name, detail || ""); }
}
// 1 共食
let r = RC.reviewInput("兩隻貓一起吃了乾糧80克，3750 kcal/kg，不知道各吃多少");
check("共食 status非ready", r.status === "needs_confirmation", r.status);
check("共食 canWrite=false", r.canWrite === false);
check("共食 全體合計300", r.calc.groupTotal && r.calc.groupTotal.min === 300, JSON.stringify(r.calc.groupTotal));
check("共食 perPet=null不平分", r.calc.perPet === null);
check("共食 追問allocation", r.questions.some(q => q.type === "allocation_unknown"));
check("共食 事件scope=group", r.events.every(e => e.scope === "group" && e.allocation === "unknown"));
// 2 N12 雙人回報
r = RC.reviewInput("爸爸和阿嬤都說餵了肉條，一條 30 大卡，主食全天 80 克，3750 kcal/kg，不知道是不是同一條");
check("N12 status待確認", r.status === "needs_confirmation", r.status);
check("N12 canWrite=false", r.canWrite === false);
check("N12 事件數3(兩筆回報+主食)", r.events.length === 3, r.events.length);
check("N12 兩位回報者", r.events.filter(e => e.item === "肉條").map(e => e.who).sort().join() === "爸爸,阿嬤");
const p = r.calc.pending[0];
check("N12 同一份330不同份360", p && p.ifSame.min === 330 && p.ifDiff.min === 360, JSON.stringify(p && [p.ifSame, p.ifDiff]));
const q = r.questions.find(x => x.type === "possible_duplicate");
check("N12 追問含還不確定", q && q.options.includes("還不確定"));
// 明示不同條不誤攔
r = RC.reviewInput("爸爸晚上給肉條30 kcal，阿嬤下午也給肉條30 kcal，是不同條，主食全天80克，3750 kcal/kg");
check("明示不同條不待確認", r.status === "ready" && r.calc.min === 360, r.status + " " + r.headline);
// 3 N5 數量證據
r = RC.reviewInput("妹妹給了兩塊小餅乾，一塊 12 大卡，主食全天 50 克，每 100 克 350 大卡");
check("N5 ready可入帳", r.status === "ready" && r.canWrite === true, r.status);
check("N5 合計199", r.calc.min === 199 && r.calc.max === 199, r.headline);
check("N5 餅乾數量2", r.events.find(e => e.item === "餅乾").qtyMin === 2);
check("N5 事件數2", r.events.length === 2);
console.log(`regression_v3 ${pass}/${pass + fail}`);
process.exit(fail ? 1 : 0);
