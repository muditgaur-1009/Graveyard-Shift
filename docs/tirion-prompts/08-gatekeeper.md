# 08 · Gatekeeper: pull request, quality gate, merge

## Goal
Nothing merges until SonarQube passes the pull request. This is the step that
earns the "Best" integration level, so it must be boringly reliable.

## Every outside effect checks first (the step may be replayed after a kill)
- Branch `gs/<sonar issue key>` (or `gs/cov-<slug>`): push only if the remote
  head differs.
- PR: look for an open PR with that head before creating one.
- Merge: check whether the PR is already merged before merging.

## Build
- `src/github/client.ts`: GitHub REST over injected `fetch` with `GITHUB_TOKEN`
  (`GET/POST /repos/{owner}/{repo}/pulls`, `GET /pulls/{n}`,
  `PUT /pulls/{n}/merge` with `merge_method: "squash"`, check runs for the head
  SHA). Retry on 5xx and secondary rate limits.
- `src/agents/gatekeeper.ts`: push the branch (git, with the crew's identity),
  open the PR (title `fix(sonar): <rule> in <file>`; body: issue link, rule,
  Tirion session ids, reviewer verdict), wait for CI and the PR's quality gate
  (`api/qualitygates/project_status?projectKey=..&pullRequest=..`), polling every
  30 s up to `gate_wait_minutes`. OK → merge. ERROR → send the failed
  conditions back to the Fixer once, then `needs_you`. Timeout → `needs_you`.
- Log `GATE <id> pr=#<n> status=OK|ERROR|TIMEOUT` and `MERGE <id> pr=#<n> sha=<short>`.

## Tests
Each idempotency check (already pushed, PR exists, already merged); gate OK,
ERROR then retry, timeout; all against fakes.

## Done means
`npm run check` passes; one real PR on the fork goes through the gate by hand,
and the fork's branch protection requires the SonarQube check (screenshot in
`docs/`).
