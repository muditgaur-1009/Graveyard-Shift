# 05 · Scout: fill the queue from SonarQube

## Goal
Read the fork's open issues and per-file coverage from SonarQube Cloud and add
work items to the ledger. Runs at start-up and every 2 hours.

## SonarQube Web API (Bearer `SONAR_TOKEN`, base `SONAR_HOST_URL`)
- Issues: `GET /api/issues/search?componentKeys=<SONAR_PROJECT_KEY>&resolved=false&ps=500&p=<n>`
  (page until done; keep `key`, `rule`, `component`, `line`, `severity`, `type`,
  `message`). Respect the 10,000-result cap.
- Coverage per file: `GET /api/measures/component_tree?component=<key>&metricKeys=coverage,uncovered_lines,ncloc&qualifiers=FIL&ps=500`
- Gate (used later by the Gatekeeper): `GET /api/qualitygates/project_status?projectKey=<key>&pullRequest=<n>`

## Build
- `src/sonar/client.ts`: a small typed client over injected `fetch`, with retry
  on 429/5xx (backoff) and a clear error on 401.
- `src/agents/scout.ts`: `scout(deps)` maps issues to fix-lane items and the
  least-covered files (lowest coverage, most uncovered lines, skipping test files
  and files over 600 lines) to coverage-lane items; calls `ledger.add`; logs
  `SCOUT found=<n> new=<n> fix=<n> coverage=<n>`. Also records the before
  numbers (issues by type, overall coverage) in `state/baseline.json` once, for
  the Morning Report.

## Tests
Client against recorded JSON fixtures (pagination, 429 then success, 401);
mapping; idempotent second run adds nothing.

## Done means
`npm run check` passes; run once by hand against the real fork and paste the
SCOUT line in the PR description.
