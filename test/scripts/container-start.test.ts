import assert from "node:assert/strict";
import { test } from "node:test";
import { decide } from "../../scripts/container-start.ts";
import type { Facts } from "../../scripts/container-start.ts";

const at = (iso: string) => new Date(iso);
const facts = (over: Partial<Facts>): Facts => ({
  now: at("2026-12-23T22:00:00+05:30"), tz: "Asia/Kolkata", wanted: "", saved: null, mine: "", lastLogMs: 0, ...over,
});
const open = { runId: "2026-12-23-night", stopAt: "2026-12-24T05:30:00+05:30" };

test("a first start is named after today, in the crew's time zone", () => {
  assert.deepEqual(decide(facts({})), { runId: "2026-12-23-night" });
  assert.deepEqual(decide(facts({ now: at("2026-12-23T19:00:00Z") })), { runId: "2026-12-24-night" });
});

test("RUN_ID from .env wins", () => {
  assert.deepEqual(decide(facts({ wanted: "official" })), { runId: "official" });
});

test("a restart after midnight stays on the same night", () => {
  const now = at("2026-12-24T01:00:00+05:30");
  assert.deepEqual(decide(facts({ now, saved: open, mine: open.runId, lastLogMs: now.getTime() - 1000 })), { runId: open.runId });
});

test("a restart just after the stop time still closes that night", () => {
  const now = at("2026-12-24T05:31:00+05:30");
  assert.deepEqual(decide(facts({ now, saved: open, mine: open.runId, lastLogMs: now.getTime() - 60_000 })), { runId: open.runId });
});

test("a finished or long abandoned night is not picked up again", () => {
  const now = at("2026-12-25T22:00:00+05:30");
  assert.deepEqual(decide(facts({ now, saved: { ...open, ended: open.stopAt }, mine: open.runId })), { runId: "2026-12-25-night" });
  assert.deepEqual(decide(facts({ now, saved: open, mine: open.runId })), { runId: "2026-12-25-night" });
});

test("a container never joins a run another crew is working on", () => {
  const now = at("2026-12-23T22:00:00+05:30");
  const live = facts({ now, saved: open, lastLogMs: now.getTime() - 4 * 60_000 });
  assert.ok("refuse" in decide(live));
  assert.ok("refuse" in decide({ ...live, wanted: "official" }));
  assert.deepEqual(decide({ ...live, lastLogMs: now.getTime() - 10 * 60_000 }), { runId: open.runId });
});
