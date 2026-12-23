# 08 · Gatekeeper: pull request, quality gate, merge

## Goal
Nothing merges until SonarQube passes the pull request. This is the step that
earns the "Best" integration level, so it must be boringly reliable.

## Every outside effect checks first (the step may be replayed after a kill)
- Branch `nf/<sonar issue key>` (or `nf/cov-<slug>`): push only if the remote
  head differs.
- PR: look for an open PR with that head before creating one.
- Merge: check whether the PR is already merged before merging; if it is, take
  its merge SHA and move the item to `merged` (the kill came after the merge).
- Waiting for the gate: `gateWaitSince` is saved on the item the first time
  (step 02) and the `gate_wait_minutes` limit is measured from it, so restarts
  never reset the clock. The PR number comes from the item, never from a new
  search that could pick a different PR.
- "Back to the Fixer once" is counted from the item's `attempts` in the ledger,
  so a restart cannot grant a second retry.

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
Each idempotency check (already pushed, PR exists, already merged, merged but
the ledger not yet moved); gate OK, ERROR then retry, timeout; a restart during
the wait keeps the original `gateWaitSince`; all against fakes.

## Done means
`npm run check` passes; one real PR on the fork goes through the gate by hand,
and the fork's branch protection requires the SonarQube check (screenshot in
`docs/`).
