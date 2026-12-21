"use strict";
/* feeding_parser 測試：12 標準題 + 12 邊界題 + 10 自創變體。node feeding_parser.test.js */
const P = require('../feeding_parser.js');
let pass = 0, fail = 0;
const failures = [];
function check(id, cond, detail) {
  if (cond) { pass++; console.log(`PASS ${id}`); }
  else { fail++; failures.push({ id, detail }); console.log(`FAIL ${id} ${detail || ""}`); }
}
function near(a, b, tol = 1.01) { return Math.abs(a - b) <= tol; }
function parse(t) { return P.parseFeedingText(t, { speaker: "我" }); }

/* ===== 12 標準題 ===== */
let r = parse("小寶早晚各吃 40 克測試主食 A（包裝標示 3,750 kcal/kg），下午我給一條測試肉乾（25 kcal/條），沒有其他食物，全部吃完。");
check("1-1", near(r.calc.min, 325) && near(r.calc.max, 325) && !r.calc.hasUnknown, r.headline);

r = parse("花花一天吃測試主食 B 共 60 克（3,400 kcal/kg），分兩餐。晚上爸爸給一根測試潔牙骨（40 kcal/根）。都吃完了。");
check("1-2", near(r.calc.min, 244), r.headline);

r = parse("小寶吃測試主食 A（3,750 kcal/kg），我餵 40 克，早晚餵。零食沒有。");
const basisQ = r.questions.find(q => q.type === "basis_ambiguous");
const answered = basisQ ? P.applyBasisAnswer(r.events, basisQ.eventId, "每餐 40 克", 2) : null;
check("2-1", !!basisQ && answered && near(answered.calc.min, 300), r.headline);

r = parse("小寶每天吃一杯測試主食 C，包裝只寫 3,600 kcal/kg，杯子是買飼料送的，沒秤過。其他沒吃。");
check("2-2", r.calc.counted.length === 0 && r.calc.hasUnknown && /無法估算/.test(r.headline), r.headline);

r = parse("小寶主食測試 A 早晚各 40 克（3,750 kcal/kg）。爸爸睡前給一根測試潔牙骨（40 kcal/根）。我晚間點心欄位也勾了一根潔牙骨。");
const dupQ = r.questions.find(q => q.type === "possible_duplicate");
const resolved = dupQ ? P.resolveDuplicate(r.events, dupQ.eventIds[0], dupQ.eventIds[1], true) : null;
check("3-1", !!dupQ && near(dupQ.ifSame.min, 340) && dupQ.ifDiff && near(dupQ.ifDiff.min, 380) &&
  resolved && near(resolved.calc.min, 340), r.headline);

r = parse("小寶主食測試 A 早晚各 40 克（3,750 kcal/kg）。阿嬤下午給一條測試肉乾（25 kcal/條），爸爸晚上給一條測試肉條（30 kcal/條），名字很像但不是同一種。");
check("3-2", near(r.calc.min, 355) && r.calc.pending.length === 0, r.headline);

r = parse("小寶主食測試 D 每天 80 克，包裝寫 350 kcal/100g。零食測試餅乾每天 2 片，包裝寫 3,200 kcal/kg，沒寫每片幾克。");
check("4-1", near(r.calc.min, 280) && r.calc.hasUnknown, r.headline);

r = parse("花花主食測試 E 每天 50 克，包裝寫每份 30 克、每份 105 kcal。零食測試肉泥每天半條，包裝寫 12 kcal/條。");
check("4-2", near(r.calc.min, 181), r.headline);

r = parse("小寶主食測試 A 早晚各 40 克（3,750 kcal/kg）。阿嬤偶爾給測試肉乾（25 kcal/條），大概一到兩條，幾天給一次我不知道。");
check("5-1", near(r.calc.min, 300) && near(r.calc.occMin, 25) && near(r.calc.occMax, 50) &&
  !r.questions.some(q => q.type === "frequency_unknown"), r.headline);

