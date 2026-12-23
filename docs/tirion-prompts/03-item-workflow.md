# 03 · One Omega workflow per item, with checkpoints

## Goal
Each item runs as its own Omega workflow whose checkpoints are written to disk
before the next step starts (cookbook recipe 39). A kill at any moment resumes
from the last checkpoint.

## Facts from the Omega docs (checked 2026-12-19)
- `defineWorkflow` builds the graph; with no `edges`, steps run in order, one
  superstep each. `AgentWorkflowRunner` runs it and has
  `resume(workflow, { input }, { checkpoint })`.
- After each superstep the runner emits `workflow.checkpointed` to `onEvent` and
  awaits it. A saver that writes synchronously (temp file + rename) is
  write-through.
- The step running when the process died runs again on resume. Every outside
  effect needs an idempotency check.
- `omega workflow run` (the CLI) saves only when the run returns: do not use it.
- Import from `@future-agi/omega-core`, never `@omega/core`.
- Read the installed package's types in `node_modules/@future-agi/omega-core/dist`
  for exact signatures before writing code; if something here is wrong, say so.

## Build
- `src/omega/checkpoint-saver.ts`: `checkpointSaver(dir)` returns an `onEvent`
  handler that keeps `state/checkpoints/<item id>.json` (atomic) and appends to
  `checkpoints.jsonl`; `readCheckpoint(dir, id)`.
- `src/omega/item-workflow.ts`: `itemWorkflow(deps)` with steps
  `triage → fix → review → gate`, each a tool step calling the agent modules
  (stubs for now; steps 04 to 08 fill them in). `runItem(item, deps)` starts a
  new run, or resumes when a checkpoint exists.
- Each step moves the ledger (step 02) and logs a handoff line, for example
  `HANDOFF  S1481@row.js  fixer → reviewer`.

## Resuming from exactly the same place
- **Order of writes in every step:** do the step's work, move the ledger (with
  the step's `stepId`), then let the runner write the checkpoint. A kill at any
  point therefore leaves the ledger at most one step ahead of the checkpoint,
  never behind; on resume that one step runs again and its ledger move is a
  no-op (step 02's `stepId` rule).
- **The checkpoint holds each finished step's output**, so later steps never
  recompute it: `baseSha` from triage, the fix's diff hash and Tirion session
  id, the review verdict, the PR number and `gateWaitSince` from the gate.
- **Every step is safe to run twice.** Before its work, each step checks whether
  its result already exists:
  - *triage*: a verdict already in the ledger for this item is reused (the model
    is not asked again);
  - *fix*: if the worktree's diff hash equals the one in the checkpoint, the fix
    is done; otherwise the fix was cut off, so `resetWorktree(worktree, baseSha)`
    (step 04) first, then run Tirion again on a clean tree. A half-written
    change is never reviewed, merged or built on;
  - *review*: reads the worktree diff again; it changes nothing, so it can
    simply run again;
  - *gate*: the idempotency checks of step 08.
- `runItem` logs `RESUME item=<id> at=<step> replayed=<0|1>
  skipped_finished=<n>` whenever it resumes from a checkpoint.

## Tests
With stub steps: a full run moves the item to `merged` (stub gate passes). Then a
kill simulation at each of these points, followed by `runItem` again, must end
in the same final ledger as the run with no kill, with every finished step
called exactly once (count calls):
- inside each step (`triage`, `fix`, `review`, `gate`);
- after a step's ledger move but before its checkpoint is written;
- inside `fix` after the stub has written half its edit: the resumed fix starts
  from a reset worktree, and the final file has the edit exactly once.

## Done means
`npm run check` passes.
