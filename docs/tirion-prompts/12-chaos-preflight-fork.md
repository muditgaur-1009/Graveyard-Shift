# 12 · Chaos, preflight and the fork's guardrails

## Chaos (scripts/chaos.sh): trial nights only
The official 6-hour run has **no deliberate kills**: it should show
`restarts=0` or only `cause=crash` restarts, and `human_inputs=0`, so nobody
can call it staged. Crash safety is proven separately: by the plug test
(step 11), in the demo video, and by a trial night with chaos whose log is
committed next to the official one.

- `scripts/chaos.sh` kills the crew at random during a **trial** night: about
  one kill every 40 to 80 minutes, never two within 20 minutes, never in the
  last 30 minutes (the report must go out). It refuses to start when
  `OFFICIAL_RUN=1` is set, and says why.
- Each kill: first write `state/chaos-kill.json` `{ at, n }` (so the restart is
  logged as `cause=chaos`, step 09), then
  `docker compose exec -T crew pkill -KILL -f night-manager`. Docker's restart
  policy brings it back. Log each kill to `runs/<night>/chaos.log` with its
  time.

## Night guard (scripts/night-guard.sh): keeps the Mac from ending the night
A Mac that sleeps, restarts for an update, or runs out of battery leaves a gap
in the log, and a gap is not 6 unattended hours. `npm run night-guard` (started
before the run, on the host):
- holds `caffeinate -dimsu` for the whole night (until `NIGHT_STOP_AT` plus 30
  minutes), so neither the Mac nor its disk sleeps;
- every 5 minutes writes one line to `runs/<night>/guard.log`: on AC power or
  battery (`pmset -g batt`), Ollama answering (`GET $OLLAMA_HOST/api/tags`),
  the crew container running, free disk. A problem is logged with
  `GUARD WARN`, never fixed by hand during the run;
- touches nothing in the crew: it only keeps the machine awake and records.

Before the official night (by hand, once): plug in the charger, turn off
automatic macOS updates and Docker Desktop's automatic updates, keep the lid
open, and set `OLLAMA_KEEP_ALIVE=-1` for the Ollama app
(`launchctl setenv OLLAMA_KEEP_ALIVE -1`, then restart Ollama) so the model is
not unloaded between items.

## Preflight (extend the doctor, do not duplicate it)
Add `npm run preflight` = `doctor --strict --live` plus night checks in
`src/doctor/`: `tirion vortex status` is reported (ready, or a warning saying the
crew runs without Vortex; never a failure); GitHub token can read the fork and
has push access; SonarQube token can read the project; at least 30 items would
be queued (dry-run Scout; the fork has 49 allowed issues plus the coverage lane); `TZ` is set. With `OFFICIAL_RUN=1` also: the night
guard is running, the Mac is on AC power, `chaos.sh` is not running, and
`state/` holds no leftovers from an earlier night (a fresh `RUN_ID`). Same
deps-injection pattern and tests.

## The fork (do once, by hand, with Tirion's help)
- `AGENTS.md` in the fork: its test command, minimal diffs, no public API
  changes, no lockfile or CI edits.
- `.tirion/hooks.json` in the fork: a PreToolUse hook that exits 2 (blocks) for
  `git push`, `rm -rf`, and edits to lockfiles, `.github/**` and build config.
  Approve once with `/hooks trust`.
- Branch protection on the fork's main: pull requests required, SonarQube check
  required.

## Done means
`npm run check` passes; `npm run preflight` is green on the overnight machine;
a 2-hour trial run with chaos on survives at least 2 kills with
`repeatedFinishedSteps=0`; `chaos.sh` refuses to run with `OFFICIAL_RUN=1`.
