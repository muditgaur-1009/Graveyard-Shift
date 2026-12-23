import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { globToRegExp, inlineList, judge, parsePolicy, setRuleEnabled } from "../../src/dashboard/policy.ts";

const REAL = readFileSync(new URL("../../policy.yaml", import.meta.url), "utf8");
const issue = (rule: string, message: string, extra: Partial<{ severity: string; type: string; file: string }> = {}) =>
  ({ rule, message, severity: "MINOR", type: "CODE_SMELL", file: "src/js/core/Row.js", ...extra });

test("the real policy.yaml loads", () => {
  const p = parsePolicy(REAL);
  assert.deepEqual(p.allow.map(r => r.rule), ["javascript:S7773", "javascript:S1481", "javascript:S1128", "javascript:S1854", "javascript:S4165"]);
  assert.equal(p.allow[0]!.onlyMessages.length, 2);
  assert.match(p.allow[0]!.fix, /^Replace the global parseInt or parseFloat call/);
  assert.match(p.report.find(r => r.rule === "javascript:S905")!.why, /scrollHeight/);
  assert.equal(p.maxSeverity, "MAJOR");
  assert.deepEqual(p.issueTypes, ["CODE_SMELL", "BUG"]);
  assert.ok(p.neverTouch.includes(".github/**"));
});

test("one rule split by message: parseInt allowed, isNaN left for a person", () => {
  const p = parsePolicy(REAL);
  assert.equal(judge(p, issue("javascript:S7773", "Prefer `Number.parseInt` over `parseInt`.")).kind, "allow");
  const isNaN = judge(p, issue("javascript:S7773", "Prefer `Number.isNaN` over `isNaN`."));
  assert.equal(isNaN.kind, "report");
  assert.equal(judge(p, issue("githubactions:S7637", "pin it", { type: "VULNERABILITY", file: ".github/x.yml" })).kind, "report");
  assert.equal(judge(p, issue("javascript:S7773", "Prefer `Number.parseInt` over `parseInt`.", { file: "examples/a.js" })).kind, "out");
  assert.equal(judge(p, issue("javascript:S1481", "unused", { severity: "BLOCKER" })).kind, "out");
  assert.equal(judge(p, issue("javascript:S9999", "?")).kind, "out");
});

test("never-touch globs", () => {
  assert.ok(globToRegExp("**/package-lock.json").test("package-lock.json"));
  assert.ok(globToRegExp("**/package-lock.json").test("a/b/package-lock.json"));
  assert.ok(globToRegExp("**/*.config.{js,cjs,mjs,ts}").test("jest.config.js"));
  assert.ok(!globToRegExp("**/*.config.{js,cjs,mjs,ts}").test("src/config.js"));
  assert.ok(globToRegExp(".github/**").test(".github/workflows/ci.yml"));
  assert.deepEqual(inlineList(`["a, b", 'c', d] # note`), ["a, b", "c", "d"]);
});

test("unticking a rule rewrites only the disabled line, and ticking it removes the line", () => {
  const off = setRuleEnabled(REAL, "javascript:S7773", false);
  const p = parsePolicy(off);
  assert.deepEqual(p.disabled, ["javascript:S7773"]);
  assert.equal(judge(p, issue("javascript:S7773", "Prefer `Number.parseInt` over `parseInt`.")).kind, "disabled");
  assert.equal(off.split("\n").length, REAL.split("\n").length + 1);
  for (const line of REAL.split("\n")) assert.ok(off.includes(line), "every original line and comment is kept");
  const both = setRuleEnabled(off, "javascript:S1481", false);
  assert.deepEqual(parsePolicy(both).disabled, ["javascript:S1481", "javascript:S7773"]);
  assert.equal(setRuleEnabled(setRuleEnabled(both, "javascript:S1481", true), "javascript:S7773", true), REAL);
  assert.throws(() => setRuleEnabled(REAL, "javascript:S3403", false), /not an allowed rule/);
});