r = parse("小寶主食測試 A 早晚各 40 克（3,750 kcal/kg）。家人有時餵餐桌上的雞肉一小塊，沒秤、沒包裝，不知道多少。");
check("5-2", near(r.calc.min, 300) && r.calc.hasUnknown, r.headline);

r = parse("小寶測試主食 A 每餐 40 克、一天兩餐（3,750 kcal/kg），零食測試肉乾一條 25 kcal。");
const corr = P.applyCorrection(r.events, "我講錯了，40 克是全天總量，不是每餐。");
check("6-1", near(r.calc.min, 325) && corr && near(corr.after.min, 175) && corr.changes.length > 0,
  `${r.headline} / ${corr && corr.text}`);

r = parse("小寶現在吃測試主食 A 每天 80 克（3,750 kcal/kg），零食測試潔牙骨一根 40 kcal。想換成測試主食 F（3,500 kcal/kg），一樣餵 80 克，會差多少？");
check("6-2", near(r.calc.min, 340) && r.scenario && near(r.scenario.afterTotal, 320) && near(r.scenario.diff, -20),
  `${r.headline} scenario=${JSON.stringify(r.scenario)}`);

/* ===== 12 邊界題 ===== */
r = parse("小寶主食早晚各半杯，一杯大概 80 克，包裝 3,750 kcal/kg，零食沒有。");
check("B1 半杯換算", near(r.calc.min, 300), r.headline);

r = parse("小寶主食一天 80 克（3,750 kcal/kg），阿嬤給一條肉乾 25 kcal，爸爸也給一條肉乾 25 kcal，不知道是不是同一條。");
check("B2 同名兩情境", r.calc.pending.length === 1 && near(r.calc.pending[0].ifSame.min, 325) &&
  near(r.calc.pending[0].ifDiff.min, 350), r.headline);

r = parse("小寶主食早晚各 40 克（3,750 kcal/kg），今天只吃一半，肉乾一條 25 kcal 全部吃完。");
check("B3 只吃一半", near(r.calc.min, 175), r.headline);

r = parse("小寶主食每餐 40 克一天兩餐（3,750 kcal/kg），媽媽說零食大概 20 到 30 大卡，沒看包裝。");
check("B4 零食區間", near(r.calc.min, 320) && near(r.calc.max, 330), r.headline);

r = parse("小寶主食早晚各 40 克（3,750 kcal/kg），弟弟偷餵三塊餅乾，餅乾一塊 10 kcal。");
check("B5 偷餵餅乾", near(r.calc.min, 330) && r.events.filter(e => e.item.includes("餅乾")).length === 1, r.headline);

r = parse("小寶跟咪咪一起吃，測試主食 A 一天共 160 克（3,750 kcal/kg），不知道誰吃多少。");
check("B6 多寵不平分", r.calc.counted.length === 0 && r.calc.hasUnknown, r.headline);

r = parse("小寶主食測試 A 早晚各 40 克（3,750 kcal/kg），昨天阿嬤給一條肉乾 25 kcal，今天沒有。");
check("B7 昨天不計入", near(r.calc.min, 300), r.headline);

r = parse("小寶主食測試 A 早晚各 40 克（3,750 kcal/kg），零食潔牙骨半根，整根 40 kcal。");
check("B8 半根潔牙骨", near(r.calc.min, 320), r.headline);

r = parse("小寶吃濕糧一罐 85 克，包裝寫 85 kcal/罐，一天一罐，乾糧測試 A 30 克（3,750 kcal/kg）。");
check("B9 濕乾混合", near(r.calc.min, 197.5), r.headline);

r = parse("小寶主食測試 A 早晚各 40 克（3,750 kcal/kg），阿嬤說有餵零食但忘記餵什麼。");
check("B10 忘記餵什麼", near(r.calc.min, 300) && r.calc.hasUnknown, r.headline);

r = parse("小寶主食測試 A 每餐 40 克一天三餐（3,750 kcal/kg），零食沒有。");
check("B11 三餐", near(r.calc.min, 450), r.headline);

