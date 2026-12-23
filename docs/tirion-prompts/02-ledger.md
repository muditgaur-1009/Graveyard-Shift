# 02 · The ledger

## Goal
One durable record of every work item and its state. On restart it tells the
crew exactly what is finished, so no finished step ever runs twice.

## Item
`{ id, sonarKey, lane: "fix" | "coverage", rule?, file, line?, severity?,
message, state, attempts, history: [{ ts, from, to, note, stepId }], pr?,
branch?, baseSha?, gateWaitSince?, lastStepId?, tirionSessions: string[],
costUsd, reason? }`.
`id` is stable: the SonarQube issue key for the fix lane, `cov:<file path>` for
the coverage lane.

## States and allowed moves
```
queued → triaged → fixing → fixed → reviewing → approved → pr_open → gate_wait → merged
triaged → rejected                       (policy said no; goes to the report)
reviewing → fixing                       (changes requested; once)
gate_wait → fixing                       (gate failed; once, with the findings)
any non-final → needs_you                (second failure, timeout, budget, error)
```
Final states: `merged`, `rejected`, `needs_you`. Any other move throws.
There is no move backwards on a restart: an item stays in the state it reached,
and its Omega checkpoint (step 03) says which step runs next.

## One truth after a crash
- The ledger is the truth for **what state an item is in**. Its checkpoint
  (step 03) is the truth for **which step inside the item runs next**. Nothing
  else (memory, the dashboard, the log) is ever read back to decide.
- Every move carries a `stepId`: `<item id>:<step>:<attempt>`, for example
  `AZ-1481:fix:1`. A move whose `stepId` equals the item's `lastStepId` is a
  replay of a step that already wrote its result: it changes nothing, does not
  throw, and is logged as `REPLAYED <id> step=<step>`. This is what makes a kill
  between "ledger written" and "checkpoint written" harmless.
- `attempts` grows only on a move into `fixing` with a **new** `stepId`, so a
  replay never gives an item an extra try or counts one twice.
- Values that must survive restarts are stored on the item the first time they
  are known and never overwritten: `baseSha` (the fork's commit when the fix
  started), `branch`, `pr`, `gateWaitSince`.

## Build
- `src/ledger/types.ts`: the item type, the state union, the move table.
- `src/ledger/ledger.ts`: `openLedger(dir, { now })` loads `state/ledger.json`
  (missing file = empty ledger) and returns
  `add(items)` (skips ids already present: Scout may run again),
  `move(id, to, { note?, stepId?, patch? })` (returns `{ replayed }`), `get(id)`,
  `list(filter?)`, `nextQueued(lane?)`,
  `counts()`, `spentUsd()` (sum of `costUsd`: the budget is always computed from
  here, never kept in a second place), and `inFlight()`: every item that is
  neither final nor `queued`, oldest last move first.
- Every write goes through `writeJsonAtomic` (step 01). Write the ledger first,
  then append the move to `state/ledger-moves.jsonl` (the audit trail the plug
  test reads with `readJsonl`, and the dashboard draws its flow graph and
  charts from), one JSON line per move: `{ id, ts, from, to, note?, stepId? }`.
- Each item also keeps SonarQube's `effort` (such as `5min`) from the Scout, so
  the Morning Report and the dashboard can count the debt removed.
- `src/ledger/types.ts` also exports `FINAL_STATES` and `canMove(from, to)`.
  `state/ledger.json` holds `{ items: [...] }`; checkpoints live in
  `state/checkpoints/<encodeURIComponent(id)>.json` (step 03).
- `recoverInFlight()` (a ledger method): on start-up, returns the in-flight items in the order
  they must be finished. It moves nothing. Items in a final state with a
  leftover checkpoint get the checkpoint deleted (a finished item never
  resumes).

## Tests
The tests in `test/ledger/` are written first (by Claude) and are the
specification: make them pass without changing them. They cover: every allowed move; illegal moves throw; `add` is idempotent; a ledger reopened
from disk equals the one written; a leftover `.tmp` from a killed write is ignored
and the previous file is intact; a repeated `stepId` is a no-op and does not
grow `attempts`; `baseSha`, `pr` and `gateWaitSince` are never overwritten;
`recoverInFlight` returns in-flight items in order and drops checkpoints of
finished items.

## Done means
`npm run check` passes; the state table above appears in a doc comment in `types.ts`.
