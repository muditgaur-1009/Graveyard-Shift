// The dashboard's view model: pure functions, no I/O and no imports, so the same
// file runs in Node (tests, /api/state) and, with its types stripped by the
// server, in the browser (live view and replay). Written by Claude.

/** One line of runs/<night>/events.jsonl (step 01). */
export interface CrewEvent {
  ts: string;
  kind: string;
  agent?: string;
  say?: string;
  item?: string;
  [field: string]: unknown;
}

/** One line of the ledger's move log (step 02). */
export interface Move {
  id: string;
  ts: string;
  from?: string;
  to: string;
  note?: string;
  stepId?: string;
}

/** A ledger item (step 02); only the fields the page reads. */
export interface LedgerItem {
  id: string;
  lane?: string;
  rule?: string;
  file?: string;
  line?: number;
  message?: string;
  state?: string;
  attempts?: number;
  pr?: number | string;
  reason?: string;
  tirionSessions?: string[];
  effort?: string;
  effortMin?: number;
  costUsd?: number;
}

export interface RunInfo {
  runId?: string;
  start?: string;
  restarts?: number;
  humanInputs?: number;
}

export interface Control {
  action: "stop" | "run";
  at?: string;
}

export interface SonarSnapshot {
  ts: string;
  violations?: number;
  coverage?: number;
  sqale_index?: number;
  gate?: string;
  error?: string;
}

export interface Settings {
  nightStopAt: string;
  timeZone: string;
  budgetUsd: number;
  repo: string;
}

/** Everything the page needs, read from disk by the server. */
export interface DashboardData {
  runId: string | null;
  events: CrewEvent[];
  moves: Move[];
  items: LedgerItem[];
  run: RunInfo | null;
  control: Control | null;
  sonar: SonarSnapshot[];
  settings: Settings;
  target: { repo: string; requestedAt: string } | null;
}

export const AGENTS = [
  { id: "NIGHT", name: "Night Manager", job: "Runs the night: clock, budget, restarts" },
  { id: "SCOUT", name: "Scout", job: "Asks SonarQube what is open" },
  { id: "TRIAGE", name: "Triage", job: "Decides if an issue is safe to fix" },
  { id: "FIXER", name: "Fixer", job: "Has Tirion write the change" },
  { id: "REVIEWER", name: "Reviewer", job: "Checks size, tests and format" },
  { id: "GATE", name: "Gatekeeper", job: "Opens the PR, merges on a green gate" },
  { id: "REPORTER", name: "Reporter", job: "Writes the Morning Report" },
] as const;

export const STEPS = ["Scout", "Triage", "Fixer", "Reviewer", "Gate", "Merged"] as const;

/** Ledger state → index in STEPS (where the item is now). */
export const STATE_STEP: Record<string, number> = {
  queued: 0, triaged: 1, rejected: 1, fixing: 2, fixed: 3, reviewing: 3,
  approved: 4, pr_open: 4, gate_wait: 4, merged: 5, needs_you: 3,
};

export const STATE_NAME: Record<string, string> = {
  queued: "Queued", triaged: "Approved", rejected: "Skipped", fixing: "Fixing",
  fixed: "Fixed", reviewing: "Reviewing", approved: "Approved", pr_open: "PR open",
  gate_wait: "Gate check", merged: "Merged", needs_you: "Needs you",
};

export const FINAL_STATES = ["merged", "rejected", "needs_you"];

export type AgentState = "idle" | "working" | "waiting" | "down" | "done" | "stopped";
export type Tone = "bad" | "good" | "sys" | "";

export interface FeedLine {
  t: number;
  ts: string;
  agent: string;
  kind: string;
  item: string | null;
  say: string;
  raw: string;
  tone: Tone;
}

export interface ItemView {
  id: string;
  lane: "fix" | "coverage";
  rule: string;
  file: string;
  line: number | null;
  msg: string;
  state: string;
  tries: number;
  effortMin: number;
  pr: string;
  reason: string;
  sessions: string[];
  hist: { t: number; say: string }[];
  lastT: number;
}

export interface FlowCounts {
  found: number;
  triaged: number;
  skip: number;
  approved: number;
  fixed: number;
  toGate: number;
  revFail: number;
  needs: number;
  gateFail: number;
  merged: number;
}

