# 01 · Config and the run logger

## Goal
Typed settings from the environment, and the logger that writes the night's
evidence in `runs/`. Judges read these logs to check 6 unattended hours, so they
must be readable, continuous and honest.

## Build
- `src/config.ts`: `loadConfig(env)` returns a frozen, typed `Config` from the
  variables in `.env.example` (defaults as written there). It throws one error
  listing every missing or invalid value. `PLUG_TEST_STUB=1` makes the SonarQube
  and GitHub values optional. `RUN_ID` defaults to `<local date>-night`.
- `src/log/time.ts`: `isoLocal(date, tz)` gives an ISO timestamp with the zone's
  offset, such as `2026-12-20T23:00:05+05:30` (use `Intl`, no dependency).
- `src/log/scrub.ts`: `scrub(text, secrets)` replaces every secret value from the
  config (tokens, keys, webhook URL), and anything shaped like a GitHub token
  (`ghp_`, `github_pat_`), a SonarQube token (`squ_`, `sqp_`) or a Bearer header,
  with `[REDACTED]`.
- `src/log/logger.ts`: `createRunLogger({ dir, tz, secrets, now })` with
  `event(kind, fields)`. `fields` always has `agent` (NIGHT, SCOUT, TRIAGE,
  FIXER, REVIEWER, GATE, REPORTER) and `say`, one plain sentence a person can
  read without knowing the code (the dashboard in step 13 shows it), plus `item`
  when the event is about one issue. Each call appends:
  - one readable line to `night-shift.log`:
    `2026-12-20T23:41:07+05:30 FIXER    S1481@src/js/row.js  tirion exit=0 cost=$0.06 session=abc123`
    (kind padded to a fixed width, then the key facts);
  - the same event as one JSON line in `events.jsonl` (`ts`, `kind`, fields).
  Use `appendFileSync` so a SIGKILL never loses a written line. Scrub before writing.
- `src/state/atomic.ts`: `writeJsonAtomic(path, value)` writes `path.tmp`,
  `fsync`s it, renames it over `path`, then `fsync`s the folder. Every JSON file
  in `state/` (ledger, checkpoints, `run.json`, `control.json`) is written only
  through it, so a kill leaves either the old file or the new one, never half.
  `readJson(path, fallback)` ignores a leftover `.tmp`.
- `src/state/jsonl.ts`: `readJsonl(path)` for `events.jsonl`,
  `ledger-moves.jsonl` and `checkpoints.jsonl`. A kill during an append can
  leave the **last** line cut short: skip it and report it once
  (`TORN LINE file=<name> bytes=<n>`). A bad line anywhere else is real
  corruption: throw. Every reader of these files uses this function, including
  the dashboard (step 13) and the plug test (step 11).
- `heartbeat()` writes `HEARTBEAT queue=<n> in_flight=<n> done=<n> spend=$<x>`;
  the Night Manager will call it every 5 minutes.
- `runStart()` writes `RUN START human_input=disabled ...` and `runEnd(stats)`
  writes `RUN END duration=7h02m restarts=<n> human_inputs=0 ...`.
- Restart lines always say what caused them, so a judge can see from the log
  alone that nobody touched the run:
  `RESTART n=<k> cause=crash|chaos human_input=0` (Docker's restart policy
  brought the crew back by itself) and `RESUME item=<id> at=<step>
  replayed=<0|1> skipped_finished=<n>`. A start or resume by a person (the
  dashboard, `nf`) is logged with `human_input=1` instead (steps 09 and 13).

## Tests
Config defaults and errors; offset formatting in Asia/Kolkata; scrub of each
token shape and of configured secrets; logger writes both files, scrubbed, and
appends after a reopen (simulated restart); `writeJsonAtomic` leaves the old
file intact when the rename never happens; `readJsonl` skips a cut-short last
line and throws on a bad line in the middle.

## Done means
`npm run check` passes; coverage of the new files is 85% or more; no `console.log`
in `src/log/`.
