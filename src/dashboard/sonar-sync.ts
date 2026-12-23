// What SonarQube itself says about the fork's main branch, every 5 minutes and
// right after a merge, appended to state/sonar-history.jsonl so the charts
// survive a restart. Read-only towards SonarQube. If it is down, the last
// snapshot stays and the next try waits longer (1, 2, 4, up to 15 minutes).
// It never writes to runs/: that folder is the crew's evidence. Written by Claude.
import type { Sonar } from "./remote.ts";
import type { SonarSnapshot } from "./view.ts";

export interface SyncDeps {
  sonar: Pick<Sonar, "measures" | "gate">;
  projectKey: () => Promise<string | null>;
  append: (line: string) => Promise<void>;
  now: () => Date;
}

const EVERY_MS = 5 * 60_000;
const MAX_BACKOFF_MS = 15 * 60_000;

/** One snapshot; on failure the line records the error so the page can say "retrying". */
export async function snapshot(deps: SyncDeps): Promise<SonarSnapshot | null> {
  const key = await deps.projectKey();
  if (!key) return null;
  const ts = deps.now().toISOString();
  let snap: SonarSnapshot;
  try {
    const [m, gate] = await Promise.all([deps.sonar.measures(key), deps.sonar.gate(key)]);
    snap = { ts, gate };
    if (m.violations !== undefined) snap.violations = m.violations;
    if (m.coverage !== undefined) snap.coverage = m.coverage;
    if (m.sqale_index !== undefined) snap.sqale_index = m.sqale_index;
    for (const k of ["code_smells", "bugs", "duplicated_lines_density"]) {
      if (m[k] !== undefined) (snap as unknown as Record<string, number>)[k] = m[k]!;
    }
  } catch (error) {
    snap = { ts, error: error instanceof Error ? error.message : "SonarQube did not answer" };
  }
  await deps.append(JSON.stringify(snap) + "\n");
  return snap;
}

/** The wait before the next try: 5 minutes after a good snapshot, doubling from 1 minute after failures. */
export function nextDelay(failuresInARow: number): number {
  if (failuresInARow <= 0) return EVERY_MS;
  return Math.min(MAX_BACKOFF_MS, 60_000 * 2 ** (failuresInARow - 1));
}

export interface SyncLoop {
  /** Ask now (after a MERGED event), without waiting for the timer. */
  poke: () => void;
  stop: () => void;
}

export function startSync(deps: SyncDeps, timers = { set: setTimeout, clear: clearTimeout }): SyncLoop {
  let failures = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let busy = false;
  let stopped = false;
  const run = async () => {
    if (busy || stopped) return;
    busy = true;
    try {
      const snap = await snapshot(deps);
      failures = snap?.error ? failures + 1 : 0;
    } finally {
      busy = false;
      if (!stopped) {
        timer = timers.set(run, nextDelay(failures));
        (timer as { unref?: () => void }).unref?.();
      }
    }
  };
  void run();
  return {
    poke: () => {
      if (timer) timers.clear(timer);
      void run();
    },
    stop: () => {
      stopped = true;
      if (timer) timers.clear(timer);
    },
  };
}
