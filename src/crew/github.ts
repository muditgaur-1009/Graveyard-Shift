// The Gatekeeper's GitHub calls. Every write first checks whether it already
// happened, so a step replayed after a kill does nothing twice. Written by Claude.
export interface Pull { number: number; state: string; merged_at: string | null; head: { sha: string } }

export function github(repo: string, token: string, fetchFn: typeof fetch = fetch) {
  const call = async (method: string, path: string, body?: unknown): Promise<{ status: number; data: unknown }> => {
    for (let attempt = 0; ; attempt++) {
      try {
        const res = await fetchFn(`https://api.github.com/repos/${repo}${path}`, {
          method, signal: AbortSignal.timeout(30_000),
          headers: { Authorization: `Bearer ${token}`, Accept: "application/vnd.github+json", "X-GitHub-Api-Version": "2022-11-28", "User-Agent": "night-freight", "Content-Type": "application/json" },
          ...(body ? { body: JSON.stringify(body) } : {}),
        });
        if (res.status >= 500 && attempt < 4) throw new Error(`GitHub answered ${res.status}`);
        return { status: res.status, data: res.status === 204 ? null : await res.json() };
      } catch (error) {
        if (attempt >= 4) throw error;
        await new Promise(r => setTimeout(r, 5_000 * 2 ** attempt));
      }
    }
  };
  const ok = (r: { status: number; data: unknown }, what: string) => {
    if (r.status >= 300) throw new Error(`${what}: GitHub answered ${r.status} ${(r.data as { message?: string } | null)?.message ?? ""}`);
    return r.data;
  };
  const get = async (n: number) => ok(await call("GET", `/pulls/${n}`), "read pull request") as Pull;
  return {
    get,
    async openPull(head: string, base: string, title: string, body: string): Promise<Pull> {
      const owner = repo.split("/")[0];
      const found = ok(await call("GET", `/pulls?state=all&head=${owner}:${encodeURIComponent(head)}`), "list pull requests") as Pull[];
      const open = found.find(p => p.state === "open" || p.merged_at);
      return open ?? (ok(await call("POST", "/pulls", { title, head, base, body }), "open pull request") as Pull);
    },
    async merge(n: number, sha: string): Promise<string> {
      if ((await get(n)).merged_at) return "already merged";
      return (ok(await call("PUT", `/pulls/${n}/merge`, { merge_method: "squash", sha }), "merge") as { sha: string }).sha;
    },
  };
}
