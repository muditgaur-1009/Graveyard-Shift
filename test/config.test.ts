// Specification for src/config.ts (step 01), written by Claude as tests first;
// Tirion writes the code that passes them.
import { test } from "node:test";
import assert from "node:assert/strict";
import { loadConfig } from "../src/config.ts";

const FULL = {
  SONAR_TOKEN: "squ_test",
  SONAR_ORGANIZATION: "org",
  SONAR_PROJECT_KEY: "org_repo",
  GITHUB_TOKEN: "ghp_test",
  TARGET_REPO: "owner/repo",
};
const NIGHT = new Date("2026-12-21T17:45:00Z"); // 23:15 in Asia/Kolkata

test("defaults are those of .env.example", () => {
  const c = loadConfig(FULL, NIGHT);
  assert.equal(c.OLLAMA_HOST, "http://localhost:11434");
  assert.equal(c.OMEGA_MODEL, "ollama:gemma4:latest");
  assert.equal(c.TIRION_TIMEOUT_SECONDS, 900);
  assert.equal(c.SONAR_HOST_URL, "https://sonarcloud.io");
  assert.equal(c.TARGET_BASE_BRANCH, "main");
  assert.equal(c.TZ, "Asia/Kolkata");
  assert.equal(c.NIGHT_STOP_AT, "05:30");
  assert.equal(c.NIGHT_BUDGET_USD, 12);
  assert.equal(c.OFFICIAL_RUN, false);
  assert.equal(c.PLUG_TEST_STUB, false);
  assert.ok(Object.isFrozen(c));
});

test("RUN_ID defaults to the local date of the night in TZ, then -night", () => {
  assert.equal(loadConfig(FULL, NIGHT).RUN_ID, "2026-12-21-night");
  // 18:45 UTC is already 00:15 the next day in Kolkata.
  assert.equal(loadConfig(FULL, new Date("2026-12-21T18:45:00Z")).RUN_ID, "2026-12-22-night");
  assert.equal(loadConfig({ ...FULL, RUN_ID: "trial-1" }, NIGHT).RUN_ID, "trial-1");
});

test("one error lists every missing value at once", () => {
  assert.throws(() => loadConfig({}, NIGHT), (error: unknown) => {
    const message = error instanceof Error ? error.message : "";
    for (const key of ["SONAR_TOKEN", "SONAR_ORGANIZATION", "SONAR_PROJECT_KEY", "GITHUB_TOKEN"]) {
      assert.match(message, new RegExp(key), `${key} should be listed`);
    }
    return true;
  });
});

test("TARGET_REPO and the Vortex settings are optional", () => {
  const c = loadConfig({ ...FULL, TARGET_REPO: "" }, NIGHT);
  assert.equal(c.TARGET_REPO, "");
  assert.equal(c.TIRION_VORTEX_TOKEN, "");
  assert.equal(c.TIRION_VORTEX_CLOUD, "eu");
});

test("invalid values are errors, listed together", () => {
  assert.throws(
    () => loadConfig({ ...FULL, NIGHT_BUDGET_USD: "lots", TIRION_TIMEOUT_SECONDS: "-5", NIGHT_STOP_AT: "5.30", TARGET_REPO: "not a repo" }, NIGHT),
    (error: unknown) => {
      const message = error instanceof Error ? error.message : "";
      for (const key of ["NIGHT_BUDGET_USD", "TIRION_TIMEOUT_SECONDS", "NIGHT_STOP_AT", "TARGET_REPO"]) assert.match(message, new RegExp(key));
      return true;
    },
  );
});

test("PLUG_TEST_STUB=1 makes the SonarQube and GitHub values optional", () => {
  const c = loadConfig({ PLUG_TEST_STUB: "1" }, NIGHT);
  assert.equal(c.PLUG_TEST_STUB, true);
  assert.equal(c.GITHUB_TOKEN, "");
  assert.equal(c.SONAR_TOKEN, "");
});

test("flags are true only for 1", () => {
  assert.equal(loadConfig({ ...FULL, OFFICIAL_RUN: "1" }, NIGHT).OFFICIAL_RUN, true);
  assert.equal(loadConfig({ ...FULL, OFFICIAL_RUN: "yes" }, NIGHT).OFFICIAL_RUN, false);
});
