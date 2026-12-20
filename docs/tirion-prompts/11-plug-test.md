# 11 · The pull-the-plug test

## Goal
`npm run plug-test` proves crash safety in about 60 seconds and prints PASS or
FAIL. Judges may run it themselves, with no keys, using `PLUG_TEST_STUB=1`.

## Build
- `fixtures/plug-repo/`: a tiny git repo built at test time (not committed as a
  nested repo) with 3 files and 3 fake issues.
- `src/plug-test.ts`:
  1. Fresh temp state and run folders; `PLUG_TEST_STUB=1`.
  2. Start the Night Manager as a child process.
  3. Watch `events.jsonl` until item 2 is in `fixing`, then `SIGKILL` the child.
  4. Start it again; wait for `RUN END`.
  5. Read `ledger-moves.jsonl` and the stub's call log: every finished step ran
     exactly once; the one in-flight step was replayed and logged as such.
  6. Print a table (item, steps, runs per step, verdict) and PASS or FAIL; exit
     code 0 or 1.
- README "Judge guide" section: the one command, what PASS means, and a plain
  statement that stub mode fakes Tirion, GitHub and SonarQube while the real
  overnight log in `runs/` is the evidence for real runs.

## Tests
The verdict logic against hand-written move logs (pass, a repeated step → fail).

## Done means
`npm run plug-test` passes 5 times in a row, on the host and in Docker
(`docker compose run --rm -e PLUG_TEST_STUB=1 crew npm run plug-test`).
