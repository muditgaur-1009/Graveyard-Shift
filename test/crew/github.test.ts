// Written by Claude. No test calls the real GitHub.
import { test } from "node:test";
import assert from "node:assert/strict";
import { github } from "../../src/crew/github.ts";

function fake(routes: Record<string, { status?: number; body: unknown }>) {
  const calls: string[] = [];
  const fetchFn = (async (url: string, init?: { method?: string }) => {
    const key = `${init?.method} ${String(url).replace("https://api.github.com/repos/me/fork", "")}`;
    calls.push(key);
    const r = routes[key] ?? { status: 404, body: { message: "Not Found" } };
    return new Response(JSON.stringify(r.body), { status: r.status ?? 200 });
  }) as typeof fetch;
  return { calls, gh: github("me/fork", "t", fetchFn) };
}
const pull = { number: 7, state: "open", merged_at: null, head: { sha: "abc" } };

test("a replayed step finds its open pull request instead of opening another", async () => {
  const { gh, calls } = fake({ "GET /pulls?state=all&head=me:nf%2FA": { body: [pull] } });
  assert.equal((await gh.openPull("nf/A", "main", "t", "b")).number, 7);
  assert.equal(calls.length, 1);
});
test("with none open, one is created", async () => {
  const { gh } = fake({ "GET /pulls?state=all&head=me:nf%2FA": { body: [] }, "POST /pulls": { status: 201, body: pull } });
  assert.equal((await gh.openPull("nf/A", "main", "t", "b")).number, 7);
});
test("an already merged pull request is not merged twice", async () => {
  const { gh, calls } = fake({ "GET /pulls/7": { body: { ...pull, merged_at: "2026-12-23" } } });
  assert.equal(await gh.merge(7, "abc"), "already merged");
  assert.ok(!calls.some(c => c.startsWith("PUT")));
});
test("a refused merge is an error with GitHub's reason", async () => {
  const { gh } = fake({ "GET /pulls/7": { body: pull }, "PUT /pulls/7/merge": { status: 409, body: { message: "Head branch was modified" } } });
  await assert.rejects(gh.merge(7, "old"), /409 Head branch was modified/);
});
