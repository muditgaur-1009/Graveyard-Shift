import assert from "node:assert/strict";
import { appendFileSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, test } from "node:test";
import { nodeFs, pathsFrom } from "../../src/dashboard/data.ts";
import { assetLoader } from "../../src/dashboard/main.ts";
import { allowedOrigins, createDashboard, scrubber } from "../../src/dashboard/server.ts";
import { fakeFetch } from "./fakes.ts";
import { makeNight, writeNight } from "./fixture.ts";

const POLICY = readFileSync(new URL("../../policy.yaml", import.meta.url), "utf8");
const GH = "ghp_fake_token_never_leaks_1234";
const SQ = "sonar_fake_token_never_leaks_5678";
let root: string;
let base: string;
let close: () => void;
let night: ReturnType<typeof makeNight>;

before(async () => {
  root = mkdtempSync(join(tmpdir(), "nf-dash-"));
  night = makeNight(new Date(), 120);
  // A hostile say: it must come back as data, and the token must never come back at all.
  night.events.push({ ts: new Date().toISOString(), kind: "FIXER", agent: "FIXER", say: `token ${GH} <img src=x onerror=alert(1)>` });
  writeNight(root, night, POLICY);
  const dash = createDashboard({
    fs: await nodeFs(),
    paths: pathsFrom(root),
    env: { GITHUB_TOKEN: GH, SONAR_TOKEN: SQ, TARGET_REPO: "you/tabulator" },
    fetch: fakeFetch({ "api.github.com/repos/me/fork": { fork: true, permissions: { push: true } }, "api/components/show": {} }),
    doctor: async () => [],
    now: () => new Date(),
    asset: assetLoader(new URL("../../src/dashboard/", import.meta.url).pathname),
    pollMs: 30,
    sync: false,
  });
  await new Promise<void>(r => dash.server.listen(0, "127.0.0.1", r));
  base = `http://127.0.0.1:${(dash.server.address() as AddressInfo).port}`;
  close = dash.close;
});
after(() => {
  close();
  rmSync(root, { recursive: true, force: true });
});

const post = (path: string, body: unknown, headers: Record<string, string> = {}) =>
  fetch(base + path, { method: "POST", headers: { "Content-Type": "application/json", Origin: base.replace("127.0.0.1", "localhost"), ...headers }, body: JSON.stringify(body) });

test("the page and its files come with the security headers", async () => {
  const res = await fetch(base + "/");
  assert.equal(res.status, 200);
  assert.match(res.headers.get("content-security-policy") ?? "", /default-src 'self'/);
  assert.equal(res.headers.get("x-content-type-options"), "nosniff");
  assert.match(await res.text(), /<title>Night Freight dashboard<\/title>/);
  const view = await fetch(base + "/view.js");
  assert.match(await view.text(), /export function buildView/);
  assert.doesNotMatch(await (await fetch(base + "/view.js")).text(), /: DashboardData/, "types are stripped for the browser");
  assert.equal((await fetch(base + "/../package.json")).status, 404);
  assert.equal((await fetch(base + "/nope.js")).status, 404);
});

test("no response ever holds a token", async () => {
  for (const path of ["/api/data", "/api/state", "/api/nights", `/api/nights/${night.runId}/data`]) {
    const text = await (await fetch(base + path)).text();
    assert.ok(!text.includes(GH) && !text.includes(SQ), path);
  }
  const data = await (await fetch(base + "/api/data")).json() as { events: { say: string }[] };
  assert.ok(data.events.some(e => e.say.includes("[REDACTED]")));
  assert.equal(scrubber({ GITHUB_TOKEN: "short" })("short"), "short", "values under 8 characters are not secrets");
});

test("state, items and nights", async () => {
  const state = await (await fetch(base + "/api/state")).json() as { phase: string; figures: { merged: number } };
  assert.equal(state.phase, "running");
  assert.equal(state.figures.merged, 4);
  const item = await fetch(base + `/api/items/${night.items[0]!.id}`);
  assert.equal(item.status, 200);
  assert.equal((await fetch(base + "/api/items/nope")).status, 404);
  const nights = await (await fetch(base + "/api/nights")).json() as { id: string }[];
  assert.deepEqual(nights.map(n => n.id), [night.runId]);
  assert.equal((await fetch(base + "/api/nights/..%2F..%2Fetc/data")).status, 404);
  assert.equal((await fetch(base + "/api/nights/other/data")).status, 404);
  assert.equal((await fetch(base + "/api/log.txt")).status, 404, "no night-shift.log in this night");
});

