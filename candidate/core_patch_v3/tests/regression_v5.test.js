"use strict";
/* V3.2 core v5 回歸：F9/F10 certainty 分離 + 額外六題。
 * 斷言事件數/數量/狀態/canWrite/追問語意/熱量/缺漏原因；失敗非零退出。
 * 結果寫 results/regression_v5.json。離線，無模型呼叫。 */
const fs = require("fs");
const C = require("../review_core.js");
let pass = 0, fail = 0;
const rows = [];
function check(name, cond, detail) {
  rows.push({ name, pass: !!cond, detail: String(detail || "") });
  console.log((cond ? "PASS " : "FAIL ") + name + (cond ? "" : " :: " + detail));
  cond ? pass++ : fail++;
}
const near = (a, b) => a != null && Math.abs(a - b) < 0.01;
const evOf = (r, item) => r.events.find(e => e.item.includes(item));
const positive = r => r.events.filter(e => e.tense === "eaten" && e.certainty !== "confirmed_none");

/* ---- F9 主食缺熱量標示：份量已知、熱量不可換算 ---- */
let r = C.reviewInput("主食全天55克，包裝熱量沒寫，肉乾一條20大卡");
let ev = evOf(r, "主食");
check("F9 事件數/數量", r.events.length === 2 && ev.qtyMin === 55 && ev.unit === "g",
  JSON.stringify(r.events.map(e => e.item + e.qtyMin + e.unit)));
check("F9 certainty非known", ev.certainty === "unknown" && ev.quantityKnown === true &&
  ev.kcalConvertible === false && ev.completeness === "partial",
  JSON.stringify({ c: ev.certainty, q: ev.quantityKnown, k: ev.kcalConvertible }));
check("F9 缺漏原因只缺label", JSON.stringify(ev.missingFields) === '["label"]' &&
  r.unknownItems.length === 1 && r.unknownItems[0].item.includes("主食") &&
  r.unknownItems[0].code === "label_unknown", JSON.stringify(r.unknownItems));
check("F9 小計20/status/canWrite", near(r.calc.min, 20) && near(r.calc.max, 20) &&
  r.status === "partial" && r.canWrite === false, r.status + " " + r.headline);
check("F9 只追問熱量標示不重問份量", r.questions.length === 1 &&
  r.questions[0].type === "label_unknown" && /熱量標示/.test(r.questions[0].question) &&
  /55 克/.test(r.questions[0].question) && !/大概多少/.test(r.questions[0].question),
  JSON.stringify(r.questions));

/* ---- F10 乾糧缺杯重 ---- */
r = C.reviewInput("乾糧一天一杯，包裝3600 kcal/kg，不知道一杯幾克，潔牙棒一根30大卡");
ev = evOf(r, "乾糧");
check("F10 事件數/數量", r.events.length === 2 && ev.qtyMin === 1 && ev.unit === "杯",
  JSON.stringify(r.events.map(e => e.item + e.qtyMin + e.unit)));
check("F10 certainty非known", ev.certainty === "unknown" && ev.quantityKnown === true &&
  ev.kcalConvertible === false && ev.completeness === "partial", ev.certainty);
check("F10 缺漏原因只缺unit_weight", JSON.stringify(ev.missingFields) === '["unit_weight"]' &&
  r.unknownItems.length === 1 && r.unknownItems[0].item.includes("乾糧") &&
  r.unknownItems[0].code === "unit_weight_unknown", JSON.stringify(r.unknownItems));
check("F10 小計30/status/canWrite", near(r.calc.min, 30) && r.status === "partial" &&
  r.canWrite === false, r.status + " " + r.headline);
check("F10 只追問杯重", r.questions.length === 1 &&
  r.questions[0].type === "unit_weight_unknown" && /一杯大概幾克/.test(r.questions[0].question),
  JSON.stringify(r.questions));

/* ---- 六題1 已吃150+預計150（原句未在 v4 包中找到，用等價句） ---- */
r = C.reviewInput("主食40克，3750 kcal/kg，已經吃了，打算再餵一份");
check("六1 已吃150預計150分列", near(r.calc.min, 150) && near(r.calc.plannedMin, 150) &&
  near(r.calc.plannedMax, 150), r.headline);
check("六1 事件時態/數量", r.events.length === 2 &&
  r.events[0].tense === "eaten" && r.events[0].qtyMin === 40 &&
  r.events[1].tense === "planned" && r.events[1].qtyMin === 40 && r.events[1].unit === "g",
  JSON.stringify(r.events.map(e => e.item + e.qtyMin + e.unit + e.tense)));
check("六1 status/canWrite/無追問", r.status === "ready" && r.canWrite === true &&
  r.questions.length === 0 && /預計 150/.test(r.headline), r.status + " " + r.headline);

/* ---- 六題2 每天總量分三餐 324（不乘三） ---- */
r = C.reviewInput("主食每天總量90克，分三餐，3600 kcal/kg");
check("六2 總量90分三餐=324", near(r.calc.min, 324) && near(r.calc.max, 324) &&
  r.events.length === 1 && r.events[0].qtyMin === 90 && r.events[0].basis === "daily",
  r.headline + JSON.stringify(r.events.map(e => e.basis + e.meals)));
check("六2 status/canWrite", r.status === "ready" && r.canWrite === true &&
  r.questions.length === 0, r.status);

/* ---- 六題3 P0 最終否定覆蓋先前計畫 ---- */
r = C.reviewInput("肉乾一條25大卡，本來要餵但後來沒餵");
check("六3 無正向事件不含25", positive(r).length === 0 && near(r.calc.min, 0) &&
  near(r.calc.plannedMin, 0), r.headline + JSON.stringify(r.events.map(e => e.item + e.tense)));
