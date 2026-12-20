# 07 · Reviewer: the second key

## Goal
The agent that writes a change never approves it. A second, read-only Tirion run
reviews the diff against the issue and the policy.

## Build
- `src/agents/reviewer.ts`: `review(item, deps)` takes the worktree diff, checks
  the policy's size caps first (no model needed: over the cap = changes needed),
  then runs Tirion with `--mode ask` and a review prompt that must end with one
  line: `VERDICT: APPROVE` or `VERDICT: CHANGES <reason>`. A missing verdict
  counts as CHANGES.
- One round of changes goes back to the Fixer with the reason; the second
  CHANGES sends the item to `needs_you`.
- Log `REVIEW <id> approve|changes reason="..." session=<id>`.

## Tests
Size cap; verdict parsing (approve, changes, missing, both present → changes);
the round limit.

## Done means
`npm run check` passes.
