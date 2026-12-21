"use strict";
/* V3.2 core v4 回歸：T1 時態 / T4 餐數 / M9 共食 / T6 模型候選合併 / T3 未知保留。
 * mock 模型注入，離線；結構化抽取全題對照本輪未測（無線上權限），mock 另表。
 * 斷言事件/狀態/追問/數值/canWrite；失敗回非 0，結果寫 results/regression_v4.json。 */
const fs = require("fs");
const C = require("../review_core.js");
let pass = 0, fail = 0;
const rows = [];
function check(name, cond, detail, extra) {
  rows.push(Object.assign({ name, pass: !!cond, detail: String(detail || "") }, extra || {}));
  console.log((cond ? "PASS " : "FAIL ") + name + (cond ? "" : " :: " + detail));
  cond ? pass++ : fail++;
}
const near = (a, b) => Math.abs(a - b) < 0.01;
const evOf = (r, item) => r.events.find(e => e.item.includes(item));

/* ---- T1 時態 ---- */
let r = C.reviewInput("主食全天70克，3600 kcal/kg，晚點還要再給肉乾一條，30大卡");
check("T1 已吃252不含預計", near(r.calc.min, 252) && near(r.calc.max, 252), r.headline);
check("T1 planned另列30", near(r.calc.plannedMin, 30) && r.planned.length === 1 && evOf(r, "肉乾").tense === "planned", JSON.stringify(r.calc.plannedMin));
check("T1 status/canWrite/標題", r.status === "ready" && r.canWrite === true && /已吃合計 252/.test(r.headline) && /預計 30/.test(r.headline) && /未計入/.test(r.headline), r.status + " " + r.headline);
check("T1 無多餘追問", r.questions.length === 0, JSON.stringify(r.questions));

r = C.reviewInput("主食全天60克，3500 kcal/kg，準備餵潔牙棒一根，每根40大卡");
check("T1b 準備餵不計入", near(r.calc.min, 210) && near(r.calc.plannedMin, 40) && evOf(r, "潔牙棒").tense === "planned", r.headline);
r = C.reviewInput("明天主食要餵80克，3500 kcal/kg，今天零食沒有");
check("T1c 明天僅預計", r.status === "planned" && r.canWrite === false && near(r.calc.min, 0) && near(r.calc.plannedMin, 280), r.status + " " + r.headline);
r = C.reviewInput("主食全天60克，3500 kcal/kg，肉乾沒有給");
check("T1d 否定confirmed_none", near(r.calc.min, 210) && near(r.calc.plannedMin, 0) &&
  r.events.some(e => e.certainty === "confirmed_none" && e.item.includes("肉乾")), r.headline + JSON.stringify(r.events.map(e => e.item + e.certainty)));
r = C.reviewInput("肉乾一條30大卡已經給了，更正還沒給，晚點才要給，主食全天70克，3600 kcal/kg");
check("T1e 更正改預計", near(r.calc.min, 252) && near(r.calc.plannedMin, 30) && evOf(r, "肉乾").tense === "planned" && evOf(r, "肉乾").corrected === true, r.headline);

/* ---- T4 餐數 ---- */
r = C.reviewInput("乾糧每餐25克，一天3餐，包裝每公斤3600大卡");
const t4ev = evOf(r, "乾糧");
check("T4 每餐25克一天3餐=270", near(r.calc.min, 270) && near(r.calc.max, 270), r.headline);
check("T4 basis/meals綁定", t4ev.basis === "per_meal" && t4ev.meals === 3 && t4ev.qtyMin === 25, JSON.stringify(t4ev));
check("T4 status/canWrite", r.status === "ready" && r.canWrite === true && /270/.test(r.headline), r.status + " " + r.headline);
r = C.reviewInput("乾糧每餐25克，包裝3600 kcal/kg");
check("T4b 每餐餐數不明追問不猜", r.status === "needs_confirmation" && r.canWrite === false &&
  r.questions.some(q => q.type === "meals_unknown") && near(r.calc.min, 0), r.status + " " + r.headline);

