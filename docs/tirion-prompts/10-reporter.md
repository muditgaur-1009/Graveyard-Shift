# 10 · Reporter: the Morning Report

## Goal
A report judged on: clear, useful, honest about failures, fun to read. It is
written from ledger facts only, so it cannot invent work.

## Build
- `src/agents/reporter.ts`:
  1. Compute every number in code from `state/ledger.json`, `state/baseline.json`,
     `summary.json`, the SonarQube API (after numbers) and `events.jsonl`
     (kills, restarts, replays).
  2. Ask the Omega model (`OMEGA_MODEL`, no tools) for the headline only, from
     those numbers, with at most one joke. Fall back to a plain template if the
     model fails.
  3. Render `runs/<night>/morning-report.md` and `morning-report.html` (one page,
     inline CSS, readable on a phone), in this order: headline; Needs you (reason
     and link each); What changed (PR link, rule, lines, gate, Tirion cost);
     Scoreboard (issues and coverage before and after, gate status); What went
     wrong (failed attempts, rejections, gate failures, every kill and resume
     with times, each restart's cause and `human_input=0`, and
     `repeatedFinishedSteps`, which must read 0); Cost and time; Suggested plan
     for tonight.
  4. If `DISCORD_WEBHOOK_URL` is set, post the headline, the Needs you list and
     the report path.
- Every number links to its source (PR, SonarQube page, or log line number).

## Tests
Report from a fixture ledger (snapshot the Markdown); model failure uses the
template; Discord payload shape; nothing posted when the webhook is unset.

## Done means
`npm run check` passes; the report from the plug-test run reads well on a phone.
