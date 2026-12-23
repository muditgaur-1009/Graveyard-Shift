// The dashboard's web server: node:http, no framework. It only reads what the
// crew writes, plus state/target.json, state/control.json and policy.yaml's
// `disabled:` line, which it writes on a person's request. Written by Claude.
import http from "node:http";
import type { CheckResult } from "../doctor/checks.ts";
import type { FsDeps, Paths } from "./data.ts";
import { currentRunId, listNightFolders, loadData, readJson, readJsonl, validRunId } from "./data.ts";
import type { Fetch } from "./remote.ts";
import { Sonar } from "./remote.ts";
import type { SyncLoop } from "./sonar-sync.ts";
import { startSync } from "./sonar-sync.ts";
import type { StartDeps } from "./start.ts";
import { checkFork, preview, requestStart, setControl, setPolicyRule } from "./start.ts";
import type { CrewEvent } from "./view.ts";
import { buildView } from "./view.ts";

export interface ServerDeps {
  fs: FsDeps;
  paths: Paths;
  env: Readonly<Record<string, string | undefined>>;
  fetch: Fetch;
  doctor: () => Promise<CheckResult[]>;
  now: () => Date;
  /** Static files by name (index.html, style.css, app.js, render.js, view.js). */
  asset: (name: string) => Promise<string | null>;
  /** Poll interval for the live stream, in ms. */
  pollMs?: number;
  /** Turn the SonarQube sync off (tests). */
  sync?: boolean;
}

const SECRET_KEYS = ["GITHUB_TOKEN", "SONAR_TOKEN", "TIRION_VORTEX_TOKEN", "DISCORD_WEBHOOK_URL", "OPENAI_API_KEY", "ANTHROPIC_API_KEY", "OPENROUTER_API_KEY"];

/** Last line of defence: no response ever carries a configured secret. */
export function scrubber(env: Readonly<Record<string, string | undefined>>): (text: string) => string {
  const secrets = SECRET_KEYS.map(k => env[k]).filter((v): v is string => typeof v === "string" && v.length >= 8);
  return text => secrets.reduce((t, s) => t.split(s).join("[REDACTED]"), text);
}

const TYPES: Record<string, string> = {
  "index.html": "text/html; charset=utf-8",
  "style.css": "text/css; charset=utf-8",
  "app.js": "text/javascript; charset=utf-8",
  "render.js": "text/javascript; charset=utf-8",
  "view.js": "text/javascript; charset=utf-8",
};

const CSP = "default-src 'self'; style-src 'self' https://fonts.googleapis.com; font-src https://fonts.gstatic.com; img-src 'self' data:; connect-src 'self'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'";

function headers(type: string): Record<string, string> {
  return {
    "Content-Type": type,
    "Content-Security-Policy": CSP,
    "X-Content-Type-Options": "nosniff",
    "Referrer-Policy": "no-referrer",
    "Cache-Control": "no-store",
  };
}

export function allowedOrigins(port: number): string[] {
  return [`http://localhost:${port}`, `http://127.0.0.1:${port}`];
}

async function readBody(req: http.IncomingMessage, limit = 16_384): Promise<unknown> {
  let size = 0;
  const chunks: Buffer[] = [];
  for await (const chunk of req) {
    size += (chunk as Buffer).length;
    if (size > limit) throw new Error("too large");
    chunks.push(chunk as Buffer);
  }
  const text = Buffer.concat(chunks).toString("utf8");
  return text ? JSON.parse(text) : {};
}