test("POSTs need the dashboard's own Origin and JSON", async () => {
  assert.equal((await post("/api/check", { forkUrl: "x" }, { Origin: "https://evil.example" })).status, 403);
  assert.equal((await fetch(base + "/api/check", { method: "POST", headers: { "Content-Type": "application/json" }, body: "{}" })).status, 403);
  assert.equal((await post("/api/check", {}, { "Content-Type": "text/plain" })).status, 415);
  assert.equal((await fetch(base + "/api/check", { method: "POST", headers: { "Content-Type": "application/json", Origin: base }, body: "{nope" })).status, 400);
  assert.equal((await fetch(base + "/api/check", { method: "PUT" })).status, 405);
  assert.deepEqual(allowedOrigins(4000), ["http://localhost:4000", "http://127.0.0.1:4000"]);
});

test("check, a refused start during a night, Stop and Resume, and the policy lock", async () => {
  const check = await (await post("/api/check", { forkUrl: "https://github.com/me/fork" })).json() as { ok: boolean };
  assert.ok(check.ok);
  const start = await (await post("/api/start", { forkUrl: "https://github.com/me/fork" })).json() as { ok: boolean; message: string };
  assert.equal(start.ok, false);
  assert.match(start.message, /already running/);
  assert.equal((await post("/api/stop", {})).status, 200);
  assert.equal(JSON.parse(readFileSync(join(root, "state/control.json"), "utf8")).action, "stop");
  assert.equal((await post("/api/resume", {})).status, 200);
  assert.equal(JSON.parse(readFileSync(join(root, "state/control.json"), "utf8")).action, "run");
  const policy = await post("/api/policy", { rule: "javascript:S7773", enabled: false });
  assert.equal(policy.status, 409);
  assert.equal((await post("/api/policy", { rule: 1 })).status, 400);
  assert.equal((await post("/api/nothing", {})).status, 404);
  const preview = await (await post("/api/preview", { forkUrl: "https://example.com/x" })).json() as { check: { ok: boolean } };
  assert.equal(preview.check.ok, false);
});

async function readEvents(headers: Record<string, string>, want: number): Promise<{ id: number; kind: string }[]> {
  const ctrl = new AbortController();
  const res = await fetch(base + "/api/stream", { headers, signal: ctrl.signal });
  const reader = res.body!.getReader();
  const got: { id: number; kind: string }[] = [];
  let buf = "";
  const deadline = Date.now() + 3000;
  while (got.length < want && Date.now() < deadline) {
    const { value, done } = await reader.read();
    if (done) break;
    buf += new TextDecoder().decode(value);
    for (const block of buf.split("\n\n").slice(0, -1)) {
      const id = /^id: (\d+)/m.exec(block);
      const data = /^data: (.*)$/m.exec(block);
      if (id && /event: line/.test(block)) got.push({ id: Number(id[1]), kind: JSON.parse(data![1]!).kind });
    }
    buf = buf.slice(buf.lastIndexOf("\n\n") + 2);
  }
  ctrl.abort();
  return got;
}

test("the stream sends appended lines and resumes from Last-Event-ID without gaps or repeats", async () => {
  const total = night.events.length;
  const file = join(root, "runs", night.runId, "events.jsonl");
  const replayFrom = total - 3;
  const resumed = await readEvents({ "Last-Event-ID": String(replayFrom) }, 3);
  assert.deepEqual(resumed.map(e => e.id), [replayFrom + 1, replayFrom + 2, replayFrom + 3]);
  const live = readEvents({}, 1);
  await new Promise(r => setTimeout(r, 120));
  appendFileSync(file, JSON.stringify({ ts: new Date().toISOString(), kind: "MERGE", agent: "GATE", say: "merged" }) + "\n");
  const got = await live;
  assert.deepEqual(got.map(e => [e.id, e.kind]), [[total + 1, "MERGE"]]);
});
