"use strict";
/* 一條命令：node tests/run_all_patch.cjs
 * 跑 V6 原有 14 套 + core_patch 新驗收 + v2 具名各吃變體 + v3 逐子句壓力測試/變體；任一失敗 exit 非零。 */
const { spawnSync } = require("child_process");
const fs = require("fs"), path = require("path");
const root = path.join(__dirname, "..");
const suites = [
  "frozen_original.test.js", "acceptance13.test.js", "feeding_parser.integration.test.js",
  "holdout.test.js", "holdout2.test.js", "holdout3.test.js", "regression_v3.test.js",
  "regression_v4.test.js", "baseline_v4.test.js", "holdout4.test.js",
  "regression_v5.test.js", "holdout5.test.js", "half.test.cjs", "regression_half.test.js",
  "core_patch.test.cjs", "variants_each.test.cjs", "variants_v3.test.cjs"
];
fs.mkdirSync(path.join(root, "results"), { recursive: true });
const rows = []; let log = "";
for (const f of suites) {
  const r = spawnSync(process.execPath, [path.join(root, "tests", f)], { encoding: "utf8", cwd: root });
  const out = (r.stdout || "") + (r.stderr || "");
  log += `\n===== tests/${f} (exit=${r.status}) =====\n` + out;
  const summary = out.trim().split("\n").filter(l => /通過|驗收|整合檢查|holdout|regression|baseline|總計|core_patch/.test(l)).pop() || "";
  rows.push({ suite: f, exit: r.status, summary });
  console.log(`${r.status === 0 ? "PASS" : "FAIL"} ${f} :: ${summary}`);
}
fs.writeFileSync(path.join(root, "results", "test_log.txt"), log);
fs.writeFileSync(path.join(root, "results", "run_all_patch.json"),
  JSON.stringify({ generatedAt: new Date().toISOString(), suites: rows }, null, 2));
process.exit(rows.some(r => r.exit !== 0) ? 1 : 0);