export interface View {
  runId: string | null;
  phase: "idle" | "requested" | "running" | "stopped" | "down" | "finished";
  fork: string;
  startMs: number | null;
  length: number;
  t: number;
  restarts: number;
  humanInputs: number;
  agents: { id: string; name: string; job: string; state: AgentState; say: string; t: number | null }[];
  items: ItemView[];
  current: ItemView | null;
  flow: FlowCounts;
  figures: {
    debtRemoved: number; merged: number; needs: number; active: number;
    timeLeft: number; restarts: number; spent: number; budget: number; humanInputs: number;
  };
  banner: { t: number; say: string } | null;
  feed: FeedLine[];
  outHist: { t: number; merged: number; skipped: number; needs: number }[];
  sonarHist: { t: number; open: number | null; cov: number | null; debt: number }[];
  sync: null | {
    last: number; gate: string; prPassed: number; prFailed: number;
    firstOpen: number | null; lastOpen: number | null; firstCov: number | null; lastCov: number | null;
    retrying: boolean;
  };
}

const ms = (ts: string): number => {
  const v = Date.parse(ts);
  return Number.isNaN(v) ? 0 : v;
};

/** SonarQube effort ("5min", "1h10min", "2d"; a day is 8 hours) in minutes. */
export function effortMinutes(effort: string | undefined | null): number {
  if (!effort) return 0;
  const re = /(\d+)\s*(d|h|min)/g;
  let total = 0;
  let found = false;
  for (const m of effort.matchAll(re)) {
    found = true;
    const n = Number(m[1]);
    total += m[2] === "d" ? n * 480 : m[2] === "h" ? n * 60 : n;
  }
  return found ? total : 0;
}

/** Minutes past local midnight of an instant in a time zone. */
export function localMinutes(atMs: number, timeZone: string): number {
  const parts = new Intl.DateTimeFormat("en-GB", { timeZone, hour: "2-digit", minute: "2-digit", hourCycle: "h23" })
    .formatToParts(new Date(atMs));
  const h = Number(parts.find(p => p.type === "hour")?.value ?? 0);
  const m = Number(parts.find(p => p.type === "minute")?.value ?? 0);
  return h * 60 + m;
}

/** Minutes from the night's start until NIGHT_STOP_AT (the next time it comes round). */
export function nightLength(startMs: number, stopAt: string, timeZone: string): number {
  const [hh, mm] = stopAt.split(":").map(Number);
  const stop = (hh ?? 5) * 60 + (mm ?? 30);
  const len = (stop - localMinutes(startMs, timeZone) + 1440) % 1440;
  return len === 0 ? 1440 : len;
}

/** "HH:MM" of an instant in a time zone. */
export function clockAt(atMs: number, timeZone: string): string {
  const m = localMinutes(atMs, timeZone);
  return String(Math.floor(m / 60)).padStart(2, "0") + ":" + String(m % 60).padStart(2, "0");
}

const BAD = /KILL|CRASH|NEEDS|POISON|ERROR|FAIL|REJECT/;
const GOOD = /MERGE|RUN END|APPROVE/;
const SYS = /RESTART|RESUME|STOP|RUN START|IDLE|WAITING|HEARTBEAT|ALREADY|REPLAYED|TORN/;

export function toneOf(kind: string): Tone {
  if (BAD.test(kind)) return "bad";
  if (GOOD.test(kind)) return "good";
  if (SYS.test(kind)) return "sys";
  return "";
}

const RESERVED = new Set(["ts", "kind", "agent", "say", "item"]);

/** The raw log line, as in night-shift.log: time, kind, item, then key=value facts. */
export function rawLine(e: CrewEvent): string {
  const facts = Object.entries(e)
    .filter(([k, v]) => !RESERVED.has(k) && v !== undefined && v !== null && typeof v !== "object")
    .map(([k, v]) => `${k}=${String(v)}`);
  return [e.ts, e.kind, e.item ?? "", ...facts].filter(Boolean).join(" ");
}

export function emptyFlow(): FlowCounts {
  return { found: 0, triaged: 0, skip: 0, approved: 0, fixed: 0, toGate: 0, revFail: 0, needs: 0, gateFail: 0, merged: 0 };
}

/** How many items went along each edge of the flow graph, from the ledger's moves. */
export function flowCounts(moves: readonly Move[], itemCount: number): FlowCounts {
  const f = emptyFlow();
  f.found = itemCount;
  const triagedIds = new Set<string>();
  for (const m of moves) {
    if (m.from === "queued" && (m.to === "triaged" || m.to === "rejected")) triagedIds.add(m.id);
    if (m.to === "rejected") f.skip++;
    if (m.from === "triaged" && m.to === "fixing") f.approved++;
    if ((m.from === "fixing" || m.from === "fixed") && m.to === "reviewing") f.fixed++;
    if (m.to === "pr_open") f.toGate++;
    if (m.from === "reviewing" && m.to === "fixing") f.revFail++;
    if (m.to === "needs_you") f.needs++;
    if ((m.from === "gate_wait" || m.from === "pr_open") && m.to === "fixing") f.gateFail++;
    if (m.to === "merged") f.merged++;
  }
  f.triaged = triagedIds.size;
  return f;
}

