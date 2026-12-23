// Reads what the crew writes, tolerantly: while the crew is being killed the last
// line of a .jsonl file can be cut short and a .tmp file can sit next to a JSON
// file. The dashboard shows the last good state, never an error.
// Written by Claude; switch to step 01's readJson/readJsonl once they pass.
import type { Control, CrewEvent, DashboardData, LedgerItem, Move, RunInfo, Settings, SonarSnapshot } from "./view.ts";

export interface FsDeps {
  readFile: (path: string) => Promise<string>;
  writeFile: (path: string, text: string) => Promise<void>;
  rename: (from: string, to: string) => Promise<void>;
  readdir: (path: string) => Promise<string[]>;
  stat: (path: string) => Promise<{ size: number; mtimeMs: number; isDirectory: boolean }>;
  mkdir: (path: string) => Promise<void>;
}

export interface Paths {
  root: string;
  runs: string;
  state: string;
  policy: string;
}

export function pathsFrom(root: string): Paths {
  return { root, runs: `${root}/runs`, state: `${root}/state`, policy: `${root}/policy.yaml` };
}

/** Parse JSON Lines; skip a cut-short last line and any line that is not an object. */
export function parseJsonl<T>(text: string): T[] {
  const out: T[] = [];
  const lines = text.split("\n");
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]!.trim();
    if (!line) continue;
    try {
      const v: unknown = JSON.parse(line);
      if (v && typeof v === "object" && !Array.isArray(v)) out.push(v as T);
    } catch {
      // A torn line: only the last one can be torn by a kill; skip it either way.
    }
  }
  return out;
}

export async function readJson<T>(fs: FsDeps, path: string): Promise<T | null> {
  try {
    return JSON.parse(await fs.readFile(path)) as T;
  } catch {
    return null;
  }
}

export async function readJsonl<T>(fs: FsDeps, path: string): Promise<T[]> {
  try {
    return parseJsonl<T>(await fs.readFile(path));
  } catch {
    return [];
  }
}

/** Write a JSON file so a kill leaves the old file or the new one, never half. */
export async function writeJsonAtomic(fs: FsDeps, path: string, value: unknown): Promise<void> {
  const tmp = `${path}.tmp`;
  await fs.writeFile(tmp, JSON.stringify(value, null, 2) + "\n");
  await fs.rename(tmp, path);
}

/** The ledger file's items, whatever its outer shape (array, { items: [...] }, { items: {...} } or { id: item }). */
export function ledgerItems(raw: unknown): LedgerItem[] {
  if (!raw || typeof raw !== "object") return [];
  const asList = (v: unknown): LedgerItem[] => {
    if (Array.isArray(v)) return v.filter(x => x && typeof x === "object" && typeof (x as LedgerItem).id === "string");
    if (v && typeof v === "object") {
      return Object.entries(v as Record<string, unknown>)
        .filter(([, x]) => x && typeof x === "object")
        .map(([id, x]) => ({ id, ...(x as object) }) as LedgerItem);
    }
    return [];
  };
  if (Array.isArray(raw)) return asList(raw);
  const r = raw as Record<string, unknown>;
  if ("items" in r) return asList(r.items);
  return asList(r).filter(i => typeof i.state === "string");
}

const RUN_ID = /^[A-Za-z0-9._-]{1,80}$/;
export const validRunId = (id: string): boolean => RUN_ID.test(id) && id !== "." && id !== "..";

/** The night being shown: state/run.json's runId, else RUN_ID, else the newest folder in runs/. */
export async function currentRunId(fs: FsDeps, paths: Paths, envRunId: string | undefined): Promise<string | null> {
  const run = await readJson<RunInfo>(fs, `${paths.state}/run.json`);
  if (run?.runId && validRunId(run.runId)) return run.runId;
  if (envRunId && validRunId(envRunId)) return envRunId;
  const nights = await listNightFolders(fs, paths);
  return nights[0] ?? null;
}

