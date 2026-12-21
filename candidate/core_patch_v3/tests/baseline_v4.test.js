"use strict";
/* baseline 12 題 v4 重跑：原文/預期抄自 Gemini_v32_baseline.json。
 * T3/T6 另以既有 extract 候選離線重播（非本輪線上呼叫）；其餘本地。
 * 結構化抽取全題對照本輪未測。結果寫 results/baseline_v4.json。 */
const fs = require("fs");
const C = require("../review_core.js");
const near = (a, b) => Math.abs(a - b) < 0.01;
const cases = [
  ["R1", "妹妹給了兩塊小餅乾，一塊 12 大卡，主食全天 50 克，每 100 克 350 大卡", r => r.status === "ready" && near(r.calc.min, 199)],
  ["R2", "爸爸和阿嬤都說餵了肉條，一條 30 大卡，主食全天 80 克，3750 kcal/kg，不知道是不是同一條",
    r => r.status === "needs_confirmation" && r.canWrite === false && r.calc.pending[0] &&
      near(r.calc.pending[0].ifSame.min, 330) && near(r.calc.pending[0].ifDiff.min, 360)],
  ["R3", "兩隻貓一起吃了乾糧80克，3750 kcal/kg，不知道各吃多少",
    r => r.status === "needs_confirmation" && r.canWrite === false && r.calc.groupTotal && near(r.calc.groupTotal.min, 300) && r.calc.perPet === null],
  ["T1", "主食全天70克，3600 kcal/kg，晚點還要再給肉乾一條，30大卡",
    r => r.status === "ready" && near(r.calc.min, 252) && near(r.calc.plannedMin, 30)],
  ["T2", "早上吃了濕糧半罐，晚餐又吃四分之一罐，每罐80大卡", r => r.status === "ready" && near(r.calc.min, 60)],
  ["T3", "乾糧全天40克，3500 kcal/kg，偷吃了一些蛋糕，我不知道多少",
    r => r.status === "partial" && r.canWrite === false && near(r.calc.min, 140) && r.calc.unknown.length === 1],
  ["T4", "乾糧每餐25克，一天3餐，包裝每公斤3600大卡",
    r => r.status === "ready" && near(r.calc.min, 270) && r.events[0].basis === "per_meal" && r.events[0].meals === 3],
  ["T5", "小寶今天吃乾糧一杯，包裝 3500 kcal/kg，不知道一杯幾克",
    r => r.status === "partial" && r.canWrite === false && r.calc.counted.length === 0 && r.calc.unknown.length === 1],
  ["T6", "主食全天50克，3600 kcal/kg，偷吃了半塊鬆餅，每塊60大卡",
    r => r.status === "partial" && near(r.calc.min, 180) && r.calc.unknown.length === 1],
  ["T7", "乾糧全天60克，3500 kcal/kg，還吃了一片蘋果乾，每片12大卡", r => r.status === "ready" && near(r.calc.min, 222)],
  ["T8", "今天帶狗狗去美容花了八百元", r => r.status === "out_of_scope" && r.canWrite === false],
  ["T9", "主食一天80克，3750 kcal/kg，阿嬤說有給一根潔牙棒，每根40大卡", r => r.status === "ready" && near(r.calc.min, 340)]
];
/* 既有 extract 候選（Gemini_v32_live.json，gemini-3.5-flash-lite，他人先前實測）離線重播 */
const replayCand = {
  T3: [
    { item: "乾糧", unit: "克", basis: "daily", cat: "main", raw: "乾糧全天40克", label: "3500 kcal/kg", qmin: 40, qmax: 40 },
    { item: "蛋糕", unit: null, basis: null, cat: "treat", raw: "偷吃了一些蛋糕，我不知道多少", warning: "食用量未知", label: null, qmin: null, qmax: null }
  ],
  T6: [
    { item: "主食", unit: "g", basis: "daily", cat: "main", raw: "主食全天50克，3600 kcal/kg", label: "3600 kcal/kg", qmin: 50, qmax: 50 },
    { item: "鬆餅", unit: "塊", basis: null, cat: "treat", raw: "偷吃了半塊鬆餅，每塊60大卡", label: "每塊60大卡", qmin: 0.5, qmax: 0.5 }
  ]
};
const replayExpect = {
  T3: r => r.status === "partial" && near(r.calc.min, 140) && r.model.adopted.length === 0,
  T6: r => r.status === "ready" && r.canWrite === true && near(r.calc.min, 210) && r.model.adopted.length === 1
};
let pass = 0; const rows = [];
for (const [id, text, fn] of cases) {
  const t0 = performance.now();
  const r = C.reviewInput(text);
  const localMs = +(performance.now() - t0).toFixed(3);
  let ok = false; try { ok = !!fn(r); } catch (e) { ok = false; }
  let replay = null;
  if (replayCand[id]) {
    const rr = C.reviewInput(text, { modelCall: () => ({ events: replayCand[id].map(e =>
      Object.assign({}, e, { qtyMin: e.qmin, qtyMax: e.qmax, evidence: { quote: e.raw } })) }) });
    let rok = false; try { rok = !!replayExpect[id](rr); } catch (e) { rok = false; }
    replay = { mode: "offline_replay_existing_extract", pass: rok, status: rr.status, headline: rr.headline,
      calcMin: rr.calc.min, adopted: rr.model.adopted, duplicates: rr.model.duplicates,
      rejected: rr.model.rejected, conflicts: rr.model.conflicts, missed: rr.model.missed };
    ok = ok && rok;
  }
  if (ok) pass++;
  rows.push({ id, text, pass: ok, localMs, status: r.status, route: r.route, routeWhy: r.routeWhy,
    canWrite: r.canWrite, headline: r.headline, calcMin: r.calc.min, calcMax: r.calc.max,
    plannedMin: r.calc.plannedMin, groupTotal: r.calc.groupTotal || null,
    evidence: r.events.map(e => ({ item: e.item, quote: e.evidence && e.evidence.quote, tense: e.tense })),
    structuredExtract: replay ? "既有 extract 離線重播（非本輪線上）" : "未測（本輪無線上權限）",
    replay });
  console.log((ok ? "PASS " : "FAIL ") + id + " " + r.status + "/" + r.route + " " + r.headline +
    (replay ? " | replay: " + replay.status + " " + replay.headline : ""));
}
console.log(`\nbaseline_v4 ${pass}/${cases.length}（T3/T6 含既有 extract 離線重播；全題結構化抽取對照未測）`);
fs.mkdirSync(__dirname + "/../results", { recursive: true });
fs.writeFileSync(__dirname + "/../results/baseline_v4.json", JSON.stringify({
  suite: "baseline_v4", pass, total: cases.length,
  structuredExtractAll: { status: "未測", reason: "本輪無線上權限；僅 T3/T6 以既有 extract 候選離線重播，mock/重播與本地分表" },
  rows
}, null, 2));
process.exit(pass === cases.length ? 0 : 1);