function itemViews(items: readonly LedgerItem[], moves: readonly Move[], events: readonly CrewEvent[], startMs: number, moveLog: ReadonlySet<string>): ItemView[] {
  const minute = (ts: string) => (ms(ts) - startMs) / 60000;
  const state = new Map<string, string>();
  const tries = new Map<string, number>();
  for (const m of moves) {
    state.set(m.id, m.to);
    if (m.to === "fixing" && !m.note?.startsWith("replay")) tries.set(m.id, (tries.get(m.id) ?? 0) + 1);
  }
  const hist = new Map<string, { t: number; say: string }[]>();
  for (const e of events) {
    if (!e.item) continue;
    const list = hist.get(e.item) ?? [];
    list.push({ t: minute(e.ts), say: e.say ?? e.kind });
    hist.set(e.item, list);
  }
  return items.map(it => {
    const h = hist.get(it.id) ?? [];
    const lane = it.lane === "coverage" ? "coverage" : "fix";
    return {
      id: it.id,
      lane,
      rule: it.rule ?? "",
      file: it.file ?? "",
      line: typeof it.line === "number" ? it.line : null,
      msg: it.message ?? "",
      // An item that only moves later in the log is still queued at this instant (replay).
      state: state.get(it.id) ?? (moveLog.has(it.id) ? "queued" : it.state) ?? "queued",
      tries: tries.get(it.id) ?? (moveLog.has(it.id) ? 0 : it.attempts) ?? 0,
      effortMin: it.effortMin ?? effortMinutes(it.effort),
      pr: it.pr == null ? "" : String(it.pr),
      reason: it.reason ?? "",
      sessions: it.tirionSessions ?? [],
      hist: h,
      lastT: h.length ? h[h.length - 1]!.t : -1,
    };
  });
}

/**
 * The whole page at one instant. `atMs` is "now" for a live night, or the replay
 * clock: only events, moves and snapshots up to it are used.
 */
