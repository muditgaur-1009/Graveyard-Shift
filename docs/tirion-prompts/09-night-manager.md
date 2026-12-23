# 09 · Night Manager: the entry point

## Goal
`src/night-manager.ts` runs the night: owns the queue, the budget and the clock,
starts one item workflow at a time, and survives being killed at any moment.
Docker restarts it (`restart: unless-stopped`); it must pick up where it left off.

## Start-up (the same code path for a first start and a restart)
1. `loadConfig`, open the run folder `runs/<RUN_ID>/` and the logger.
2. Clear what a kill can leave behind: kill any process group still listed in
   `state/children.json` (step 04), run `clearStaleLocks` on every worktree,
   ignore `.tmp` files (step 01's readers already do).
3. If `state/run.json` exists for this RUN_ID, this is a restart:
   - add 1 to `restarts` in `run.json` (atomic) **before** anything else, so a
     crash during recovery is still counted;
   - `cause=chaos` if `state/chaos-kill.json` names a kill in the last 2
     minutes (step 12 writes it just before killing; delete it after reading),
     otherwise `cause=crash`;
   - log `RESTART n=<k> cause=<cause> human_input=0`.
   Otherwise this is the first start: log `RUN START human_input=disabled
   model=<OMEGA_MODEL> tirion=<version> target=<TARGET_REPO>` and write
   `state/run.json`.
4. If `state/control.json` says `stop`, stay stopped: log
   `STOPPED still=true`, keep the heartbeat, and do nothing else until it says
   `run` (a crash never undoes a person's Stop; step 13).
5. **Finish what was in flight before anything new.** `recoverInFlight` (step
   02) gives the in-flight items in order; for each, `runItem` resumes it from
   its checkpoint (step 03). Only then is a queued item started.
6. Run Scout if the queue is empty or `scoutLastAt` in `run.json` is more than 2
   hours ago.

## What survives a restart, and where
Nothing that matters after a crash lives only in memory:

| Value | Kept in |
| --- | --- |
| Item states, attempts, PRs, cost | `state/ledger.json` |
| Next step inside an item | `state/checkpoints/<id>.json` |
| Spend so far (the budget) | computed from the ledger (`spentUsd()`) |
| Run start, `restarts`, `humanInputs`, `scoutLastAt`, `crashes` | `state/run.json` |
| Stop or run | `state/control.json` (step 13) |
| Night end time | `NIGHT_STOP_AT`, a wall-clock time, so a restart cannot stretch the night |

Write `run.json` through `writeJsonAtomic` every time one of its values
changes.

## Crash loops
If the same item is in flight for 3 restarts in a row (count in `run.json`
`crashes: { <item id>: n }`), it is poisoning the night: move it to
`needs_you` with reason `crashed the crew 3 times; left for a person`, log
`POISONED <id>`, and carry on with the next item. The night must never spend
its hours restarting on one issue.

## Loop
- Heartbeat every 5 minutes, idle or not (`setInterval`, unref'd).
- Pick the next item: fix lane first, coverage lane when the fix lane is empty.
- Stop taking new items when spend reaches `NIGHT_BUDGET_USD` or the local time
  passes `NIGHT_STOP_AT`. Then run the Reporter (step 10), log `RUN END ...`,
  write `summary.json`, and exit 0.
- An empty queue does not end the night: the hackathon needs 6 unattended
  hours. Log `IDLE queue=0`, keep the heartbeat, run Scout again every 2 hours,
  and stop only at `NIGHT_STOP_AT` or the budget.
- After a clean RUN END, a restart by Docker must do nothing but log
  `ALREADY DONE` and sleep (so the restart policy does not loop).
- Errors inside one item (a model timeout, a GitHub 5xx after its retries, a
  Tirion failure) end that item as `needs_you` with the reason; they never end
  the process. Only a real crash (an uncaught exception, out of memory, a kill)
  takes the crew down, and then Docker's restart policy brings it back with no
  human. Log uncaught errors with `CRASH error=<scrubbed message>` before
  exiting with code 1.
- Ollama, GitHub and SonarQube being briefly unreachable is not an error of the
  item: wait and retry with backoff (30 s, 2 min, 5 min) and log
  `WAITING for=<service>`, so a network blip at 3 AM costs minutes, not an
  issue.
- SIGTERM: finish the current step's write, log `STOP signal=SIGTERM`, exit.
- If `TARGET_REPO` is empty, wait for `state/target.json` (written by the
  dashboard's Start button; check every 5 s, log `WAITING for a fork link`
  every 5 minutes) and start the night with its `repo` and `sonarProjectKey`.
- At `RUN END`, copy `state/ledger.json` and `state/ledger-moves.jsonl` into
  `runs/<night>/`, so the dashboard can replay a finished night and judges can
  read the ledger next to the log.

## summary.json
`{ runId, start, end, unattendedSeconds, restarts, restartCauses: { crash,
chaos }, humanInputs, items: { merged, rejected, needs_you, queued },
replayedSteps, repeatedFinishedSteps, spendUsd, model, tirionVersion }`.
`repeatedFinishedSteps` comes from `ledger-moves.jsonl` and must be 0; the
Reporter (step 10) puts it in the Morning Report.

## Tests
With all agents faked and a fake clock: budget stop, clock stop, empty queue,
restart after a kill mid-item (no finished item re-runs, and the in-flight item
is finished before any queued one starts), a restart while stopped stays
stopped, `cause=chaos` versus `cause=crash`, `restarts` counted even when the
recovery itself is killed, a poisoned item after 3 restarts, a dead Ollama
waits instead of failing the item, ALREADY DONE.

## Done means
`npm run check` passes; `PLUG_TEST_STUB=1 npm run night` finishes on the fixture
repo (step 11) in under a minute.