check("六3 confirmed_none/canWrite=false", r.status === "confirmed_none" &&
  r.canWrite === false && evOf(r, "肉乾").certainty === "confirmed_none", r.status);
r = C.reviewInput("主食全天60克，3500 kcal/kg，肉乾一條25大卡本來要餵但後來沒餵");
check("六3b 主食210不含肉乾25/預計0", near(r.calc.min, 210) && near(r.calc.plannedMin, 0) &&
  positive(r).length === 1 && evOf(r, "肉乾").certainty === "confirmed_none", r.headline);
r = C.reviewInput("肉乾一條25大卡，本來打算餵，後來決定不餵了");
check("六3c 變體決定不餵", positive(r).length === 0 && r.canWrite === false &&
  near(r.calc.min, 0), r.status + " " + r.headline);

/* ---- 六題4 P1 同一次待確認，不誤問餐數 ---- */
r = C.reviewInput("小寶吃了乾糧50克，3600 kcal/kg，妹妹說她也餵了，不確定是不是同一餐");
ev = evOf(r, "乾糧");
check("六4 保留第一筆180", r.events.length === 1 && ev.qtyMin === 50 && ev.unit === "g" &&
  near(r.calc.min, 180) && near(r.calc.max, 180), r.headline);
check("六4 basis非per_meal", ev.basis === "daily" && ev.meals === 1,
  JSON.stringify({ basis: ev.basis, meals: ev.meals }));
check("六4 問同一次不問餐數", r.questions.length === 1 &&
  r.questions[0].type === "possible_duplicate" && /同一次/.test(r.questions[0].question) &&
  !r.questions.some(q => q.type === "meals_unknown"), JSON.stringify(r.questions));
check("六4 status/canWrite/不假定妹妹份量", r.status === "needs_confirmation" &&
  r.canWrite === false && !r.events.some(e => e.who === "妹妹") &&
  /未假定/.test(r.headline), r.status + " " + r.headline);

/* ---- 六題5 P0 合吃共食變體 ---- */
for (const [name, text, total] of [
  ["合吃", "兩隻貓合吃一罐濕糧，每罐90大卡，分配不清楚", 90],
  ["分著吃", "兩隻貓分著吃一罐濕糧，每罐90大卡，分配不清楚", 90],
  ["共用", "兩隻貓共用一罐濕糧，每罐90大卡，分配不清楚", 90],
  ["共享", "兩隻貓共享一罐濕糧，每罐90大卡，分配不清楚", 90],
  ["合吃乾糧", "小寶和咪咪合吃乾糧80克，3750 kcal/kg，不知道誰吃多少", 300]
]) {
  r = C.reviewInput(text);
  check("六5 " + name + " 全體" + total + "單隻未知禁寫入",
    r.calc.groupTotal && near(r.calc.groupTotal.min, total) && r.perPet === null &&
    r.calc.perPet === null && r.status === "needs_confirmation" && r.canWrite === false &&
    r.questions.some(q => q.type === "allocation_unknown") &&
    r.events[0].scope === "group" && r.events[0].allocation === "unknown" &&
    r.events[0].certainty === "unknown",
    r.status + " " + r.headline + " " + JSON.stringify(r.calc.groupTotal));
}

/* ---- 六題6 P0 雞肉乾不拆算；真的分開不過度合併 ---- */
r = C.reviewInput("乾糧全天50克，沒看到熱量標示，下午吃雞肉乾兩條，每條20大卡");
check("六6 雞肉乾單一事件已知40", r.events.length === 2 &&
  r.events.filter(e => e.item.includes("雞肉乾")).length === 1 &&
  !r.events.some(e => e.item.trim() === "雞肉" || e.item.trim() === "肉乾") &&
  evOf(r, "雞肉乾").qtyMin === 2 && near(r.calc.min, 40) && !near(r.calc.min, 80),
  r.headline + JSON.stringify(r.events.map(e => e.item + e.qtyMin)));
check("六6 乾糧熱量未知未計入", evOf(r, "乾糧").certainty === "unknown" &&
  JSON.stringify(evOf(r, "乾糧").missingFields) === '["label"]' &&
  r.unknownItems.some(u => u.item.includes("乾糧")) &&
  r.status === "partial" && r.canWrite === false, r.status + " " + r.headline);
r = C.reviewInput("下午吃雞肉兩條，每條20大卡，晚上吃肉乾一條，25大卡");
check("六6b 真分開雞肉+肉乾兩筆65", r.events.length === 2 &&
  !!evOf(r, "雞肉") && !!evOf(r, "肉乾") && near(r.calc.min, 65) &&
  r.status === "ready" && r.canWrite === true,
  r.headline + JSON.stringify(r.events.map(e => e.item + e.qtyMin)));

/* ---- ready 不等同使用者同意 ---- */
r = C.reviewInput("主食全天60克，3500 kcal/kg，零食沒有");
check("ready 確認卡語意", r.status === "ready" && r.canWrite === true &&
  r.confirmationRequired === true && r.readyIsNotConsent === true &&
  r.writePolicy === "confirmation_card_only" &&
  /確認卡/.test(C.renderLine(r)) && /不等同/.test(C.renderLine(r)),
  JSON.stringify({ s: r.status, w: r.writePolicy }));

console.log(`\nregression_v5 ${pass}/${pass + fail}`);
fs.mkdirSync(__dirname + "/../results", { recursive: true });
fs.writeFileSync(__dirname + "/../results/regression_v5.json", JSON.stringify({
  suite: "regression_v5", pass, total: pass + fail,
  note: "F9/F10 certainty 分離 + 額外六題；六題1原句未在 v4 包中找到，用等價句「主食40克，3750 kcal/kg，已經吃了，打算再餵一份」",
  rows
}, null, 2));
process.exit(fail ? 1 : 0);
