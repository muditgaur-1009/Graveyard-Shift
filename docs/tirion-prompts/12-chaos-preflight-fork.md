# 12 · Chaos, preflight and the fork's guardrails

## Chaos (scripts/chaos.sh)
Kills the crew at random during the official run: about 5 kills over 6 hours,
never two within 20 minutes. Each kill:
`docker compose exec -T crew pkill -KILL -f night-manager`. Docker's restart
policy brings it back. The script logs each kill to `runs/<night>/chaos.log`
with a timestamp; the Night Manager logs the matching RESTART. Never kill
during the last 30 minutes (the report must go out).

## Preflight (extend the doctor, do not duplicate it)
Add `npm run preflight` = `doctor --strict --live` plus night checks in
`src/doctor/`: `tirion vortex status` exits 0; GitHub token can read the fork and
has push access; SonarQube token can read the project; at least 80 items would
be queued (dry-run Scout); `TZ` is set. Same deps-injection pattern and tests.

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
a 2-hour trial run with chaos on survives at least 2 kills.
