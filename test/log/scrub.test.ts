// Specification for src/log/scrub.ts (step 01), written by Claude as tests first.
import { test } from "node:test";
import assert from "node:assert/strict";
import { scrub } from "../../src/log/scrub.ts";

test("every token shape is replaced, whatever its length", () => {
  const shapes = [
    "ghp_" + "a1B2".repeat(9),
    "ghp_" + "x".repeat(24),
    "github_pat_11ABCDEFG0" + "_x9".repeat(25),
    "squ_" + "0123456789abcdef".repeat(3),
    "sqp_" + "f".repeat(24),
  ];
  for (const token of shapes) {
    const out = scrub(`push failed with ${token} today`, []);
    assert.equal(out, "push failed with [REDACTED] today", token.slice(0, 12));
  }
});

test("a Bearer header keeps the word Bearer", () => {
  assert.equal(scrub("Authorization: Bearer abc.DEF-123_xyz/+=", []), "Authorization: Bearer [REDACTED]");
});

test("configured secrets are replaced everywhere, longest first", () => {
  const secret = "0123456789abcdef0123456789abcdef01234567";
  const out = scrub(`token=${secret} again ${secret}`, [secret, secret.slice(0, 10)]);
  assert.equal(out, "token=[REDACTED] again [REDACTED]");
});

test("short or empty secrets are ignored, so ordinary words survive", () => {
  assert.equal(scrub("the cat sat", ["", "a", "at"]), "the cat sat");
});

test("ordinary text is unchanged", () => {
  const text = "FIXER S1481@src/row.js tirion exit=0 cost=$0.06 session=abc123";
  assert.equal(scrub(text, []), text);
});
