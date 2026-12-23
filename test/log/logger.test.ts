// Specification for src/log/logger.ts (step 01), written by Claude as tests first.
// The dashboard and the judges read these exact kinds and facts.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createRunLogger } from "../../src/log/logger.ts";

const SECRET = "ghp_" + "S3cr3tT0ken".repeat(3);
const at = new Date("2026-12-21T17:41:07Z"); // 23:11:07 in Asia/Kolkata

function setup() {
  const dir = mkdtempSync(join(tmpdir(), "nf-log-"));
  const log = createRunLogger({ dir, tz: "Asia/Kolkata", secrets: [SECRET], now: () => at });
  const events = () => readFileSync(join(dir, "events.jsonl"), "utf8").trim().split("\n").map(l => JSON.parse(l) as Record<string, unknown>);
  const lines = () => readFileSync(join(dir, "night-shift.log"), "utf8").trim().split("\n");
  return { dir, log, events, lines };
}

test("an event goes to both files: JSON with ts, kind, agent, say, item and facts", () => {
  const { log, events, lines } = setup();
  log.event("FIXER", { agent: "FIXER", say: "Tirion finished.", item: "S1481@src/row.js", exit: 0, cost: "$0.06" });
  assert.deepEqual(events()[0], { ts: "2026-12-21T23:11:07+05:30", kind: "FIXER", agent: "FIXER", say: "Tirion finished.", item: "S1481@src/row.js", exit: 0, cost: "$0.06" });
  const line = lines()[0]!;
  assert.ok(line.startsWith("2026-12-21T23:11:07+05:30 FIXER"));
  assert.match(line, /S1481@src\/row\.js/);
  assert.match(line, /exit=0/);
});

test("kinds are any string, such as NEEDS YOU", () => {
  const { log, events } = setup();
  log.event("NEEDS YOU", { agent: "REVIEWER", say: "Failed twice.", item: "A-1" });
  assert.equal(events()[0]!.kind, "NEEDS YOU");
});

test("object values are written as JSON in the readable line, never [object Object]", () => {
  const { log, lines } = setup();
  log.event("SCOUT", { agent: "SCOUT", say: "Queued.", counts: { fix: 3 } });
  assert.doesNotMatch(lines()[0]!, /\[object Object\]/);
  assert.match(lines()[0]!, /counts=\{"fix":3\}/);
});

test("a secret never reaches either file", () => {
  const { dir, log } = setup();
  log.event("GATE", { agent: "GATE", say: `push with ${SECRET} failed`, item: "A-1", detail: SECRET });
  for (const name of ["events.jsonl", "night-shift.log"]) {
    const text = readFileSync(join(dir, name), "utf8");
    assert.ok(!text.includes(SECRET), name);
    assert.match(text, /\[REDACTED\]/);
  }
});

test("heartbeat, run start and run end use their own kinds and facts", () => {
  const { log, events } = setup();
  log.heartbeat({ queue: 5, inFlight: 1, done: 3, spend: 0.25 });
  log.runStart({ model: "ollama:gemma4:latest", tirion: "0.5.0.983", target: "me/tabulator" });
  log.runEnd({ duration: "7h02m", restarts: 1, humanInputs: 0 });
  const [hb, start, end] = events();
  assert.equal(hb!.kind, "HEARTBEAT");
  assert.equal(hb!.agent, "NIGHT");
  assert.deepEqual([hb!.queue, hb!.in_flight, hb!.done, hb!.spend], [5, 1, 3, 0.25]);
  assert.equal(start!.kind, "RUN START");
  assert.deepEqual([start!.human_input, start!.model, start!.tirion, start!.target], ["disabled", "ollama:gemma4:latest", "0.5.0.983", "me/tabulator"]);
  assert.equal(end!.kind, "RUN END");
  assert.deepEqual([end!.duration, end!.restarts, end!.human_inputs], ["7h02m", 1, 0]);
  for (const e of [hb, start, end]) assert.equal(typeof e!.say, "string");
});

test("restart and resume say what caused them and that no person touched the run", () => {
  const { log, events } = setup();
  log.restart({ n: 2, cause: "crash" });
  log.resume({ item: "A-1", at: "fix", replayed: 1, skippedFinished: 3 });
  const [restart, resume] = events();
  assert.deepEqual([restart!.kind, restart!.n, restart!.cause, restart!.human_input], ["RESTART", 2, "crash", 0]);
  assert.deepEqual([resume!.kind, resume!.item, resume!.at, resume!.replayed, resume!.skipped_finished], ["RESUME", "A-1", "fix", 1, 3]);
});

test("a second logger on the same folder appends, as after a restart", () => {
  const { dir, log } = setup();
  log.event("SCOUT", { agent: "SCOUT", say: "one" });
  const again = createRunLogger({ dir, tz: "Asia/Kolkata", secrets: [], now: () => at });
  again.event("SCOUT", { agent: "SCOUT", say: "two" });
  const says = readFileSync(join(dir, "events.jsonl"), "utf8").trim().split("\n").map(l => (JSON.parse(l) as { say: string }).say);
  assert.deepEqual(says, ["one", "two"]);
});
