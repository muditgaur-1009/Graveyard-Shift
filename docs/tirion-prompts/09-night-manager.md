# 09 · Night Manager: the entry point

## Goal
`src/night-manager.ts` runs the night: owns the queue, the budget and the clock,
starts one item workflow at a time, and survives being killed at any moment.
Docker restarts it (`restart: unless-stopped`); it must pick up where it left off.

## Start-up
1. `loadConfig`, open the run folder `runs/<RUN_ID>/` and the logger.
2. If `state/run.json` exists for this RUN_ID, this is a restart: log
   `RESTART n=<k>`, run `recoverInFlight`, and resume any item that has a
   checkpoint. Otherwise log `RUN START human_input=disabled model=<OMEGA_MODEL>
   tirion=<version> target=<TARGET_REPO>` and write `state/run.json`.
3. Run Scout if the queue is empty or Scout last ran more than 2 hours ago.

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
- SIGTERM: finish the current step's write, log `STOP signal=SIGTERM`, exit.

## summary.json
`{ runId, start, end, unattendedSeconds, restarts, items: { merged, rejected,
needs_you, queued }, spendUsd, model, tirionVersion }`.

## Tests
With all agents faked and a fake clock: budget stop, clock stop, empty queue,
restart after a kill mid-item (no finished item re-runs), ALREADY DONE.

## Done means
`npm run check` passes; `PLUG_TEST_STUB=1 npm run night` finishes on the fixture
repo (step 11) in under a minute.
