// The Night Manager: owns the queue and the clock, runs one item at a time, and
// picks up where it stopped after a crash. Start it with `npm run night`, or
// with scripts/night.sh, which restarts it if it dies. Written by Claude.
import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { agent, createProviderFromModel, runAgent } from "@future-agi/omega-core";
import { loadConfig } from "./config.ts";
import { cleanEnv, killGroup, run } from "./crew/proc.ts";
import { label, runItem } from "./crew/workflow.ts";
import type { Crew } from "./crew/workflow.ts";
import { judge, parsePolicy } from "./dashboard/policy.ts";
import { Sonar } from "./dashboard/remote.ts";
import { effortMinutes, nightLength } from "./dashboard/view.ts";
import { openLedger } from "./ledger/ledger.ts";
import type { NewItem } from "./ledger/types.ts";
import { createRunLogger } from "./log/logger.ts";
import { readJson, writeJsonAtomic } from "./state/atomic.ts";

interface Run { runId: string; start: string; stopAt: string; restarts: number; humanInputs: number; crashes: Record<string, number>; ended?: string }
const root = resolve(import.meta.dirname, "..");
const config = loadConfig(process.env);
const stateDir = process.env.STATE_DIR ?? join(root, "state");
const runDir = join(process.env.RUNS_DIR ?? join(root, "runs"), config.RUN_ID);
const workDir = process.env.WORK_DIR ?? join(process.env.HOME ?? root, "night-freight-work");
mkdirSync(runDir, { recursive: true });
mkdirSync(stateDir, { recursive: true });
const ledger = openLedger(stateDir);
const log = createRunLogger({ dir: runDir, tz: config.TZ, secrets: [config.GITHUB_TOKEN, config.SONAR_TOKEN, config.TIRION_VORTEX_TOKEN, config.DISCORD_WEBHOOK_URL, process.env.OPENROUTER_API_KEY ?? ""] });
const crew: Crew = { config, ledger, log, stateDir, runDir, repoDir: join(workDir, "repo"), treesDir: join(workDir, "trees") };
const night = (kind: string, say: string, facts: Record<string, unknown> = {}) => log.event(kind, { agent: "NIGHT", say, ...facts });
const sleep = (ms: number) => new Promise(r => setTimeout(r, ms));
const runFile = join(stateDir, "run.json");

for (const kind of ["uncaughtException", "unhandledRejection"] as const) process.on(kind, (e: unknown) => {
  night("CRASH", "The crew hit an unexpected error and stops; its supervisor restarts it.", { error: e instanceof Error ? e.message : String(e) });
  process.exit(1);
});

/** Scout: SonarQube's open issues through policy.yaml; neighbouring reported lines are one item. */
async function scout(): Promise<number> {
  const issues = await new Sonar((u, i) => fetch(u, i), config.SONAR_HOST_URL, config.SONAR_TOKEN).openIssues(config.SONAR_PROJECT_KEY);
  const policy = parsePolicy(readFileSync(join(root, "policy.yaml"), "utf8"));
  const fresh: NewItem[] = [];
  const places = new Set(ledger.list().flatMap(i => (i.lines ?? [i.line]).map(n => `${i.file}:${n}`)));
  let allowed = 0;
  for (const i of issues.sort((a, b) => a.component.localeCompare(b.component) || (a.line ?? 0) - (b.line ?? 0))) {
    const file = i.component.slice(i.component.indexOf(":") + 1);
    const verdict = judge(policy, { ...i, file });
    if (verdict.kind !== "allow" || verdict.entry.rule !== "javascript:S7773" || !i.line) continue;
    allowed++;
    if (places.has(`${file}:${i.line}`)) continue;
    places.add(`${file}:${i.line}`);
    const near = fresh.at(-1);
    if (near?.file === file && near.lines && i.line - (near.lines.at(-1) ?? 0) <= 6) {
      near.lines.push(i.line);
      near.effort = `${effortMinutes(near.effort) + effortMinutes(i.effort)}min`;
      continue;
    }
    fresh.push({ lines: [i.line], id: i.key, sonarKey: i.key, lane: "fix", rule: i.rule, file, line: i.line, severity: i.severity, message: i.message, effort: i.effort });
  }
  const added = ledger.add(fresh);
  log.event("SCOUT", { agent: "SCOUT", say: `SonarQube lists ${issues.length} open issues; ${allowed} are allowed by policy.yaml, ${added} new in the queue.`, open: issues.length, allowed, queued: added });
  return added;
}

