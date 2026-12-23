# 11 · The pull-the-plug test

## Goal
`npm run plug-test` proves crash safety in about 60 seconds and prints PASS or
FAIL. Judges may run it themselves, with no keys, using `PLUG_TEST_STUB=1`.

## Build
- `fixtures/plug-repo/`: a tiny git repo built at test time (not committed as a
  nested repo) with 3 files and 3 fake issues.
- The stub worker, GitHub and SonarQube (step 04 and fakes) count every call
  they receive in `state/stub-calls.jsonl`, so the test can prove nothing
  outside was done twice.
- A test-only hook, active only when `PLUG_TEST_STUB=1`: `PLUG_KILL_AT=<point>`
  makes the Night Manager `SIGKILL` itself at that exact point, for the points
  a timer cannot hit reliably.
- `src/plug-test.ts`:
  1. **Baseline:** run the stub night once with no kill and keep its final
     ledger.
  2. **Default (what judges run):** fresh state; start the Night Manager as a
     child process; watch `events.jsonl` (with `readJsonl`) until item 2 is in
     `fixing`, then `SIGKILL` the child; start it again; wait for `RUN END`.
  3. **`--all`:** the same, once for each kill point: during `triage`, during
     `fix` after half the stub's edit, during `review`, during the gate wait,
     right after a ledger move and before its checkpoint
     (`PLUG_KILL_AT=after-ledger-move`), right after the merge and before the
     ledger moves (`PLUG_KILL_AT=after-merge`), and a double kill (killed
     again while it recovers).
  4. After each round check, from `ledger-moves.jsonl`, the stub call log and
     the fixture repo:
     - every finished step ran exactly once, and the one in-flight step was
       replayed and logged as `RESUME ... replayed=1`;
     - the in-flight item finished before any queued item started;
     - no PR was opened twice and no merge happened twice;
     - each fixed file has its edit exactly once (no half-edit left over);
     - the final ledger equals the baseline;
     - the log has `RESTART n=<k> cause=crash human_input=0`.
  5. Print a table (kill point, item, steps, runs per step, verdict) and PASS
     or FAIL; exit code 0 or 1.
- README "Judge guide" section: `npm run plug-test` (about a minute) and
  `npm run plug-test -- --all` (a few minutes), what PASS means, and a plain
  statement that stub mode fakes Tirion, GitHub and SonarQube while the real
  overnight log in `runs/` is the evidence for real runs.

## Tests
The verdict logic against hand-written move logs (pass; a repeated finished
step, a second PR, a duplicated edit, or a queued item started before the
in-flight one → fail).

## Done means
`npm run plug-test` passes 5 times in a row and `npm run plug-test -- --all`
passes, on the host and in Docker
(`docker compose run --rm -e PLUG_TEST_STUB=1 crew npm run plug-test -- --all`).
