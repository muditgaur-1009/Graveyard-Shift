import assert from "node:assert/strict";
import { test } from "node:test";
import { nextDelay, snapshot, startSync } from "../../src/dashboard/sonar-sync.ts";
import { Sonar } from "../../src/dashboard/remote.ts";
import { fakeFetch } from "./fakes.ts";

const now = () => new Date("2026-12-21T20:00:00Z");

test("a snapshot asks SonarQube with GET only and appends one line", async () => {
  const seen: string[] = [];
  const sonar = new Sonar(fakeFetch({
    "api/measures/component": { component: { measures: [{ metric: "violations", value: "194" }, { metric: "coverage", value: "71.4" }, { metric: "sqale_index", value: "398" }, { metric: "bugs", value: "49" }] } },
    "api/qualitygates/project_status": { projectStatus: { status: "OK" } },
  }, seen), "https://sonarcloud.io/", "squ_x");
  const lines: string[] = [];
  const snap = await snapshot({ sonar, projectKey: async () => "p", append: async l => void lines.push(l), now });
  assert.deepEqual(snap, { ts: "2026-12-21T20:00:00.000Z", gate: "OK", violations: 194, coverage: 71.4, sqale_index: 398, bugs: 49 });
  assert.equal(lines.length, 1);
  assert.ok(seen.every(u => u.startsWith("https://sonarcloud.io/api/")));
});

test("a failure keeps the last snapshot and records why", async () => {
  const sonar = new Sonar(fakeFetch({ "api/": 503 }), undefined, undefined);
  const lines: string[] = [];
  const snap = await snapshot({ sonar, projectKey: async () => "p", append: async l => void lines.push(l), now });
  assert.equal(snap?.error, "SonarQube answered 503");
  assert.equal(snap?.violations, undefined);
  assert.equal(await snapshot({ sonar, projectKey: async () => null, append: async () => {}, now }), null, "no project, no snapshot");
});

test("waits: 5 minutes when well, then 1, 2, 4 … up to 15 after failures", () => {
  assert.equal(nextDelay(0), 300_000);
  assert.deepEqual([1, 2, 3, 4, 5, 9].map(nextDelay), [60_000, 120_000, 240_000, 480_000, 900_000, 900_000]);
});

test("the loop runs at once, can be poked after a merge, and stops", async () => {
  let calls = 0;
  const sonar = { measures: async () => { calls++; return {}; }, gate: async () => "OK" };
  const timers: { fn: () => void; ms: number }[] = [];
  const loop = startSync({ sonar, projectKey: async () => "p", append: async () => {}, now },
    { set: ((fn: () => void, ms: number) => { timers.push({ fn, ms }); return timers.length; }) as unknown as typeof setTimeout, clear: (() => {}) as unknown as typeof clearTimeout });
  await new Promise(r => setImmediate(r));
  assert.equal(calls, 1);
  assert.equal(timers.at(-1)?.ms, 300_000);
  loop.poke();
  await new Promise(r => setImmediate(r));
  assert.equal(calls, 2);
  loop.stop();
});
