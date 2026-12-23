// Specification for src/state/jsonl.ts (step 01), written by Claude as tests first.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { readJsonl } from "../../src/state/jsonl.ts";

const file = (name: string, text: string) => {
  const path = join(mkdtempSync(join(tmpdir(), "nf-jsonl-")), name);
  writeFileSync(path, text);
  return path;
};

test("a missing or empty file is no lines", () => {
  assert.deepEqual(readJsonl(join(tmpdir(), "nf-does-not-exist.jsonl")), []);
  assert.deepEqual(readJsonl(file("e.jsonl", "")), []);
  assert.deepEqual(readJsonl(file("n.jsonl", "\n\n")), []);
});

test("good lines are read in order, one object per line", () => {
  const rows = readJsonl<{ n: number }>(file("g.jsonl", '{"n":1}\n{"n":2}\n{"n":3}\n'));
  assert.deepEqual(rows.map(r => r.n), [1, 2, 3]);
});

test("a line holding an array is one value, not spread", () => {
  const rows = readJsonl<unknown>(file("a.jsonl", '[1,2]\n{"n":1}\n'));
  assert.deepEqual(rows, [[1, 2], { n: 1 }]);
});

test("a cut-short last line is skipped and reported once, without the console", () => {
  const torn: { name: string; bytes: number }[] = [];
  const path = file("events.jsonl", '{"n":1}\n{"n":2}\n{"n":3,"say":"hal');
  const rows = readJsonl<{ n: number }>(path, { onTorn: (name, bytes) => torn.push({ name, bytes }) });
  assert.deepEqual(rows.map(r => r.n), [1, 2]);
  assert.equal(torn.length, 1);
  assert.equal(torn[0]!.name, "events.jsonl", "the file's name, not its whole path");
  assert.equal(torn[0]!.bytes, Buffer.byteLength('{"n":3,"say":"hal'));
});

test("without a callback a torn last line is still skipped", () => {
  assert.deepEqual(readJsonl(file("t.jsonl", '{"n":1}\n{"n":')), [{ n: 1 }]);
});

test("a bad line that is not the last is real corruption: an error naming the file and line", () => {
  const path = file("moves.jsonl", '{"n":1}\nGARBAGE\n{"n":3}\n');
  assert.throws(() => readJsonl(path), /moves\.jsonl.*line 2|line 2.*moves\.jsonl/);
});
