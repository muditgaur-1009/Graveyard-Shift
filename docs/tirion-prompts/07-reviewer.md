# 07 · Reviewer: the second key

## Goal
The agent that writes a change never approves it. A second, read-only Tirion run
reviews the diff against the issue and the policy.

## Build
- `src/agents/reviewer.ts`: `review(item, deps)` takes the worktree diff and runs
  these checks first, with no model; any failure = changes needed:
  - the diff is not empty, and touches only the item's file (a Tirion run can
    exit 0 and change nothing: seen in the Tabulator trial, 2026-12-21);
  - the policy's size caps;
  - the item's `shape` (step 06): `rename-call` means every changed line equals
    the original line with the call replaced and nothing else; `delete-only`
    means no added lines, and every removed line is inside the statement
    SonarQube reported (in the Tabulator trial one fix deleted a needed `break`
    eleven lines above the reported line, and another rewrote a no-op into new
    behaviour; both passed all 576 tests);
  - a local rescan of the file shows the reported issue gone and no new issue
    (SonarSource's `eslint-plugin-sonarjs`, the same rules, runs in seconds;
    SonarQube's pull request analysis remains the final word in step 08).
  Only when all of these pass does it run Tirion with `--mode ask` and a review prompt that must end with one
  line: `VERDICT: APPROVE` or `VERDICT: CHANGES <reason>`. A missing verdict
  counts as CHANGES.
- One round of changes goes back to the Fixer with the reason; the second
  CHANGES sends the item to `needs_you`.
- Log `REVIEW <id> approve|changes reason="..." session=<id>`.

## Tests
Empty diff, wrong file, size cap; each shape against hand-written diffs (a pure
rename passes, a rename plus another edit fails; a deletion of the reported
line passes, a deletion elsewhere or any added line fails); the rescan check
with a fake scanner; verdict parsing (approve, changes, missing, both present →
changes); the round limit.

## Done means
`npm run check` passes.
