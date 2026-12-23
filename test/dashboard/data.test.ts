import assert from "node:assert/strict";
import { test } from "node:test";
import { currentRunId, ledgerItems, listNightFolders, loadData, parseJsonl, pathsFrom, readJson, settingsFrom, validRunId, writeJsonAtomic } from "../../src/dashboard/data.ts";
import { memFs } from "./memfs.ts";

const paths = pathsFrom("/r");

test("a cut-short last line is skipped, good lines kept", () => {
  const rows = parseJsonl<{ a: number }>('{"a":1}\n{"a":2}\n{"a":3');
  assert.deepEqual(rows.map(r => r.a), [1, 2]);
  assert.deepEqual(parseJsonl("[1,2]\n\n42\n"), [], "only objects are lines");
});

test("ledger items in any outer shape", () => {
  assert.equal(ledgerItems([{ id: "a" }, { nope: 1 }]).length, 1);
  assert.equal(ledgerItems({ items: [{ id: "a" }, { id: "b" }] }).length, 2);
  assert.deepEqual(ledgerItems({ items: { x: { state: "queued" } } }).map(i => i.id), ["x"]);
  assert.deepEqual(ledgerItems({ y: { state: "merged" }, version: 2 }).map(i => i.id), ["y"]);
  assert.deepEqual(ledgerItems(null), []);
});

test("night ids are plain folder names only", () => {
  assert.ok(validRunId("2026-12-21-night"));
  for (const bad of ["..", ".", "a/b", "../x", "a b", "", "x".repeat(81)]) assert.ok(!validRunId(bad), bad);
});

test("settings fall back to safe values", () => {
  assert.deepEqual(settingsFrom({}), { nightStopAt: "05:30", timeZone: "Asia/Kolkata", budgetUsd: 12, repo: "" });
  assert.equal(settingsFrom({ NIGHT_STOP_AT: "06:00", NIGHT_BUDGET_USD: "5", TARGET_REPO: "a/b" }).budgetUsd, 5);
  assert.equal(settingsFrom({ NIGHT_STOP_AT: "late" }).nightStopAt, "05:30");
});

test("an atomic write goes through a .tmp and a rename", async () => {
  const fs = memFs();
  await writeJsonAtomic(fs, "/r/state/x.json", { a: 1 });
  assert.deepEqual(fs.writes, ["/r/state/x.json.tmp"]);
  assert.deepEqual(await readJson(fs, "/r/state/x.json"), { a: 1 });
  assert.equal(await readJson(fs, "/r/state/missing.json"), null);
});

test("the current night: run.json first, then RUN_ID, then the newest folder", async () => {
  const fs = memFs({ "/r/runs/n1/events.jsonl": "", "/r/runs/n2/events.jsonl": "" });
  assert.deepEqual((await listNightFolders(fs, paths)).sort(), ["n1", "n2"]);
  assert.equal(await currentRunId(fs, paths, "n1"), "n1");
  fs.files.set("/r/state/run.json", JSON.stringify({ runId: "n2" }));
  assert.equal(await currentRunId(fs, paths, "n1"), "n2");
  assert.deepEqual(await listNightFolders(memFs(), paths), []);
});

test("live data reads state/; a replay of the night still in state/ does too", async () => {
  const fs = memFs({
    "/r/runs/n1/events.jsonl": '{"ts":"2026-12-21T23:00:00+05:30","kind":"RUN START","agent":"NIGHT"}\n',
    "/r/state/run.json": JSON.stringify({ runId: "n1", start: "2026-12-21T23:00:00+05:30" }),
    "/r/state/ledger.json": JSON.stringify({ items: [{ id: "a", state: "merged" }] }),
    "/r/state/ledger-moves.jsonl": '{"id":"a","ts":"2026-12-21T23:10:00+05:30","from":"gate_wait","to":"merged"}\n',
    "/r/state/control.json": JSON.stringify({ action: "stop" }),
  });
  const live = await loadData(fs, paths, {}, "n1", true);
  assert.equal(live.items.length, 1);
  assert.equal(live.moves.length, 1);
  assert.equal(live.control?.action, "stop");
  const replay = await loadData(fs, paths, {}, "n1", false);
  assert.equal(replay.moves.length, 1);
  assert.equal(replay.control, null, "a replay never shows a live Stop");
  fs.files.set("/r/runs/n1/ledger.json", JSON.stringify({ items: [] }));
  const finished = await loadData(fs, paths, {}, "n1", false);
  assert.equal(finished.items.length, 0, "a finished night's own copy wins");
});