export function createDashboard(deps: ServerDeps): { server: http.Server; close: () => void } {
  // The port the page is opened on: DASHBOARD_PORT, else the one the server listens on.
  const port = () => Number(deps.env.DASHBOARD_PORT) || (server.address() as { port?: number } | null)?.port || 4000;
  const scrub = scrubber(deps.env);
  const startDeps: StartDeps = { fs: deps.fs, paths: deps.paths, env: deps.env, fetch: deps.fetch, doctor: deps.doctor, now: deps.now };
  const sonar = new Sonar(deps.fetch, deps.env.SONAR_HOST_URL, deps.env.SONAR_TOKEN);
  const projectKey = async () => {
    const target = await readJson<{ sonarProjectKey?: string }>(deps.fs, `${deps.paths.state}/target.json`);
    return target?.sonarProjectKey || deps.env.SONAR_PROJECT_KEY?.trim() || null;
  };
  let sync: SyncLoop | null = null;
  if (deps.sync !== false) {
    sync = startSync({
      sonar,
      projectKey,
      append: async line => {
        await deps.fs.mkdir(deps.paths.state);
        const path = `${deps.paths.state}/sonar-history.jsonl`;
        let old = "";
        try {
          old = await deps.fs.readFile(path);
        } catch {
          // first snapshot
        }
        await deps.fs.writeFile(path, old + line);
      },
      now: deps.now,
    });
  }

  const send = (res: http.ServerResponse, status: number, body: string, type = "application/json; charset=utf-8") => {
    res.writeHead(status, headers(type));
    res.end(scrub(body));
  };
  const json = (res: http.ServerResponse, status: number, value: unknown) => send(res, status, JSON.stringify(value));
  const liveData = async () => loadData(deps.fs, deps.paths, deps.env, await currentRunId(deps.fs, deps.paths, deps.env.RUN_ID), true);

  const streams = new Set<() => void>();
  const pollMs = deps.pollMs ?? 1000;

  async function stream(req: http.IncomingMessage, res: http.ServerResponse) {
    res.writeHead(200, { ...headers("text/event-stream; charset=utf-8"), Connection: "keep-alive" });
    res.write("retry: 2000\n\n");
    const lastId = Number(req.headers["last-event-id"]);
    let sentLines = Number.isInteger(lastId) && lastId >= 0 ? lastId : -1;
    let runId: string | null = null;
    let signature = "";
    let closed = false;
    const tick = async () => {
      if (closed) return;
      try {
        const id = await currentRunId(deps.fs, deps.paths, deps.env.RUN_ID);
        if (id !== runId) {
          runId = id;
          if (sentLines === -1 || id === null) sentLines = -1;
        }
        const events = id ? await readJsonl<CrewEvent>(deps.fs, `${deps.paths.runs}/${id}/events.jsonl`) : [];
        if (sentLines === -1) sentLines = events.length; // a new page starts from now; it fetched the rest
        if (events.length < sentLines) sentLines = 0; // a new night
        for (let i = sentLines; i < events.length; i++) {
          const e = events[i]!;
          res.write(`id: ${i + 1}\nevent: line\ndata: ${scrub(JSON.stringify(e))}\n\n`);
          if (/MERGE/.test(e.kind)) sync?.poke();
        }
        sentLines = events.length;
        const parts: string[] = [String(id), String(events.length)];
        for (const f of ["ledger.json", "ledger-moves.jsonl", "run.json", "control.json", "sonar-history.jsonl", "target.json"]) {
          try {
            const s = await deps.fs.stat(`${deps.paths.state}/${f}`);
            parts.push(`${s.size}:${s.mtimeMs}`);
          } catch {
            parts.push("-");
          }
        }
        const sig = parts.join("|");
        if (sig !== signature) {
          signature = sig;
          res.write(`event: change\ndata: {}\n\n`);
        }
      } catch {
        // a file vanished mid-read; the next tick catches up
      }
    };
    const timer = setInterval(() => void tick(), pollMs);
    const keepAlive = setInterval(() => res.write(": ping\n\n"), 25_000);
    const stop = () => {
      closed = true;
      clearInterval(timer);
      clearInterval(keepAlive);
      streams.delete(stop);
    };
    streams.add(stop);
    req.on("close", stop);
    await tick();
  }

  async function post(req: http.IncomingMessage, res: http.ServerResponse, path: string) {
    const origin = req.headers.origin;
    if (!origin || !allowedOrigins(port()).includes(origin)) return json(res, 403, { error: "Requests are accepted only from the dashboard's own page." });
    if (!String(req.headers["content-type"] ?? "").startsWith("application/json")) return json(res, 415, { error: "Send JSON." });
    let body: Record<string, unknown>;
    try {
      body = (await readBody(req)) as Record<string, unknown>;
    } catch {
      return json(res, 400, { error: "The request body is not valid JSON." });
    }
    const forkUrl = typeof body.forkUrl === "string" ? body.forkUrl : "";
    try {
      switch (path) {
        case "/api/check":
          return json(res, 200, await checkFork(forkUrl, startDeps));
        case "/api/preview": {
          const checked = await checkFork(forkUrl, startDeps);
          if (!checked.ok || !checked.repo || !checked.sonarProjectKey) return json(res, 200, { check: checked });
          return json(res, 200, { check: checked, preview: await preview(checked.repo, checked.sonarProjectKey, startDeps) });
        }
        case "/api/start":
          return json(res, 200, await requestStart(forkUrl, startDeps));
        case "/api/policy": {
          if (typeof body.rule !== "string" || typeof body.enabled !== "boolean") return json(res, 400, { error: "Send a rule and enabled." });
          await setPolicyRule(body.rule, body.enabled, startDeps);
          return json(res, 200, { ok: true });
        }
        case "/api/stop":
          await setControl("stop", startDeps);
          return json(res, 200, { ok: true });
        case "/api/resume":
          await setControl("run", startDeps);
          return json(res, 200, { ok: true });
        default:
          return json(res, 404, { error: "Not found." });
      }
    } catch (error) {
      return json(res, 409, { error: error instanceof Error ? error.message : "That did not work." });
    }
  }

  async function get(req: http.IncomingMessage, res: http.ServerResponse, path: string) {
    if (path === "/" || path === "/index.html") {
      const page = await deps.asset("index.html");
      return page ? send(res, 200, page, TYPES["index.html"]) : send(res, 500, "missing page", "text/plain");
    }
    const file = path.slice(1);
    if (file in TYPES) {
      const body = await deps.asset(file);
      return body ? send(res, 200, body, TYPES[file]) : send(res, 404, "not found", "text/plain");
    }
    if (path === "/api/data") return json(res, 200, await liveData());
    if (path === "/api/state") return json(res, 200, buildView(await liveData(), deps.now().getTime()));
    if (path === "/api/stream") return stream(req, res);
    if (path === "/api/nights") {
      const nights = [];
      for (const id of await listNightFolders(deps.fs, deps.paths)) {
        const summary = await readJson<Record<string, unknown>>(deps.fs, `${deps.paths.runs}/${id}/summary.json`);
        nights.push({ id, summary });
      }
      return json(res, 200, nights);
    }
    const night = /^\/api\/nights\/([^/]+)\/data$/.exec(path);
    if (night) {
      const id = decodeURIComponent(night[1]!);
      if (!validRunId(id) || !(await listNightFolders(deps.fs, deps.paths)).includes(id)) return json(res, 404, { error: "No such night." });
      return json(res, 200, await loadData(deps.fs, deps.paths, deps.env, id, false));
    }
    if (path === "/api/log.txt" || path === "/api/upstream.md") {
      const id = await currentRunId(deps.fs, deps.paths, deps.env.RUN_ID);
      const name = path === "/api/log.txt" ? "night-shift.log" : "upstream-pr.md";
      try {
        const text = id ? await deps.fs.readFile(`${deps.paths.runs}/${id}/${name}`) : "";
        return send(res, 200, text, "text/plain; charset=utf-8");
      } catch {
        return send(res, 404, "", "text/plain; charset=utf-8");
      }
    }
    const item = /^\/api\/items\/([^/]+)$/.exec(path);
    if (item) {
      const data = await liveData();
      const id = decodeURIComponent(item[1]!);
      const found = data.items.find(i => i.id === id);
      return found ? json(res, 200, found) : json(res, 404, { error: "No such item." });
    }
    return json(res, 404, { error: "Not found." });
  }

  const server = http.createServer((req, res) => {
    const url = new URL(req.url ?? "/", "http://localhost");
    const run = req.method === "POST" ? post(req, res, url.pathname) : req.method === "GET" ? get(req, res, url.pathname) : Promise.resolve(json(res, 405, { error: "Method not allowed." }));
    run.catch(() => {
      if (!res.headersSent) json(res, 500, { error: "Something went wrong on the dashboard server." });
      else res.end();
    });
  });

  return {
    server,
    close: () => {
      sync?.stop();
      for (const stop of [...streams]) stop();
      server.close();
      server.closeAllConnections();
    },
  };
}