async function prepareRepo(): Promise<void> {
  mkdirSync(crew.treesDir, { recursive: true });
  const env = cleanEnv();
  const must = async (cmd: string, args: string[], cwd: string) => { const r = await run(cmd, args, { cwd, env, timeoutMs: 600_000 }); if (r.code) throw new Error(`${cmd} ${args[0]}: ${r.stderr.slice(-300)}`); };
  if (!existsSync(join(crew.repoDir, ".git"))) await must("git", ["clone", "-q", `https://github.com/${config.TARGET_REPO}.git`, crew.repoDir], workDir);
  await must("git", ["fetch", "-q", "origin", config.TARGET_BASE_BRANCH], crew.repoDir);
  if (!existsSync(join(crew.repoDir, "node_modules"))) await must("npm", ["ci", "--ignore-scripts", "--no-audit", "--no-fund"], crew.repoDir);
}

async function report(state: Run): Promise<void> {
  const by = (s: string) => ledger.list(i => i.state === s);
  const merged = by("merged"), needs = by("needs_you"), rejected = by("rejected");
  const hours = (Date.now() - Date.parse(state.start)) / 3_600_000;
  const debt = merged.reduce((a, i) => a + effortMinutes(i.effort), 0);
  const facts = `${merged.length} merged, ${needs.length} need you, ${rejected.length} skipped, ${debt} minutes of tech debt removed, ${state.restarts} restarts, ${hours.toFixed(1)} hours`;
  let headline = `The night freight is in: ${facts}.`;
  try {
    const reporter = agent({ name: "Reporter", model: config.OMEGA_MODEL, instructions: "Write one friendly headline sentence, at most 25 words, for a developer's morning report. Use only the facts given; never invent a number. No markdown." });
    const text = String((await runAgent(reporter, facts, { providers: [createProviderFromModel(config.OMEGA_MODEL)] })).content ?? "").trim();
    if (text && text.length < 250) headline = text.split("\n")[0] ?? headline;
  } catch { /* the plain headline stands */ }
  const pr = (n?: number) => (n ? `[#${n}](https://github.com/${config.TARGET_REPO}/pull/${n})` : "none");
  writeFileSync(join(runDir, "morning-report.md"), [
    "# Morning report", "", headline, "", `**The facts:** ${facts}.`, "",
    "## Needs you", "", ...(needs.length ? needs.map(i => `- ${label(i)}: ${i.reason ?? ""} (pull request: ${pr(i.pr)})`) : ["Nothing."]), "",
    "## Merged, each passed by SonarQube", "", "| Issue | Pull request | Tries | Tirion session |", "| --- | --- | --- | --- |",
    ...merged.map(i => `| ${label(i)} | ${pr(i.pr)} | ${i.attempts} | ${i.tirionSessions.at(-1) ?? ""} |`), "",
    "## What went wrong", "", `- Restarts: ${state.restarts}. Human inputs: ${state.humanInputs}.`, ...rejected.map(i => `- Skipped ${label(i)}: ${i.reason ?? ""}`),
    `- Refused tries: ${ledger.list().reduce((a, i) => a + Math.max(0, i.attempts - 1), 0)}.`, `- Still queued: ${by("queued").length}.`, "",
  ].join("\n"));
  log.event("REPORT", { agent: "REPORTER", say: `Morning report written: ${facts}.` });
}

