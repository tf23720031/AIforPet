"use strict";
/* 全套測試執行器：依序跑全部 suite，保留失敗與原始輸出，寫 results/run_all.json。
 * 有任一 suite 失敗時 exit 1（holdout5 為修正前凍結的新題，失敗保留不調校，exit 1 為預期可能結果，非執行錯誤）。 */
const { spawnSync } = require("child_process");
const fs = require("fs");
const path = require("path");
const root = path.join(__dirname, "..");
const suites = [
  "frozen_original.test.js", "acceptance13.test.js", "feeding_parser.integration.test.js",
  "holdout.test.js", "holdout2.test.js", "holdout3.test.js", "regression_v3.test.js",
  "regression_v4.test.js", "baseline_v4.test.js", "holdout4.test.js",
  "regression_v5.test.js", "holdout5.test.js", "half.test.cjs", "regression_half.test.js"
];
fs.mkdirSync(path.join(root, "results"), { recursive: true });
const rows = [];
let log = "";
for (const f of suites) {
  const t0 = Date.now();
  const r = spawnSync(process.execPath, [path.join(root, "tests", f)], { encoding: "utf8", cwd: root });
  const ms = Date.now() - t0;
  const out = (r.stdout || "") + (r.stderr || "");
  log += `\n===== tests/${f} (exit=${r.status}, ${ms}ms) =====\n` + out;
  const summary = out.trim().split("\n").filter(l => /通過|驗收|整合檢查|holdout|regression|baseline|總計/.test(l)).pop() || "";
  rows.push({ suite: f, exit: r.status, ms, summary });
  console.log(`${r.status === 0 ? "PASS" : "FAIL"} ${f} :: ${summary}`);
}
fs.writeFileSync(path.join(root, "results", "test_log.txt"), log);
fs.writeFileSync(path.join(root, "results", "run_all.json"), JSON.stringify({
  generatedAt: new Date().toISOString(),
  structuredExtractAll: { status: "未測", reason: "本輪無線上權限；mock/既有 extract 離線重播與本地分表" },
  suites: rows
}, null, 2));
process.exit(rows.some(r => r.exit !== 0) ? 1 : 0);
