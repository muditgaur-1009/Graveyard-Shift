# 04 · The Tirion worker (and its stub)

## Goal
The only way the crew changes code: one headless Tirion run per item, in the
item's own git worktree. Vortex is used when `tirion vortex status` says it is
ready and skipped otherwise: our free SonarQube organization does not have it,
and the pull request's quality gate (step 08) is the check that decides.

## The call
```
tirion --prompt @<prompt file> --cd <worktree> --format result-json \
  --prompt-permission-mode fail-on-ask --timeout <TIRION_TIMEOUT_SECONDS>
```
- `fail-on-ask` is mandatory: a permission question must fail, never wait for a
  human (that would break the unattended rule).
- Reviewer runs add `--mode ask` (read-only).
- Spawn Tirion with stdin closed (`stdio: ["ignore", "pipe", "pipe"]`): Tirion
  reads piped stdin and adds it to the prompt (seen in a real run, 2026-12-21).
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
  exact instructions: fix only this issue in this file, the policy entry's `fix`
  sentence as the only change allowed, the reported line with 5 lines either
  side **with line numbers** and the reported line marked (in the Tabulator
  trial a bare line number made the model edit the wrong statement), keep the
  diff minimal, run the fork's test command, no public API change, no test,
  lockfile or CI edits.
- `src/workers/tirion-stub.ts`: same interface; edits the fixture file in a
  scripted way, sleeps a configurable time, returns exit 0 with a fake session
  id. Selected when `PLUG_TEST_STUB=1`.
- `src/git/worktree.ts`: `ensureWorktree(repoDir, branch, baseSha)` (create
  only if missing: idempotent), `resetWorktree(dir, baseSha)` (`git reset --hard
  <baseSha>` then `git clean -fd`: the worktree belongs to the crew, nothing in
  it is precious), `diffHash(dir)` (hash of `git diff <baseSha>` including new
  files, for step 03's "is the fix done" check), `diffStat` (changed lines and
  files, for the policy's size cap), and `clearStaleLocks(dir)`: removes
  `.git/index.lock` and other `*.lock` files a killed git command left behind,
  only when no git process of ours is running.
- **No orphan Tirion.** Spawn Tirion in its own process group and record its
  pid in `state/children.json` (atomic). On start-up, the Night Manager (step
  09) kills any process group still listed there before resuming, so a Tirion
  left running by a killed parent on the Mac can never edit the worktree at the
  same time as the replayed fix. In Docker, `init: true` already ends every
  child with the container; the check costs nothing there.
- A replayed fix starts a new Tirion session; keep every session id in the
  item's `tirionSessions`, in order, so the report shows both.

## Tests
Exit-code table; result-json parsing (good, partial, garbage); environment is
exactly the allowed list; worktree functions against a temp git repo, including
`resetWorktree` removing a half-made edit and a new untracked file,
`diffHash` stable across calls, and `clearStaleLocks` letting `git status` run
after a leftover `index.lock`; a recorded leftover pid is killed on start-up.

## Done means
`npm run check` passes; one real run by hand on the fork with a real issue, and
its session id written in `docs/decisions.md`.
