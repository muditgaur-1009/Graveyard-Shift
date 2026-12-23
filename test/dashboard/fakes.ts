// A fake fetch for GitHub and SonarQube: routes by URL part; a number answers that HTTP status.
import assert from "node:assert/strict";
import type { Fetch } from "../../src/dashboard/remote.ts";

export function fakeFetch(routes: Record<string, unknown | number>, seen: string[] = []): Fetch {
  return async (url, init) => {
    seen.push(url);
    assert.equal((init as { method?: string }).method, undefined, "only GET requests");
    for (const [part, body] of Object.entries(routes)) {
      if (url.includes(part)) {
        if (typeof body === "number") return { ok: false, status: body, json: async () => ({}) };
        return { ok: true, status: 200, json: async () => body };
      }
    }
    return { ok: false, status: 404, json: async () => ({}) };
  };
}
