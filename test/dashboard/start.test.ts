import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { pathsFrom } from "../../src/dashboard/data.ts";
import type { StartDeps } from "../../src/dashboard/start.ts";
import { checkFork, parseForkUrl, preview, requestStart, setControl, setPolicyRule } from "../../src/dashboard/start.ts";
import { fakeFetch } from "./fakes.ts";
import { memFs } from "./memfs.ts";

const POLICY = readFileSync(new URL("../../policy.yaml", import.meta.url), "utf8");


const goodRoutes = {
  "api.github.com/repos/me/tabulator": { full_name: "me/tabulator", fork: true, parent: { full_name: "orig/tabulator" }, default_branch: "master", permissions: { push: true } },
  "api/components/show": { component: { key: "me_tabulator" } },
};

function deps(routes: Record<string, unknown | number> = goodRoutes, extra: Partial<StartDeps> = {}): StartDeps & { fs: ReturnType<typeof memFs> } {
  return {
    fs: memFs({ "/r/policy.yaml": POLICY }),
    paths: pathsFrom("/r"),
    env: { GITHUB_TOKEN: "ghp_secret_token_value", SONAR_TOKEN: "sonar_secret_value" },
    fetch: fakeFetch(routes),
    doctor: async () => [{ name: "Ollama", status: "pass", detail: "ok" }],
    now: () => new Date("2026-12-21T17:00:00Z"),
    ...extra,
  } as StartDeps & { fs: ReturnType<typeof memFs> };
}

test("only a plain GitHub repository link passes", () => {
  for (const ok of ["https://github.com/me/tabulator", "https://github.com/me/tabulator.git", "https://github.com/me/tab.ulator/", " https://github.com/a-b/c_d "]) assert.ok(parseForkUrl(ok), ok);
  for (const bad of ["http://github.com/me/x", "https://gitlab.com/me/x", "https://github.com/me/x/tree/main", "https://github.com/me/x?y=1",
    "https://github.com/me/x y", "https://github.com/me/x\"", "https://github.com/me", "https://github.com/me/..", "github.com/me/x"]) assert.equal(parseForkUrl(bad), null, bad);
});

test("all five checks pass for a fork the token can push to", async () => {
  const r = await checkFork("https://github.com/me/tabulator", deps());
  assert.ok(r.ok);
  assert.deepEqual(r.checks.map(c => c.status), ["pass", "pass", "pass", "pass", "pass"]);
  assert.equal(r.sonarProjectKey, "me_tabulator");
});

test("each failure stops at its check with a sentence that says how to fix it", async () => {
  const bad = await checkFork("https://example.com/x", deps());
  assert.equal(bad.checks[0]!.status, "fail");
  assert.equal(bad.checks[1]!.status, "todo");
  assert.match(bad.message!, /GitHub repository link/);

  const original = await checkFork("https://github.com/me/tabulator", deps({ ...goodRoutes, "api.github.com/repos/me/tabulator": { fork: false, permissions: { push: true } } }));
  assert.match(original.message!, /Fork it on GitHub first/);

  const noPush = await checkFork("https://github.com/me/tabulator", deps({ ...goodRoutes, "api.github.com/repos/me/tabulator": { fork: true, permissions: { push: false } } }));
  assert.match(noPush.message!, /cannot push/);

  const missing = await checkFork("https://github.com/me/nope", deps());
  assert.match(missing.message!, /no such repository/);

  const githubDown = await checkFork("https://github.com/me/tabulator", deps({ "api.github.com": 502, "api/components/show": goodRoutes["api/components/show"] }));
  assert.match(githubDown.message!, /did not answer/);

  const noSonar = await checkFork("https://github.com/me/tabulator", deps({ "api.github.com/repos/me/tabulator": goodRoutes["api.github.com/repos/me/tabulator"] }));
  assert.match(noSonar.message!, /no project me_tabulator/);

  const sonarDown = await checkFork("https://github.com/me/tabulator", deps({ ...goodRoutes, "api/components/show": 500 }));
  assert.match(sonarDown.message!, /SonarQube Cloud did not answer/);

  const doctor = await checkFork("https://github.com/me/tabulator", deps(goodRoutes, { doctor: async () => [{ name: "Ollama", status: "fail", detail: "not reachable", fix: "Open Ollama" }] }));
  assert.equal(doctor.checks[4]!.status, "fail");
  assert.match(doctor.message!, /Ollama: not reachable\. Open Ollama\./);
});