/* ---- M9 共食 ---- */
r = C.reviewInput("小寶跟咪咪一起吃主食100克，3750 kcal/kg，不知道誰吃多少");
check("M9 全體合計375", r.calc.groupTotal && near(r.calc.groupTotal.min, 375) && near(r.calc.groupTotal.max, 375), JSON.stringify(r.calc.groupTotal) + " " + r.headline);
check("M9 status/canWrite/perPet", r.status === "needs_confirmation" && r.canWrite === false && r.calc.perPet === null, r.status);
check("M9 個別未知追問", r.questions.some(q => q.type === "allocation_unknown") &&
  evOf(r, "主食").scope === "group" && evOf(r, "主食").allocation === "unknown", JSON.stringify(r.questions));
check("M9 標題與LINE兩列", /全體合計 375/.test(r.headline) && /整碗/.test(C.renderLine(r)) && /個別/.test(C.renderLine(r)), r.headline + " | " + C.renderLine(r));

/* ---- T6 / T3 模型候選合併（mock，形狀同既有 extract 離線重播） ---- */
const t6text = "主食全天50克，3600 kcal/kg，偷吃了半塊鬆餅，每塊60大卡";
const t6cand = [
  { item: "主食", who: null, when: "全天", unit: "g", basis: "daily", freq: "daily", cat: "main", raw: "主食全天50克，3600 kcal/kg", warning: null, label: "3600 kcal/kg", qmin: 50, qmax: 50, meals: null, grams: null },
  { item: "鬆餅", who: null, when: null, unit: "塊", basis: null, freq: "daily", cat: "treat", raw: "偷吃了半塊鬆餅，每塊60大卡", warning: null, label: "每塊60大卡", qmin: 0.5, qmax: 0.5, meals: null, grams: null }
];
const asModel = cands => () => ({ events: cands.map(e => Object.assign({}, e, { qtyMin: e.qmin, qtyMax: e.qmax, evidence: { quote: e.raw } })) });

r = C.reviewInput(t6text, { modelCall: asModel(t6cand) });
check("T6 合併後210", near(r.calc.min, 210) && near(r.calc.max, 210) && r.calc.unknown.length === 0, r.headline);
check("T6 替換未知不重複加總", r.events.length === 2 && evOf(r, "鬆餅").qtyMin === 0.5 &&
  evOf(r, "鬆餅").kcalPerUnit === 60 && evOf(r, "鬆餅").source === "model_merged", JSON.stringify(r.events.map(e => e.item + e.qtyMin)));
check("T6 status/canWrite/追問", r.status === "ready" && r.canWrite === true && r.route === "model" && r.questions.length === 0, r.status + "/" + r.route);
check("T6 採納與重複紀錄", r.model.adopted.length === 1 && r.model.adopted[0].item === "鬆餅" &&
  r.model.duplicates.some(d => d.item === "主食"), JSON.stringify(r.model));

r = C.reviewInput(t6text);
check("T6 無模型保留未知180", r.status === "partial" && r.canWrite === false && near(r.calc.min, 180) &&
  r.calc.unknown.length === 1 && r.route === "fallback", r.status + "/" + r.route + " " + r.headline);

const t3text = "乾糧全天40克，3500 kcal/kg，偷吃了一些蛋糕，我不知道多少";
const t3cand = [
  { item: "乾糧", who: null, when: "全天", unit: "克", basis: "daily", freq: "daily", cat: "main", raw: "乾糧全天40克", warning: null, label: "3500 kcal/kg", qmin: 40, qmax: 40, meals: null, grams: 1 },
  { item: "蛋糕", who: null, when: null, unit: null, basis: null, freq: "daily", cat: "treat", raw: "偷吃了一些蛋糕，我不知道多少", warning: "食用量未知", label: null, qmin: null, qmax: null, meals: null, grams: null }
];
r = C.reviewInput(t3text, { modelCall: asModel(t3cand) });
check("T3 蛋糕未知保留140", r.status === "partial" && r.canWrite === false && near(r.calc.min, 140) &&
  !!evOf(r, "蛋糕") && evOf(r, "蛋糕").certainty === "unknown" && evOf(r, "蛋糕").kcalPerUnit == null, r.headline);
check("T3 未採納未知候選", r.model.adopted.length === 0 && r.model.remainingUnknown.some(u => u.item === "蛋糕") &&
  r.questions.some(q => q.type === "unknown_food"), JSON.stringify(r.model));

/* 衝突：模型主食份量與原文證據衝突，不默默選一方 */
const conflictCand = [
  Object.assign({}, t6cand[0], { qmin: 60, qmax: 60 }),
  t6cand[1]
];
r = C.reviewInput(t6text, { modelCall: asModel(conflictCand) });
check("衝突 主食60與證據50衝突待確認", r.status === "needs_confirmation" && r.canWrite === false &&
  r.model.conflicts.length >= 1 && r.questions.some(q => q.type === "model_conflict"), r.status + " " + JSON.stringify(r.model.conflicts));
