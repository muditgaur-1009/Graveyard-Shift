// Specification for src/state/atomic.ts (step 01), written by Claude as tests first.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { readJson, writeJsonAtomic } from "../../src/state/atomic.ts";

const dir = () => mkdtempSync(join(tmpdir(), "nf-atomic-"));

test("what is written is read back, and no .tmp is left", () => {
  const d = dir();
  const file = join(d, "ledger.json");
  writeJsonAtomic(file, { items: [{ id: "a", state: "queued" }] });
  assert.deepEqual(readJson(file, null), { items: [{ id: "a", state: "queued" }] });
  assert.deepEqual(readdirSync(d), ["ledger.json"]);
});

test("a second write replaces the first", () => {
  const file = join(dir(), "run.json");
  writeJsonAtomic(file, { restarts: 0 });
  writeJsonAtomic(file, { restarts: 1 });
  assert.deepEqual(readJson(file, null), { restarts: 1 });
});

test("a leftover .tmp from a killed write is ignored and the old file is intact", () => {
  const d = dir();
  const file = join(d, "ledger.json");
  writeJsonAtomic(file, { version: 1 });
  writeFileSync(file + ".tmp", '{"version": 2, "half');
  assert.deepEqual(readJson(file, null), { version: 1 });
  writeJsonAtomic(file, { version: 3 });
  assert.deepEqual(readJson(file, null), { version: 3 });
});

test("readJson gives the fallback for a missing file or invalid JSON", () => {
  const d = dir();
  assert.deepEqual(readJson(join(d, "missing.json"), { empty: true }), { empty: true });
  writeFileSync(join(d, "bad.json"), "{nope");
  assert.equal(readJson(join(d, "bad.json"), 7), 7);
});
