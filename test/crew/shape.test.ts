// Written by Claude.
import { test } from "node:test";
import assert from "node:assert/strict";
import { checkRename, lastJson, renameCalls, snippet } from "../../src/crew/shape.ts";

const before = "a = parseInt(x);\nb = parseInt(y);\nc = 1;";

test("only a global parseInt or parseFloat call is renamed", () => {
  assert.equal(renameCalls("parseInt(a) + parseFloat (b)"), "Number.parseInt(a) + Number.parseFloat (b)");
  assert.equal(renameCalls("Number.parseInt(a); my.parseInt(b); xparseInt(c)"), "Number.parseInt(a); my.parseInt(b); xparseInt(c)");
});
test("exactly the allowed edit on the reported lines passes", () => {
  assert.equal(checkRename(before, "a = Number.parseInt(x);\nb = parseInt(y);\nc = 1;", [1]), null);
  assert.equal(checkRename(before, "a = Number.parseInt(x);\nb = Number.parseInt(y);\nc = 1;", [1, 2]), null);
});
test("anything else is refused with the reason", () => {
  assert.match(checkRename(before, before, [1]) ?? "", /did not change/);
  assert.match(checkRename(before, "a = Number.parseInt(x);\nb = Number.parseInt(y);\nc = 1;", [1]) ?? "", /line 2 changed/);
  assert.match(checkRename(before, "a = Number.parseInt(x, 10);\nb = parseInt(y);\nc = 1;", [1]) ?? "", /not exactly/);
  assert.match(checkRename(before, "a = Number.parseInt(x);\nc = 1;", [1]) ?? "", /added or removed/);
  assert.match(checkRename(before, "a = Number.parseInt(x);\nb = parseInt(y);\nc = 1;", [1, 2]) ?? "", /line 2 is not/);
});
test("the snippet marks the reported line", () => assert.equal(snippet("x\ny\nz", [2], 1), "     1 | x\n>    2 | y\n     3 | z"));
test("a verdict is the last readable object, else null", () => {
  assert.deepEqual(lastJson('thinking {"safe": false} then {"safe": true, "why": "ok"}'), { safe: true, why: "ok" });
  assert.equal(lastJson("yes, it is safe"), null);
  assert.equal(lastJson("{nope}"), null);
});
