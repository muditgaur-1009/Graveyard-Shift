// Specification for src/ledger/ (step 02), written by Claude as tests first;
// Tirion writes the code that passes them.
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { openLedger } from "../../src/ledger/ledger.ts";
import { FINAL_STATES, canMove } from "../../src/ledger/types.ts";

let clock = Date.parse("2026-12-21T17:30:00Z");
const now = () => new Date((clock += 60_000));
const stateDir = () => mkdtempSync(join(tmpdir(), "nf-ledger-"));
const issue = (id: string, extra: Record<string, unknown> = {}) => ({
  id, sonarKey: id, lane: "fix" as const, rule: "javascript:S7773", file: "src/a.js", line: 3,
  severity: "MINOR", message: "Prefer `Number.parseInt` over `parseInt`.", effort: "2min", ...extra,
});

test("the move table: the happy path, rejections, one retry loop each, and needs_you from anywhere not final", () => {
  const path = ["queued", "triaged", "fixing", "fixed", "reviewing", "approved", "pr_open", "gate_wait", "merged"] as const;
  for (let i = 0; i < path.length - 1; i++) assert.ok(canMove(path[i]!, path[i + 1]!), `${path[i]} → ${path[i + 1]}`);
  assert.ok(canMove("triaged", "rejected"));
  assert.ok(canMove("reviewing", "fixing"));
  assert.ok(canMove("gate_wait", "fixing"));
  for (const s of ["queued", "triaged", "fixing", "fixed", "reviewing", "approved", "pr_open", "gate_wait"] as const) assert.ok(canMove(s, "needs_you"), s);
  for (const f of FINAL_STATES) for (const to of ["queued", "fixing", "merged", "needs_you"] as const) assert.ok(!canMove(f, to), `${f} → ${to}`);
  assert.ok(!canMove("fixing", "queued"), "no move backwards on a restart");
  assert.ok(!canMove("queued", "merged"));
  assert.deepEqual([...FINAL_STATES].sort(), ["merged", "needs_you", "rejected"]);
});

test("add queues new items once; Scout may run again", () => {
  const ledger = openLedger(stateDir(), { now });
  assert.equal(ledger.add([issue("A"), issue("B")]), 2);
  assert.equal(ledger.add([issue("A"), issue("C")]), 1);
  const a = ledger.get("A");
  assert.equal(a?.state, "queued");
  assert.equal(a?.attempts, 0);
  assert.deepEqual(a?.history, []);
  assert.deepEqual(a?.tirionSessions, []);
  assert.equal(a?.costUsd, 0);
  assert.equal(a?.effort, "2min");
  assert.deepEqual(ledger.list().map(i => i.id), ["A", "B", "C"]);
  assert.equal(ledger.get("nope"), undefined);
});

test("a move updates the item, its history and the move log the dashboard reads", () => {
  const dir = stateDir();
  const ledger = openLedger(dir, { now });
  ledger.add([issue("A")]);
  ledger.move("A", "triaged", { note: "policy ok", stepId: "A:triage:1" });
  const a = ledger.get("A")!;
  assert.equal(a.state, "triaged");
  assert.equal(a.lastStepId, "A:triage:1");
  assert.equal(a.history.length, 1);
  assert.deepEqual({ ...a.history[0], ts: "x" }, { ts: "x", from: "queued", to: "triaged", note: "policy ok", stepId: "A:triage:1" });
  const moves = readFileSync(join(dir, "ledger-moves.jsonl"), "utf8").trim().split("\n").map(l => JSON.parse(l) as Record<string, unknown>);
  assert.equal(moves.length, 1);
  assert.deepEqual({ ...moves[0], ts: "x" }, { id: "A", ts: "x", from: "queued", to: "triaged", note: "policy ok", stepId: "A:triage:1" });
});

test("an illegal move throws and changes nothing", () => {
  const ledger = openLedger(stateDir(), { now });
  ledger.add([issue("A")]);
  assert.throws(() => ledger.move("A", "merged", {}), /queued.*merged/);
  assert.throws(() => ledger.move("missing", "triaged", {}), /missing/);
  assert.equal(ledger.get("A")?.state, "queued");
});

test("a repeated stepId is a replay: no change, no throw, no extra attempt", () => {
  const ledger = openLedger(stateDir(), { now });
  ledger.add([issue("A")]);
  ledger.move("A", "triaged", { stepId: "A:triage:1" });
  assert.deepEqual(ledger.move("A", "fixing", { stepId: "A:fix:1" }), { replayed: false });
  assert.equal(ledger.get("A")?.attempts, 1);
  // The process died after writing the ledger but before its checkpoint: the step runs again.
  assert.deepEqual(ledger.move("A", "fixing", { stepId: "A:fix:1" }), { replayed: true });
  assert.equal(ledger.get("A")?.attempts, 1);
  assert.equal(ledger.get("A")?.history.length, 2);
  // A real second attempt has a new stepId.
  ledger.move("A", "fixed", { stepId: "A:fixed:1" });
  ledger.move("A", "reviewing", { stepId: "A:review:1" });
  ledger.move("A", "fixing", { stepId: "A:fix:2", note: "changes requested" });
  assert.equal(ledger.get("A")?.attempts, 2);
});

