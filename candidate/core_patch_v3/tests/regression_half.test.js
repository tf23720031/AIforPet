"use strict";
/* V6 凍結前修正回歸：數量+量詞+半。斷言事件數/份量/單位/單價來源/原文位置/狀態/canWrite。 */
const assert = require("node:assert/strict");
const C = require("../review_core.js");
let pass = 0, fail = 0;
function check(name, fn) {
  try { fn(); pass++; console.log("PASS", name); }
  catch (e) { fail++; console.log("FAIL", name, e.message); }
}
function one(text, qty, unit, kcalPerUnit, total) {
  const r = C.reviewInput(text);
  assert.equal(r.status, "ready", r.headline);
  assert.equal(r.canWrite, true);
  assert.equal(r.events.length, 1);
  const e = r.events[0];
  assert.equal(e.qtyMin, qty); assert.equal(e.qtyMax, qty); assert.equal(e.unit, unit);
  assert.equal(e.kcalPerUnit, kcalPerUnit);
  assert.equal(r.calc.min, total); assert.equal(r.calc.max, total);
  assert.ok(e.quantityEvidence && text.slice(e.quantityEvidence.start, e.quantityEvidence.end) === e.quantityEvidence.quote, "數量引句定位");
  assert.ok(e.labelEvidence && text.slice(e.labelEvidence.start, e.labelEvidence.end) === e.labelEvidence.quote, "單價來源定位");
  return r;
}
check("G11 一罐半+乾糧=210", () => {
  const r = C.reviewInput("濕糧一天一罐半，每罐90大卡，乾糧20克，3750 kcal/kg");
  assert.equal(r.status, "ready"); assert.equal(r.calc.min, 210); assert.equal(r.events.length, 2);
  assert.equal(r.events[0].qtyMin, 1.5); assert.equal(r.events[0].quantityEvidence.quote, "一天一罐半");
});
check("一罐半=135", () => one("濕糧一罐半，每罐90大卡", 1.5, "罐", 90, 135));
check("兩罐半=225", () => one("濕糧兩罐半，每罐90大卡", 2.5, "罐", 90, 225));
check("一條半=30", () => one("肉乾一條半，每條20大卡", 1.5, "條", 20, 30));
check("1.5罐=135", () => one("濕糧1.5罐，每罐90大卡", 1.5, "罐", 90, 135));
check("半罐=45", () => one("濕糧半罐，每罐90大卡", 0.5, "罐", 90, 45));
check("品項前一罐半=135", () => one("一罐半濕糧，每罐90大卡", 1.5, "罐", 90, 135));
check("兩塊半=30", () => one("餅乾兩塊半，每塊12大卡", 2.5, "塊", 12, 30));
check("一罐半小時前不合併時間", () => one("濕糧一罐半小時前餵的，每罐90大卡", 1, "罐", 90, 90));
check("一罐，半罐沒吃完禁硬湊", () => {
  const r = C.reviewInput("濕糧一罐，半罐沒吃完，每罐90大卡");
  assert.notEqual(r.status, "ready"); assert.equal(r.canWrite, false);
  assert.ok(r.questions.some(q => q.type === "leftover_unknown"), "須追問實際吃多少");
  assert.notEqual(r.calc.min, 135);
});
console.log(`regression_half: ${pass}/${pass + fail} 通過`);
process.exit(fail ? 1 : 0);
