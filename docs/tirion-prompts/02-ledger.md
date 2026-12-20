# 02 · The ledger

## Goal
One durable record of every work item and its state. On restart it tells the
crew exactly what is finished, so no finished step ever runs twice.

## Item
`{ id, sonarKey, lane: "fix" | "coverage", rule?, file, line?, severity?,
message, state, attempts, history: [{ ts, from, to, note }], pr?, branch?,
tirionSessions: string[], costUsd, reason? }`.
`id` is stable: the SonarQube issue key for the fix lane, `cov:<file path>` for
the coverage lane.

## States and allowed moves
```
queued → triaged → fixing → fixed → reviewing → approved → pr_open → gate_wait → merged
triaged → rejected                       (policy said no; goes to the report)
reviewing → fixing                       (changes requested; once)
gate_wait → fixing                       (gate failed; once, with the findings)
any non-final → needs_you                (second failure, timeout, budget, error)
fixing → queued                          (only on resume: in-flight step replayed)
```
Final states: `merged`, `rejected`, `needs_you`. Any other move throws.

## Build
- `src/ledger/types.ts`: the item type, the state union, the move table.
- `src/ledger/ledger.ts`: `openLedger(dir, { now })` loads `state/ledger.json`
  (missing file = empty ledger) and returns
  `add(items)` (skips ids already present: Scout may run again),
  `move(id, to, note, patch?)`, `get(id)`, `list(filter?)`, `nextQueued(lane?)`,
  `counts()`, and `inFlight()` (items in `fixing`, `reviewing`, `gate_wait`).
- Every write is atomic: write `ledger.json.tmp`, `fsync`, then `rename`.
  Also append each move to `state/ledger-moves.jsonl` (the audit trail the plug
  test reads).
- `recoverInFlight(log)`: on start-up, items left in `fixing` move back to
  `queued` with note `replayed in-flight step after restart`; the logger records
  `RESUME replayed=<n> skipped_finished=<n>`.

## Tests
Every allowed move; illegal moves throw; `add` is idempotent; a ledger reopened
from disk equals the one written; a leftover `.tmp` from a killed write is ignored
and the previous file is intact; `recoverInFlight` counts.

## Done means
`npm run check` passes; the state table above appears in a doc comment in `types.ts`.