r = parse("小寶主食測試 A 早晚各 40 克（3,750 kcal/kg），爸爸晚上給肉條 30 kcal，阿嬤下午也給肉條 30 kcal，是不同條。");
check("B12 不同條不誤判", near(r.calc.min, 360) && r.calc.pending.length === 0, r.headline);

/* ===== 10 自創變體 ===== */
r = parse("小寶早晚各吃四十克主食（3,750 kcal/kg），我給一條肉乾（25 kcal/條）。");
check("V1 中文數字", near(r.calc.min, 325), r.headline);

r = parse("爸爸晚上先給一條肉條 30 kcal，小寶主食早晚各 40 克（3,750 kcal/kg）。");
check("V2 順序顛倒", near(r.calc.min, 330), r.headline);

r = parse("小寶濕糧一天半罐，包裝 90 kcal/罐，乾糧每天 40 克（3,500 kcal/kg）。");
check("V3 半罐濕糧", near(r.calc.min, 185), r.headline);

r = parse("小寶主食每天 75 克，每 100 克 360 大卡，起司一塊 15 大卡。");
check("V4 每100克寫法", near(r.calc.min, 285), r.headline);

r = parse("小寶主食每天 80 克（3,750 kcal/kg），弟弟偷餵五片餅乾，餅乾每片 5 克，包裝 3,200 kcal/kg。");
check("V5 片重已知可換算", near(r.calc.min, 380), r.headline);

r = parse("小寶主食早晚各 40 克（3,750 kcal/kg），阿嬤偶爾給兩到三條肉乾，一條 25 kcal。");
check("V6 偶爾區間", near(r.calc.min, 300) && near(r.calc.occMin, 50) && near(r.calc.occMax, 75), r.headline);

r = parse("小寶主食一餐 30 克一天三餐（4,000 kcal/kg），潔牙骨半根，整根 40 kcal。");
check("V7 三餐加半根", near(r.calc.min, 380), r.headline);

r = parse("小寶主食早晚各 40 克（3,750 kcal/kg），家人給一小塊蘋果，沒秤。");
check("V8 無標示蘋果保留未知", near(r.calc.min, 300) && r.calc.hasUnknown, r.headline);

r = parse("小寶主食每天三分之二杯，一杯 90 克，包裝 3,600 kcal/kg。");
check("V9 分數杯量", near(r.calc.min, 216), r.headline);

r = parse("小寶主食每餐 40 克一天兩餐（3,750 kcal/kg），肉乾一條 25 kcal。");
const corr2 = P.applyCorrection(r.events, "更正，主食應該是 35 克。");
check("V10 改口改克數", near(r.calc.min, 325) && corr2 && near(corr2.after.min, 287.5),
  `${r.headline} / ${corr2 && corr2.text}`);

r = parse("小寶早晚各吃40克主食，包裝寫3750，下午我給一條肉乾，25大卡那種。");
check("V11 無單位密度推定並追問", near(r.calc.min, 325) && !r.calc.hasUnknown &&
  r.questions.some(q => q.type === "label_unit_inferred" && /3750 kcal\/kg/.test(q.question)) &&
  r.events[0].certainty === "medium", `${r.headline} questions=${JSON.stringify(r.questions)}`);

/* 額外：極端數字與負數攔截（不計入 35 題分母，單獨列） */
r = parse("小寶主食每天 99,999 克（3,750 kcal/kg）。");
check("X1 極端克數攔截", r.calc.counted.length === 0 && /異常/.test(r.headline), r.headline);
r = parse("小寶主食每天 -40 克（3,750 kcal/kg）。");
check("X2 負數攔截", r.calc.counted.length === 0, r.headline);

console.log(`\n總計 ${pass}/${pass + fail} 通過（35 題 + 2 攔截檢查）`);
if (failures.length) {
  console.log("失敗：", JSON.stringify(failures, null, 2));
  process.exitCode = 1;
}