async function main(): Promise<void> {
  for (const pid of readJson<number[]>(join(stateDir, "children.json"), [])) killGroup(pid); // no orphan Tirion
  let state = readJson<Run | null>(runFile, null);
  if (state?.runId === config.RUN_ID && state.ended) return;
  if (state?.runId === config.RUN_ID) {
    state.restarts++;
    const stuck = ledger.inFlight()[0]?.id;
    state.crashes = stuck ? { [stuck]: (state.crashes[stuck] ?? 0) + 1 } : {};
    writeJsonAtomic(runFile, state);
    log.restart({ n: state.restarts, cause: "crash" });
  } else {
    const start = new Date();
    state = { runId: config.RUN_ID, start: start.toISOString(), stopAt: new Date(start.getTime() + nightLength(start.getTime(), config.NIGHT_STOP_AT, config.TZ) * 60_000).toISOString(), restarts: 0, humanInputs: 0, crashes: {} };
    writeJsonAtomic(runFile, state);
    const tirion = await run("tirion", ["--version"], { cwd: root, env: cleanEnv() });
    log.runStart({ model: config.OMEGA_MODEL, tirion: tirion.stdout.trim(), target: config.TARGET_REPO });
  }
  const current = state;
  const beat = setInterval(() => {
    const n = ledger.counts();
    log.heartbeat({ queue: n.queued ?? 0, inFlight: ledger.inFlight().length, done: (n.merged ?? 0) + (n.rejected ?? 0) + (n.needs_you ?? 0), spend: ledger.spentUsd() });
  }, 5 * 60_000);
  await prepareRepo();
  const over = () => Date.now() >= Date.parse(current.stopAt);
  let lastScout = 0, stopped = false;
  while (!over()) {
    if (readJson<{ action?: string }>(join(stateDir, "control.json"), {}).action === "stop") {
      if (!stopped) { stopped = true; current.humanInputs++; writeJsonAtomic(runFile, current); night("STOP", "Stopped by a person on the dashboard.", { by: "dashboard", human_input: 1 }); }
      await sleep(5_000);
      continue;
    }
    if (stopped) { stopped = false; current.humanInputs++; writeJsonAtomic(runFile, current); night("RESUME", "Resumed by a person on the dashboard.", { by: "dashboard", human_input: 1 }); }
    // Nothing new in the last 12 minutes, so the night ends on time with its report.
    const lastCall = Date.parse(current.stopAt) - Date.now() < 12 * 60_000;
    const next = ledger.recoverInFlight()[0] ?? (lastCall ? undefined : ledger.nextQueued());
    if (next) {
      if ((current.crashes[next.id] ?? 0) >= 3) {
        ledger.move(next.id, "needs_you", { patch: { reason: "crashed the crew 3 times; left for a person" } });
        night("POISONED", `${label(next)} crashed the crew 3 times, so it waits for a person.`, { item: next.id });
        continue;
      }
      await runItem(crew, next);
      continue;
    }
    if (Date.now() - lastScout > 30 * 60_000) {
      try { if (!(await scout())) night("IDLE", "The queue is empty. Staying on duty; the Scout looks again in 30 minutes.", { queue: 0 }); lastScout = Date.now(); }
      catch (e) { night("WAITING", "SonarQube did not answer; trying again in a minute.", { for: "SonarQube", error: e instanceof Error ? e.message : String(e) }); await sleep(60_000); }
      continue;
    }
    await sleep(5_000);
  }
  clearInterval(beat);
  await report(current);
  const ms = Date.now() - Date.parse(current.start), n = ledger.counts();
  const duration = `${Math.floor(ms / 3_600_000)}h${String(Math.floor(ms / 60_000) % 60).padStart(2, "0")}m`;
  log.runEnd({ duration, restarts: current.restarts, humanInputs: current.humanInputs });
  current.ended = new Date().toISOString();
  writeJsonAtomic(runFile, current);
  writeJsonAtomic(join(runDir, "summary.json"), { runId: current.runId, start: current.start, end: current.ended, unattendedSeconds: Math.round(ms / 1000), restarts: current.restarts, humanInputs: current.humanInputs, items: { merged: n.merged ?? 0, rejected: n.rejected ?? 0, needs_you: n.needs_you ?? 0, queued: n.queued ?? 0 }, spendUsd: ledger.spentUsd(), model: config.OMEGA_MODEL });
  for (const f of ["ledger.json", "ledger-moves.jsonl"]) if (existsSync(join(stateDir, f))) copyFileSync(join(stateDir, f), join(runDir, f));
}
await main();
process.exit(0);