check("衝突 本地值不被覆寫", evOf(r, "主食").qtyMin === 50, JSON.stringify(evOf(r, "主食").qtyMin));

/* 衝突/證據不足：標示不在原文 */
const badLabelCand = [t6cand[0], Object.assign({}, t6cand[1], { label: "每塊80大卡" })];
r = C.reviewInput(t6text, { modelCall: asModel(badLabelCand) });
check("衝突 標示80與原文60衝突不採納待確認", r.status === "needs_confirmation" && r.canWrite === false && near(r.calc.min, 180) &&
  r.model.adopted.length === 0 && r.model.rejected.length >= 1, r.headline + JSON.stringify(r.model.rejected));

/* 份量證據衝突：半塊說成一塊 */
const badQtyCand = [t6cand[0], Object.assign({}, t6cand[1], { qmin: 1, qmax: 1 })];
r = C.reviewInput(t6text, { modelCall: asModel(badQtyCand) });
check("衝突 半塊誤報一塊不採納待確認", r.status === "needs_confirmation" && r.canWrite === false && near(r.calc.min, 180) && r.model.adopted.length === 0, r.headline);

/* 漏項：模型只回主食，漏掉鬆餅，本地未知不得消失 */
r = C.reviewInput(t6text, { modelCall: asModel([t6cand[0]]) });
check("漏項 模型漏鬆餅保留未知", r.status === "partial" && near(r.calc.min, 180) &&
  r.model.missed.some(m => m.item === "鬆餅") && !!evOf(r, "鬆餅"), r.headline + JSON.stringify(r.model.missed));

/* 重複候選：鬆餅回兩次、主食重複，不得重複加總 */
r = C.reviewInput(t6text, { modelCall: asModel([t6cand[0], t6cand[1], t6cand[1], t6cand[0]]) });
check("重複候選 不重複加總210", near(r.calc.min, 210) && r.events.length === 2 && r.model.duplicates.length >= 2,
  r.headline + JSON.stringify(r.model.duplicates));

/* 本地漏項、模型補上：直接測 merge API（候選證據完整才新增） */
const base = C.reviewInput("主食全天50克，3600 kcal/kg，下午給了布丁一個，每個45大卡");
const merged = C.mergeModelCandidates(base.events.filter(e => e.item.includes("主食")),
  "主食全天50克，3600 kcal/kg，下午給了布丁一個，每個45大卡",
  [{ item: "布丁", unit: "個", qtyMin: 1, qtyMax: 1, label: "每個45大卡", cat: "treat",
     evidence: { quote: "下午給了布丁一個，每個45大卡" } }]);
check("漏項 本地漏模型補採納新增", merged.adopted.length === 1 && merged.adopted[0].action === "adopted_new" &&
  near(merged.calc.min, 225), JSON.stringify(merged.adopted) + " " + merged.calc.min);

/* 預計 + 模型合併：採納但仍不計入已吃 */
r = C.reviewInput("主食全天50克，3600 kcal/kg，晚點準備餵半塊鬆餅，每塊60大卡",
  { modelCall: asModel([{ item: "鬆餅", unit: "塊", basis: null, cat: "treat",
      raw: "晚點準備餵半塊鬆餅，每塊60大卡", label: "每塊60大卡", qmin: 0.5, qmax: 0.5 }]) });
check("預計合併 採納為planned不計入", near(r.calc.min, 180) && near(r.calc.plannedMin, 30) &&
  evOf(r, "鬆餅").tense === "planned" && r.status === "ready", r.headline);

console.log(`\nregression_v4 ${pass}/${pass + fail}`);
fs.mkdirSync(__dirname + "/../results", { recursive: true });
fs.writeFileSync(__dirname + "/../results/regression_v4.json", JSON.stringify({
  suite: "regression_v4", pass, total: pass + fail,
  structuredExtractAll: { status: "未測", reason: "本輪無線上權限；mock 模型注入另表，不宣稱線上抽取成績" },
  mockModel: "mock 注入（候選形狀同既有 extract 離線重播），非本輪線上呼叫",
  rows
}, null, 2));
process.exit(fail ? 1 : 0);