/** Night folders in runs/, newest first. */
export async function listNightFolders(fs: FsDeps, paths: Paths): Promise<string[]> {
  let names: string[];
  try {
    names = await fs.readdir(paths.runs);
  } catch {
    return [];
  }
  const withTime: { name: string; mtime: number }[] = [];
  for (const name of names) {
    if (!validRunId(name)) continue;
    try {
      const s = await fs.stat(`${paths.runs}/${name}`);
      if (s.isDirectory) withTime.push({ name, mtime: s.mtimeMs });
    } catch {
      // gone between readdir and stat
    }
  }
  return withTime.sort((a, b) => b.mtime - a.mtime).map(x => x.name);
}

export function settingsFrom(env: Readonly<Record<string, string | undefined>>): Settings {
  const budget = Number(env.NIGHT_BUDGET_USD);
  return {
    nightStopAt: /^\d{1,2}:\d{2}$/.test(env.NIGHT_STOP_AT ?? "") ? env.NIGHT_STOP_AT! : "05:30",
    timeZone: env.TZ || "Asia/Kolkata",
    budgetUsd: Number.isFinite(budget) && budget > 0 ? budget : 12,
    repo: env.TARGET_REPO ?? "",
  };
}

/**
 * Everything the page draws for one night. For a live night the ledger and its
 * moves come from state/; a finished night's copies in runs/<night>/ win when
 * they exist (step 09 copies them there at RUN END).
 */
export async function loadData(fs: FsDeps, paths: Paths, env: Readonly<Record<string, string | undefined>>, runId: string | null, live: boolean): Promise<DashboardData> {
  const night = runId ? `${paths.runs}/${runId}` : null;
  // Replaying the night that is still in state/ (its copies reach runs/ only at RUN END).
  if (!live && runId) {
    const run = await readJson<RunInfo>(fs, `${paths.state}/run.json`);
    const copied = await readJson<unknown>(fs, `${night}/ledger.json`);
    if (run?.runId === runId && copied === null) {
      const data = await loadData(fs, paths, env, runId, true);
      return { ...data, control: null };
    }
  }
  const events = night ? await readJsonl<CrewEvent>(fs, `${night}/events.jsonl`) : [];
  const nightMoves = night ? await readJsonl<Move>(fs, `${night}/ledger-moves.jsonl`) : [];
  const nightLedger = night ? await readJson<unknown>(fs, `${night}/ledger.json`) : null;
  const moves = nightMoves.length || !live ? nightMoves : await readJsonl<Move>(fs, `${paths.state}/ledger-moves.jsonl`);
  const ledgerRaw = nightLedger ?? (live ? await readJson<unknown>(fs, `${paths.state}/ledger.json`) : null);
  const run = live ? await readJson<RunInfo>(fs, `${paths.state}/run.json`) : await readJson<RunInfo>(fs, `${night}/summary.json`);
  return {
    runId,
    events,
    moves,
    items: ledgerItems(ledgerRaw),
    run,
    control: live ? await readJson<Control>(fs, `${paths.state}/control.json`) : null,
    sonar: await readJsonl<SonarSnapshot>(fs, `${paths.state}/sonar-history.jsonl`),
    settings: settingsFrom(env),
    target: live ? await readJson<{ repo: string; requestedAt: string }>(fs, `${paths.state}/target.json`) : null,
  };
}

/** The real file system. */
export async function nodeFs(): Promise<FsDeps> {
  const fsp = await import("node:fs/promises");
  return {
    readFile: p => fsp.readFile(p, "utf8"),
    writeFile: (p, t) => fsp.writeFile(p, t, "utf8"),
    rename: (a, b) => fsp.rename(a, b),
    readdir: p => fsp.readdir(p),
    stat: async p => {
      const s = await fsp.stat(p);
      return { size: s.size, mtimeMs: s.mtimeMs, isDirectory: s.isDirectory() };
    },
    mkdir: async p => {
      await fsp.mkdir(p, { recursive: true });
    },
  };
}
