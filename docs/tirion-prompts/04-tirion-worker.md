# 04 · The Tirion worker (and its stub)

## Goal
The only way the crew changes code: one headless Tirion run per item, in the
item's own git worktree, with Vortex on.

## The call
```
tirion --prompt @<prompt file> --cd <worktree> --format result-json \
  --prompt-permission-mode fail-on-ask --timeout <TIRION_TIMEOUT_SECONDS>
```
- `fail-on-ask` is mandatory: a permission question must fail, never wait for a
  human (that would break the unattended rule).
- Reviewer runs add `--mode ask` (read-only).
- Pass the environment explicitly: `TIRION_HOME`, `TIRION_VORTEX_*`, `PATH`,
  `HOME`, plus `OLLAMA_HOST` when the build model is local. Nothing else.
- `--format result-json` prints one JSON object on stdout (a `tirion: session ...`
  line and a summary line go to stderr). Fields seen in a real run (Tirion
  0.5.0.983, Ollama, 2026-12-19):
  `session_id`, `exit_code`, `exit_classification` ("success"),
  `outcome.status` ("completed"), `final_text`, `stop_reason`,
  `tools.{calls,errors,denials}`, `permissions.{mode,denied}`,
  `usage.session.{input_tokens,output_tokens,estimated_usd_micros}`,
  `provider`, `effective_model`. Cost in dollars = `estimated_usd_micros / 1e6`
  (0 on Ollama). Parse defensively; keep the raw JSON in the item's folder under
  `runs/<night>/items/<id>/`.

## Exit codes → what the crew does
| Code | Meaning | Crew action |
| --- | --- | --- |
| 0 | done | next step |
| 1 | failed | second attempt, then `needs_you` |
| 2, 3 | bad command / name not found | `needs_you` (our bug) and log loudly |
| 75 | connection lost | retry with backoff (30 s, 2 min, 5 min), then `needs_you` |
| 130, 143 | cancelled / timed out | `needs_you` |

## Build
- `src/workers/tirion.ts`: `runTirion(request, deps)` → `{ exitCode, outcome,
  sessionId, costUsd, finalText, raw }`; `classifyExit(code)`; the prompt file
  writer (`fixPrompt(item, policy)`, `reviewPrompt(item, diff, policy)`): short,
  exact instructions: fix only this issue in this file, keep the diff minimal,
  run the fork's test command, no public API change, no lockfile or CI edits.
- `src/workers/tirion-stub.ts`: same interface; edits the fixture file in a
  scripted way, sleeps a configurable time, returns exit 0 with a fake session
  id. Selected when `PLUG_TEST_STUB=1`.
- `src/git/worktree.ts`: `ensureWorktree(repoDir, branch)` (create only if
  missing: idempotent), `resetWorktree`, `diffStat` (changed lines and files, for
  the policy's size cap).

## Tests
Exit-code table; result-json parsing (good, partial, garbage); environment is
exactly the allowed list; worktree functions against a temp git repo.

## Done means
`npm run check` passes; one real run by hand on the fork with a real issue, and
its session id written in `docs/decisions.md`.