test("SONAR_PROJECT_KEY wins over <owner>_<repo>", async () => {
  const d = deps({ ...goodRoutes, "component=custom_key": { component: {} } });
  const r = await checkFork("https://github.com/me/tabulator", { ...d, env: { ...d.env, SONAR_PROJECT_KEY: "custom_key" } });
  assert.equal(r.sonarProjectKey, "custom_key");
});

test("start writes state/target.json atomically, and a second start during a night is refused", async () => {
  const d = deps();
  const r = await requestStart("https://github.com/me/tabulator", d);
  assert.ok(r.ok);
  assert.deepEqual(JSON.parse(d.fs.files.get("/r/state/target.json")!), { repo: "me/tabulator", sonarProjectKey: "me_tabulator", requestedAt: "2026-12-21T17:00:00.000Z" });
  assert.ok(d.fs.writes.includes("/r/state/target.json.tmp"));

  d.fs.files.set("/r/state/run.json", JSON.stringify({ runId: "n1" }));
  d.fs.files.set("/r/runs/n1/events.jsonl", '{"ts":"t","kind":"RUN START"}\n');
  const again = await requestStart("https://github.com/me/tabulator", d);
  assert.equal(again.ok, false);
  assert.match(again.message!, /already running/);
  await assert.rejects(setPolicyRule("javascript:S7773", false, d), /only between nights/);

  await setControl("stop", d);
  assert.equal(JSON.parse(d.fs.files.get("/r/state/control.json")!).action, "stop");
  d.fs.files.set("/r/runs/n1/events.jsonl", '{"ts":"t","kind":"RUN START"}\n{"ts":"t","kind":"RUN END"}\n');
  await assert.rejects(setControl("run", d), /No night is running/);
});

test("a failed check writes nothing", async () => {
  const d = deps({});
  const r = await requestStart("https://github.com/me/tabulator", d);
  assert.equal(r.ok, false);
  assert.equal(d.fs.files.has("/r/state/target.json"), false);
});

test("the preview is a dry run of the policy over SonarQube's open issues", async () => {
  const seen: string[] = [];
  const issues = [
    { key: "1", rule: "javascript:S7773", severity: "MINOR", type: "CODE_SMELL", component: "p:src/a.js", message: "Prefer `Number.parseInt` over `parseInt`.", effort: "2min" },
    { key: "2", rule: "javascript:S7773", severity: "MINOR", type: "CODE_SMELL", component: "p:src/b.js", message: "Prefer `Number.parseFloat` over `parseFloat`.", effort: "2min" },
    { key: "3", rule: "javascript:S7773", severity: "MINOR", type: "CODE_SMELL", component: "p:src/c.js", message: "Prefer `Number.isNaN` over `isNaN`.", effort: "2min" },
    { key: "4", rule: "githubactions:S7637", severity: "MAJOR", type: "VULNERABILITY", component: "p:.github/ci.yml", message: "Pin it", effort: "30min" },
    { key: "5", rule: "javascript:S9999", severity: "MAJOR", type: "BUG", component: "p:src/d.js", message: "?" },
  ];
  const d = deps({ "api/issues/search": { total: 5, issues }, "api/rules/show": { rule: { name: "Prefer Number statics" } } });
  const p = await preview("me/tabulator", "p", { ...d, fetch: fakeFetch({ "api/issues/search": { total: 5, issues }, "api/rules/show": { rule: { name: "Prefer Number statics" } } }, seen) });
  assert.equal(p.totalOpen, 5);
  assert.equal(p.queue, 2);
  assert.equal(p.debtInReach, 4);
  assert.equal(p.rules[0]!.name, "Prefer Number statics");
  assert.equal(p.rules.length, 5, "allowed rules with nothing to fix are still listed");
  assert.deepEqual(p.reportOnly.map(r => r.count).sort(), [1, 1]);
  assert.equal(p.outOfPolicy, 1);
  assert.ok(seen.every(u => !u.includes("POST")));
  assert.equal(d.fs.writes.length, 0, "a dry run writes nothing");
});

test("unticking a rule between nights edits policy.yaml in place (a Docker file mount cannot be renamed over)", async () => {
  const d = deps();
  await setPolicyRule("javascript:S7773", false, d);
  assert.match(d.fs.files.get("/r/policy.yaml")!, /disabled: \[javascript:S7773\]/);
  assert.deepEqual(d.fs.writes, ["/r/policy.yaml"]);
});
