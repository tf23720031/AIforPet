const C = require('../review_core.js');
let pass=0, fail=0; const results=[];
function check(name, cond, detail){ results.push({name, pass:!!cond, detail:String(detail||'')});
  console.log((cond?'PASS ':'FAIL ')+name+(cond?'':' :: '+detail)); cond?pass++:fail++; }
const R = t => C.reviewInput(t);

// 1 325 → 更正 175 保留肉乾 + 冪等
let r1 = R('小寶主食測試 A 每餐40克一天兩餐（3,750 kcal/kg），肉乾一條25 kcal');
check('A1 325', /325/.test(r1.headline), r1.headline);
let corr = C.applyCorrection(r1.events, '更正，40克是全天總量', {});
check('A1b 更正175保留肉乾', corr && /175/.test(corr.audit.afterHeadline) && corr.events.some(e=>/肉乾/.test(e.item)), corr&&corr.audit.afterHeadline);
let corr2 = C.applyCorrection(corr.events, '更正，40克是全天總量', {appliedKeys: corr.appliedKeys});
check('A1c 冪等不重複入帳', corr2.duplicate===true, JSON.stringify(corr2.duplicate));
// 2 歧義追問
let r2 = R('小寶主食測試 A 40克早晚餵（3,750 kcal/kg）');
check('A2 追問不給唯一總量', r2.status==='needs_confirmation' && r2.questions.some(q=>q.type==='basis_ambiguous'), r2.status+' '+r2.headline);
// 3 半杯
let r3 = R('小寶主食測試 A 早晚各半杯，一杯約80克（3,750 kcal/kg）');
check('A3 半杯約300', /300/.test(r3.headline), r3.headline);
let r3b = R('小寶主食測試 A 早晚各半杯（3,750 kcal/kg）');
check('A3b 缺杯重未知', r3b.status!=='ready' && !/300/.test(r3b.headline), r3b.status+' '+r3b.headline);
// 4 同名兩情境
let r4 = R('小寶主食測試 A 早晚各40克（3,750 kcal/kg），爸爸給一條肉乾25 kcal，阿嬤也給一條肉乾25 kcal，不知道是不是同一條');
check('A4 325/350', JSON.stringify(r4.calc.pending).includes('325') && JSON.stringify(r4.calc.pending).includes('350'), JSON.stringify(r4.calc.pending));
// 5 不同種 355
let r5 = R('小寶主食測試 A 早晚各40克（3,750 kcal/kg），肉乾一條25 kcal，肉條一條30 kcal，跟肉乾不一樣');
check('A5 355', /355/.test(r5.headline), r5.headline);
// 6 只吃一半 175
let r6 = R('小寶主食測試 A 早晚各40克（3,750 kcal/kg），今天只吃一半，肉乾一條25 kcal吃完');
check('A6 175', /175/.test(r6.headline), r6.headline);
// 7 區間 320-330
let r7 = R('小寶主食測試 A 早晚各40克（3,750 kcal/kg），媽媽說零食大概20到30大卡，沒有包裝');
check('A7 320-330', /320/.test(r7.headline)&&/330/.test(r7.headline), r7.headline);
// 8 197.5 精度
let r8 = R('小寶濕糧一罐85克，包裝寫85 kcal/罐，一天一罐，乾糧測試 A 30克（3,750 kcal/kg）');
check('A8 197.5保留', Math.abs((r8.calc.min)-197.5)<0.01, r8.calc.min+' '+r8.headline);
// 9 偶爾不重問頻率
let r9 = R('小寶主食測試 A 早晚各40克（3,750 kcal/kg），偶爾給1到2條肉乾，一條25 kcal，幾天給一次不知道');
check('A9 300或325-350不重問', /300/.test(r9.headline) && !r9.questions.some(q=>/幾天/.test(q.question)), r9.headline+' '+JSON.stringify(r9.questions));
// 10 共食不平分不給600單隻
let r10 = R('小寶跟咪咪一起吃，測試主食 A 一天共160克（3,750 kcal/kg），不知道誰吃多少');
check('A10 禁600單隻', !/當天合計 600/.test(r10.headline), r10.headline);
// 11 忘記品項
let r11 = R('小寶主食測試 A 早晚各40克（3,750 kcal/kg），阿嬤說有餵零食但忘記餵什麼');
check('A11 已知小計+未計入', r11.status==='partial' && /300/.test(r11.headline), r11.status+' '+r11.headline);
// 12 非餵食/過量/負數
check('A12a 非餵食', R('今天天氣很好').status==='out_of_scope', R('今天天氣很好').status);
check('A12b 過量拒絕', R('小寶主食99999克（3,750 kcal/kg）').status==='invalid', R('小寶主食99999克（3,750 kcal/kg）').status);
check('A12c 負數拒絕', R('小寶主食-40克（3,750 kcal/kg）').status==='invalid', R('小寶主食-40克（3,750 kcal/kg）').status);
// 13 兩端一致
let t13='小寶主食測試 A 早晚各40克（3,750 kcal/kg），肉乾一條25 kcal，肉條一條30 kcal，跟肉乾不一樣';
let web=C.renderWeb(R(t13)), line=C.renderLine(R(t13));
check('A13 兩端一致355', /355/.test(web.headline)&&/355/.test(line)&&web.status===R(t13).status, web.headline+' | '+line.split('\n')[0]);
// petNutritionV2 唯讀
let store={_:{petNutritionV2:JSON.stringify({pets:[{name:'小寶'}]})},getItem(k){return this._[k]||null}};
let v2=C.readPetNutritionV2(store);
check('V2相容讀取不覆寫', v2.found && v2.data.pets[0].name==='小寶' && store._.petNutritionV2.includes('小寶'), JSON.stringify(v2));
// mock模型降級 503 不當通過
let r503=C.reviewInput('小寶主食測試 A 早晚各40克（3,750 kcal/kg），阿嬤餵了那個東西兩塊', {modelCall:()=>{throw new Error('503')}});
check('503降級標示', r503.route==='fallback'||r503.warnings.length>0, r503.route+' '+r503.warnings.join());
console.log(`\n驗收 ${pass}/${pass+fail}`);
require('fs').writeFileSync(__dirname+'/../results/acceptance.json', JSON.stringify(results,null,2));
process.exit(fail?1:0);
