import assert from "node:assert/strict";
import { test } from "node:test";
import type { DashboardData } from "../../src/dashboard/view.ts";
import { buildView, clockAt, effortMinutes, flowCounts, nightLength, rawLine, toneOf } from "../../src/dashboard/view.ts";
import { makeNight } from "./fixture.ts";

const NOW = new Date("2026-12-22T01:30:00+05:30");
const settings = { nightStopAt: "05:30", timeZone: "Asia/Kolkata", budgetUsd: 12, repo: "you/tabulator" };

function dataFrom(minutesAgo = 150): DashboardData {
  const n = makeNight(NOW, minutesAgo);
  return {
    runId: n.runId, events: n.events, moves: n.moves, items: n.items,
    run: { runId: n.runId, start: n.start.toISOString(), restarts: 1, humanInputs: 0 },
    control: null, sonar: n.sonar, settings, target: { repo: "you/tabulator", requestedAt: n.start.toISOString() },
  };
}

test("effort parses SonarQube's units; a day is 8 hours", () => {
  assert.equal(effortMinutes("5min"), 5);
  assert.equal(effortMinutes("1h"), 60);
  assert.equal(effortMinutes("1h10min"), 70);
  assert.equal(effortMinutes("2d"), 960);
  assert.equal(effortMinutes(undefined), 0);
  assert.equal(effortMinutes("soon"), 0);
});

test("the night runs from its start to the next NIGHT_STOP_AT, in the night's time zone", () => {
  const start = Date.parse("2026-12-21T23:00:00+05:30");
  assert.equal(nightLength(start, "05:30", "Asia/Kolkata"), 390);
  assert.equal(nightLength(start, "23:00", "Asia/Kolkata"), 1440);
  assert.equal(clockAt(start, "Asia/Kolkata"), "23:00");
});

test("raw lines carry the facts, and tones follow the kind", () => {
  assert.equal(rawLine({ ts: "T", kind: "GATE", item: "A-1", status: "OK", nested: { x: 1 } }), "T GATE A-1 status=OK");
  assert.equal(toneOf("NEEDS YOU"), "bad");
  assert.equal(toneOf("MERGE"), "good");
  assert.equal(toneOf("RESTART"), "sys");
  assert.equal(toneOf("FIXER"), "");
});

test("flow counts come from the ledger's moves, both retry loops included", () => {
  const n = makeNight(NOW);
  const f = flowCounts(n.moves, n.items.length);
  assert.equal(f.found, 8);
  assert.equal(f.triaged, 6);
  assert.equal(f.merged, 4);
  assert.equal(f.needs, 1);
  assert.equal(f.revFail, 1);
  assert.equal(f.gateFail, 1);
  assert.equal(f.skip, 0);
});

test("a running night: figures, current item, agents, banner and charts", () => {
  const v = buildView(dataFrom(), NOW.getTime());
  assert.equal(v.phase, "running");
  assert.equal(v.figures.merged, 4);
  assert.equal(v.figures.needs, 1);
  assert.equal(v.figures.active, 1);
  assert.equal(v.figures.restarts, 1);
  assert.equal(v.figures.humanInputs, 0);
  assert.equal(v.figures.debtRemoved, 8, "SonarQube's debt went 406 → 398");
  assert.equal(v.current?.state, "reviewing");
  assert.equal(v.agents.find(a => a.id === "REVIEWER")?.state, "working");
  assert.equal(v.agents.find(a => a.id === "NIGHT")?.state, "idle", "a heartbeat does not make the Night Manager the one working");
  assert.match(v.banner?.say ?? "", /restarted/);
  assert.equal(v.outHist.at(-1)?.merged, 4);
  assert.equal(v.sync?.prPassed, 4);
  assert.equal(v.sync?.prFailed, 1);
  assert.equal(v.sync?.firstOpen, 198);
  assert.equal(v.sync?.lastOpen, 194);
  assert.equal(v.items.find(i => i.state === "needs_you")?.tries, 2);
});

test("replay: only what happened before the clock", () => {
  const data = dataFrom();
  const early = buildView(data, Date.parse(data.run!.start!) + 20 * 60_000);
  assert.ok(early.figures.merged < 4);
  const first = buildView(data, Date.parse(data.run!.start!) + 60_000);
  assert.equal(first.figures.merged, 0, "nothing has merged one minute in");
  assert.ok(first.items.every(i => i.state === "queued" && i.tries === 0));
  assert.ok(early.feed.length < data.events.length);
});

test("no heartbeat for over 10 minutes means the Night Manager is down", () => {
  const data = dataFrom();
  const v = buildView(data, NOW.getTime() + 30 * 60_000);
  assert.equal(v.phase, "down");
  assert.equal(v.agents.find(a => a.id === "NIGHT")?.state, "down");
});

test("a person's Stop shows as stopped; RUN END as finished", () => {
  const data = dataFrom();
  data.control = { action: "stop" };
  assert.equal(buildView(data, NOW.getTime()).phase, "stopped");
  data.events.push({ ts: NOW.toISOString(), kind: "RUN END", agent: "NIGHT", say: "Done.", human_inputs: 0 });
  const done = buildView(data, NOW.getTime());
  assert.equal(done.phase, "finished");
  assert.equal(done.agents.find(a => a.id === "REPORTER")?.state, "done");
});

test("before any night: idle, or requested once a fork is handed over", () => {
  const empty: DashboardData = { runId: null, events: [], moves: [], items: [], run: null, control: null, sonar: [], settings, target: null };
  assert.equal(buildView(empty, NOW.getTime()).phase, "idle");
  assert.equal(buildView({ ...empty, target: { repo: "a/b", requestedAt: "" } }, NOW.getTime()).phase, "requested");
});

test("human inputs are counted from the log", () => {
  const data = dataFrom();
  data.events.push({ ts: NOW.toISOString(), kind: "STOP", agent: "NIGHT", say: "Stopped by a person.", by: "dashboard", human_input: 1 });
  assert.equal(buildView(data, NOW.getTime()).humanInputs, 1);
});
