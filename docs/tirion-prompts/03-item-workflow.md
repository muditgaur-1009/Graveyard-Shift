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

## Tests
With stub steps: a full run moves the item to `merged` (stub gate passes);
kill simulation (throw inside `review`) then `runItem` again resumes at `review`
and does not call `triage` or `fix` a second time (count calls).

## Done means
`npm run check` passes.
