// Specification for src/crew/cost.ts.
// Tirion writes the code that passes these tests.
import { test } from "node:test";
import assert from "node:assert/strict";
import { costUsd, formatUsd } from "../../src/crew/cost.ts";

test("costUsd returns 0 for invalid JSON", () => {
  assert.equal(costUsd(""), 0);
  assert.equal(costUsd("not json"), 0);
  assert.equal(costUsd("{invalid}"), 0);
});

test("costUsd returns 0 when usage.session.estimated_usd_micros is missing", () => {
  assert.equal(costUsd("{}"), 0);
  assert.equal(costUsd('{"usage":{}}'), 0);
  assert.equal(costUsd('{"usage":{"session":{}}}'), 0);
});

test("costUsd returns 0 when estimated_usd_micros is negative", () => {
  assert.equal(costUsd('{"usage":{"session":{"estimated_usd_micros":-1}}}'), 0);
});

test("costUsd returns 0 when estimated_usd_micros is not finite", () => {
  assert.equal(costUsd('{"usage":{"session":{"estimated_usd_micros":NaN}}}'), 0);
  assert.equal(costUsd('{"usage":{"session":{"estimated_usd_micros":Infinity}}}'), 0);
  assert.equal(costUsd('{"usage":{"session":{"estimated_usd_micros":-Infinity}}}'), 0);
});

test("costUsd returns 0 when estimated_usd_micros is not a number", () => {
  assert.equal(costUsd('{"usage":{"session":{"estimated_usd_micros":"123"}}}'), 0);
  assert.equal(costUsd('{"usage":{"session":{"estimated_usd_micros":true}}}'), 0);
  assert.equal(costUsd('{"usage":{"session":{"estimated_usd_micros":null}}}'), 0);
});

test("costUsd correctly parses a valid amount", () => {
  // 1234567 micros = $1.234567
  assert.equal(costUsd('{"usage":{"session":{"estimated_usd_micros":1234567}}}'), 1.234567);
  assert.equal(costUsd('{"usage":{"session":{"estimated_usd_micros":0}}}'), 0);
  assert.equal(costUsd('{"usage":{"session":{"estimated_usd_micros":1}}}'), 0.000001);
  assert.equal(costUsd('{"usage":{"session":{"estimated_usd_micros":100}}}'), 0.0001);
  assert.equal(costUsd('{"usage":{"session":{"estimated_usd_micros":999999}}}'), 0.999999);
});

test("costUsd handles non-numeric value fields", () => {
  // Even if other fields exist, estimated_usd_micros must be a valid number
  assert.equal(costUsd('{"usage":{"session":{"estimated_usd_micros":500000,"input_tokens":100,"output_tokens":50}}}'), 0.5);
});

test("formatUsd returns $0.00 for 0", () => {
  assert.equal(formatUsd(0), "$0.00");
  assert.equal(formatUsd(0.0), "$0.00");
});

test("formatUsd returns $0.00 for negative values", () => {
  assert.equal(formatUsd(-1), "$0.00");
  assert.equal(formatUsd(-0.5), "$0.00");
});

test("formatUsd returns <$0.01 for amounts that round to zero", () => {
  assert.equal(formatUsd(0.000001), "<$0.01");
  assert.equal(formatUsd(0.001), "<$0.01");
  assert.equal(formatUsd(0.004), "<$0.01"); // rounds to 0.00
});

test("formatUsd returns $X.XX for amounts of one cent or more", () => {
  assert.equal(formatUsd(0.01), "$0.01");
  assert.equal(formatUsd(0.10), "$0.10");
  assert.equal(formatUsd(1.23), "$1.23");
  assert.equal(formatUsd(123.45), "$123.45");
});

test("formatUsd rounds to two decimals", () => {
  assert.equal(formatUsd(0.005), "$0.01"); // rounds up
  assert.equal(formatUsd(1.234), "$1.23"); // rounds down
  assert.equal(formatUsd(1.235), "$1.24"); // rounds up
});