export function buildView(data: DashboardData, atMs: number): View {
  const events = data.events.filter(e => ms(e.ts) <= atMs);
  const moves = data.moves.filter(m => ms(m.ts) <= atMs);
  const firstStart = events.find(e => e.kind === "RUN START");
  const startMs = data.run?.start ? ms(data.run.start) : firstStart ? ms(firstStart.ts) : null;
  const base = startMs ?? atMs;
  const length = startMs == null ? 390 : nightLength(startMs, data.settings.nightStopAt, data.settings.timeZone);
  const t = Math.max(0, (atMs - base) / 60000);
  const minute = (ts: string) => (ms(ts) - base) / 60000;

  const ended = events.some(e => e.kind === "RUN END");
  const restarts = events.filter(e => e.kind === "RESTART").length || data.run?.restarts || 0;
  const humanInputs = events.filter(e => /human_input=1/.test(rawLine(e)) || e.human_input === 1 || e.human_input === "1").length
    || data.run?.humanInputs || 0;
  const stopped = !ended && data.control?.action === "stop";

  // Agents: the newest event per agent; the newest event overall is the one working.
  const lastByAgent = new Map<string, CrewEvent>();
  for (const e of events) if (e.agent) lastByAgent.set(e.agent, e);
  // Heartbeats say the crew is alive; they do not say who is working.
  const newest = [...events].reverse().find(e => e.agent && e.agent !== "SONAR" && e.kind !== "HEARTBEAT");
  const lastHeartbeat = [...events].reverse().find(e => e.agent === "NIGHT");
  const crashed = (() => {
    const lastCrash = [...events].reverse().find(e => /KILL|CRASH/.test(e.kind));
    const lastRestart = [...events].reverse().find(e => e.kind === "RESTART");
    if (lastCrash && (!lastRestart || ms(lastCrash.ts) > ms(lastRestart.ts))) return true;
    return !ended && lastHeartbeat != null && atMs - ms(lastHeartbeat.ts) > 10 * 60000 && !stopped;
  })();

  const items = itemViews(data.items, moves, events, base, new Set(data.moves.map(m => m.id)));
  const gateWaiting = items.some(i => i.state === "gate_wait" || i.state === "pr_open");

  const agents = AGENTS.map(a => {
    const last = lastByAgent.get(a.id);
    let state: AgentState = "idle";
    if (ended) state = a.id === "NIGHT" || a.id === "REPORTER" ? "done" : "idle";
    else if (stopped) state = "stopped";
    else if (crashed) state = a.id === "NIGHT" ? "down" : "idle";
    else if (a.id === "GATE" && gateWaiting) state = newest?.agent === "GATE" ? "working" : "waiting";
    else if (newest && newest.agent === a.id && events.length) state = "working";
    return { id: a.id, name: a.name, job: a.job, state, say: last?.say ?? "Not started.", t: last ? minute(last.ts) : null };
  });

  // The item of the newest event that has one.
  const curId = [...events].reverse().find(e => e.item)?.item ?? null;
  const current = items.find(i => i.id === curId) ?? null;

  const flow = flowCounts(moves, items.length);

  // Charts: issues finished over the night, from the moves.
  const outHist: View["outHist"] = [];
  const counts = { merged: 0, skipped: 0, needs: 0 };
  outHist.push({ t: 0, ...counts });
  for (const m of moves) {
    if (m.to === "merged") counts.merged++;
    else if (m.to === "rejected") counts.skipped++;
    else if (m.to === "needs_you") counts.needs++;
    else continue;
    outHist.push({ t: minute(m.ts), ...counts });
  }

  const snaps = data.sonar.filter(s => ms(s.ts) <= atMs && !s.error);
  const nightSnaps = startMs == null ? snaps : snaps.filter(s => ms(s.ts) >= startMs - 30 * 60000);
  const baseline = nightSnaps[0];
  const sonarHist = nightSnaps.map(s => ({
    t: Math.max(0, minute(s.ts)),
    open: s.violations ?? null,
    cov: s.coverage ?? null,
    debt: Math.max(0, (baseline?.sqale_index ?? 0) - (s.sqale_index ?? baseline?.sqale_index ?? 0)),
  }));
  const lastSnap = nightSnaps[nightSnaps.length - 1];
  const latestTry = data.sonar.filter(s => ms(s.ts) <= atMs).at(-1);
  const gateEvents = events.filter(e => e.agent === "GATE" && /status=(OK|ERROR)/.test(rawLine(e)));
  const sync = lastSnap ? {
    last: minute(lastSnap.ts),
    gate: lastSnap.gate ?? "NONE",
    prPassed: gateEvents.filter(e => /status=OK/.test(rawLine(e))).length,
    prFailed: gateEvents.filter(e => /status=ERROR/.test(rawLine(e))).length,
    firstOpen: baseline?.violations ?? null,
    lastOpen: lastSnap.violations ?? null,
    firstCov: baseline?.coverage ?? null,
    lastCov: lastSnap.coverage ?? null,
    retrying: Boolean(latestTry?.error),
  } : null;

  const debtFromItems = items.filter(i => i.state === "merged" && i.lane === "fix").reduce((a, i) => a + i.effortMin, 0);
  const debtRemoved = sonarHist.length ? sonarHist[sonarHist.length - 1]!.debt : debtFromItems;
  const spent = data.items.reduce((a, i) => a + (i.costUsd ?? 0), 0);
  const active = items.filter(i => !FINAL_STATES.includes(i.state) && i.state !== "queued").length;

  const lastRestart = [...events].reverse().find(e => e.kind === "RESTART");
  const banner = lastRestart ? { t: minute(lastRestart.ts), say: lastRestart.say ?? "The crew restarted by itself." } : null;

  const feed: FeedLine[] = events.map(e => ({
    t: minute(e.ts), ts: e.ts, agent: e.agent ?? "NIGHT", kind: e.kind, item: e.item ?? null,
    say: e.say ?? e.kind, raw: rawLine(e), tone: toneOf(e.kind),
  }));

  let phase: View["phase"] = "idle";
  if (ended) phase = "finished";
  else if (stopped) phase = "stopped";
  else if (crashed) phase = "down";
  else if (events.length) phase = "running";
  else if (data.target) phase = "requested";

  return {
    runId: data.runId,
    phase,
    fork: data.target?.repo || data.settings.repo,
    startMs,
    length,
    t,
    restarts,
    humanInputs,
    agents,
    items,
    current,
    flow,
    figures: {
      debtRemoved,
      merged: items.filter(i => i.state === "merged").length,
      needs: items.filter(i => i.state === "needs_you").length,
      active,
      timeLeft: startMs == null ? length : Math.max(0, Math.round(length - t)),
      restarts,
      spent,
      budget: data.settings.budgetUsd,
      humanInputs,
    },
    banner,
    feed,
    outHist,
    sonarHist,
    sync,
  };
}