test("baseSha, branch, pr and gateWaitSince are set once and never overwritten", () => {
  const ledger = openLedger(stateDir(), { now });
  ledger.add([issue("A")]);
  ledger.move("A", "triaged", { patch: { baseSha: "aaa111", branch: "nf/A" } });
  ledger.move("A", "fixing", { patch: { baseSha: "bbb222", branch: "nf/other" } });
  assert.equal(ledger.get("A")?.baseSha, "aaa111");
  assert.equal(ledger.get("A")?.branch, "nf/A");
  for (const to of ["fixed", "reviewing", "approved"] as const) ledger.move("A", to, {});
  ledger.move("A", "pr_open", { patch: { pr: 41 } });
  ledger.move("A", "gate_wait", { patch: { gateWaitSince: "2026-12-21T23:30:00+05:30", pr: 99 } });
  ledger.move("A", "fixing", { stepId: "A:fix:2", patch: { gateWaitSince: "later" } });
  const a = ledger.get("A")!;
  assert.equal(a.pr, 41);
  assert.equal(a.gateWaitSince, "2026-12-21T23:30:00+05:30");
});

test("other patch fields (reason, cost, sessions) are applied", () => {
  const ledger = openLedger(stateDir(), { now });
  ledger.add([issue("A"), issue("B", { costUsd: 0 })]);
  ledger.move("A", "triaged", {});
  ledger.move("A", "fixing", { patch: { costUsd: 0.25, tirionSessions: ["s1"] } });
  ledger.move("A", "needs_you", { patch: { reason: "failed twice" } });
  ledger.move("B", "triaged", {});
  ledger.move("B", "rejected", { patch: { reason: "not allowed" } });
  assert.equal(ledger.get("A")?.reason, "failed twice");
  assert.deepEqual(ledger.get("A")?.tirionSessions, ["s1"]);
  assert.equal(ledger.spentUsd(), 0.25);
  assert.deepEqual(ledger.counts(), { needs_you: 1, rejected: 1 });
});

test("a ledger reopened from disk equals the one written; a leftover .tmp is ignored", () => {
  const dir = stateDir();
  const first = openLedger(dir, { now });
  first.add([issue("A"), issue("B")]);
  first.move("A", "triaged", { stepId: "A:triage:1" });
  writeFileSync(join(dir, "ledger.json.tmp"), '{"items": [ half');
  const again = openLedger(dir, { now });
  assert.deepEqual(again.list(), first.list());
  assert.deepEqual(openLedger(stateDir(), { now }).list(), [], "a missing file is an empty ledger");
});

test("nextQueued picks the first queued item, optionally of one lane", () => {
  const ledger = openLedger(stateDir(), { now });
  ledger.add([issue("A"), issue("cov:src/b.js", { lane: "coverage", rule: undefined }), issue("C")]);
  ledger.move("A", "triaged", {});
  assert.equal(ledger.nextQueued()?.id, "cov:src/b.js");
  assert.equal(ledger.nextQueued("fix")?.id, "C");
  assert.equal(ledger.nextQueued("coverage")?.id, "cov:src/b.js");
});

test("recoverInFlight: in-flight items, oldest move first; finished items lose leftover checkpoints", () => {
  const dir = stateDir();
  const ledger = openLedger(dir, { now });
  ledger.add([issue("A"), issue("B"), issue("C"), issue("D")]);
  ledger.move("B", "triaged", {});
  ledger.move("A", "triaged", {});
  ledger.move("A", "fixing", {});
  ledger.move("C", "triaged", {});
  ledger.move("C", "rejected", {});
  mkdirSync(join(dir, "checkpoints"), { recursive: true });
  writeFileSync(join(dir, "checkpoints", `${encodeURIComponent("C")}.json`), "{}");
  writeFileSync(join(dir, "checkpoints", `${encodeURIComponent("A")}.json`), "{}");
  const order = openLedger(dir, { now }).recoverInFlight().map(i => i.id);
  assert.deepEqual(order, ["B", "A"], "B's last move is older than A's; D is only queued");
  assert.ok(!existsSync(join(dir, "checkpoints", "C.json")), "a finished item never resumes");
  assert.ok(existsSync(join(dir, "checkpoints", "A.json")), "an in-flight item keeps its checkpoint");
});
