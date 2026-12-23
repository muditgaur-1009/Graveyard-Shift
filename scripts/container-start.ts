// Decides which night a crew container works on, before the crew starts.
// Prints the run ID, or exits with 3 when another crew is already on the job.
// Used by scripts/docker-entrypoint.sh. Written by Claude.
import { existsSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";

export interface SavedRun { runId: string; stopAt: string; ended?: string }
export interface Facts {
  now: Date; tz: string;
  /** RUN_ID from .env; empty means "name it after today". */
  wanted: string;
  /** state/run.json, if there is one. */
  saved: SavedRun | null;
  /** The run ID the last crew container took (state/container-run). */
  mine: string;
  /** When the saved run's log last grew, in ms; 0 when it has no log. */
  lastLogMs: number;
}
export type Decision = { runId: string } | { refuse: string };

const HOUR = 3_600_000;
/** The crew logs a heartbeat every 5 minutes, so a quieter log means no crew is alive. */
const ALIVE = 6 * 60_000;

export function decide(f: Facts): Decision {
  const now = f.now.getTime();
  const open = f.saved && !f.saved.ended ? f.saved : null;
  if (open && open.runId !== f.mine && now - f.lastLogMs < ALIVE)
    return { refuse: `Another crew is already working on ${open.runId}. This container will not start a second one.` };
  if (f.wanted) return { runId: f.wanted };
  // A night is named after the day it began, so a restart after midnight keeps the name.
  if (open && now < Date.parse(open.stopAt) + HOUR) return { runId: open.runId };
  const day = new Intl.DateTimeFormat("en-CA", { timeZone: f.tz, year: "numeric", month: "2-digit", day: "2-digit" }).format(f.now);
  return { runId: `${day}-night` };
}

function main(): void {
  const root = join(import.meta.dirname, "..");
  const runFile = join(root, "state", "run.json"), mineFile = join(root, "state", "container-run");
  const saved = existsSync(runFile) ? (JSON.parse(readFileSync(runFile, "utf8")) as SavedRun) : null;
  const log = saved ? join(root, "runs", saved.runId, "night-shift.log") : "";
  const decision = decide({
    now: new Date(), tz: process.env.TZ?.trim() || "Asia/Kolkata", wanted: process.env.RUN_ID?.trim() ?? "", saved,
    mine: existsSync(mineFile) ? readFileSync(mineFile, "utf8").trim() : "",
    lastLogMs: log && existsSync(log) ? statSync(log).mtimeMs : 0,
  });
  if ("refuse" in decision) {
    process.stderr.write(`${decision.refuse}\n`);
    process.exitCode = 3;
    return;
  }
  writeFileSync(mineFile, `${decision.runId}\n`);
  process.stdout.write(decision.runId);
}

if (process.argv[1] === import.meta.filename) main();
