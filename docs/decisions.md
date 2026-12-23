# Decisions

A few lines per choice: what we chose, why, and what we gave up. Newest first.

## 2026-12-23 · Docker sets itself up from .env

**Chose:** the crew container gives Tirion its model and key from `.env`, restarts
only after a failure, keeps a night's name after midnight, and refuses to start
beside a live crew (`scripts/docker-entrypoint.sh`, `scripts/container-start.ts`).
Both services run without Linux capabilities. Tirion is pinned to 0.5.0.983, the
version of the official run. Written by Claude.

**Why:** with `unless-stopped`, a finished night started again, and a restart after
midnight began a new one. Tirion's settings were mounted read-only, so signing in
inside the container could not save them.

**Tested** in a separate copy: the dashboard, one real Tirion edit, `kill -9` and
restart, the end of a night, and the refusal. A full fix through to a merge has run
only outside Docker.

**Gave up:** the crew does not come back by itself after the machine reboots.

## 2026-12-23 · Claude wrote most of the crew, and the run moved to OpenRouter

**Chose:** on the last day Claude wrote the ledger, the Omega workflow, the
Gatekeeper and the Night Manager. Tirion's logging and file modules are used as
they are, and Tirion writes every fix on the fork. The official run uses
`openrouter:qwen/qwen3-coder-next` for Omega's agents and for Tirion.

**Why:** Tirion on qwen3.5:9b needed hours for one small module, and the 6-hour run
had to start by 17:57 to fit before the deadline. Tirion made a fix in 12 seconds
on the hosted model, for about one cent.

**Gave up:** Tirion as the author of the crew, and the larger plan in the prompts (a
coverage lane, the CLI, a stubbed plug test). The README says who wrote what.

## 2026-12-21 · Claude wrote the dashboard; Tirion writes the crew

**Chose:** Mudit asked for a working dashboard now, written by Claude, while
Tirion builds the crew (steps 01–12) from the prompts. The dashboard is
`src/dashboard/` (node:http, no framework, no new dependency) with 45 tests:
- it only reads what the crew writes (`runs/<night>/events.jsonl`,
  `state/ledger.json`, `state/ledger-moves.jsonl`, `state/run.json`), and
  writes `state/target.json` (Start), `state/control.json` (Stop, Resume) and
  the `disabled:` line of `policy.yaml` (unticking a rule between nights);
- it checks a fork against the real GitHub and SonarQube Cloud, previews the
  night as a dry run through `policy.yaml`, and takes its own SonarQube
  snapshots every 5 minutes into `state/sonar-history.jsonl` (never into
  `runs/`, which is evidence);
- one view model, `view.ts`, runs on the server, in tests and in the browser
  (Node strips its types), so live view and replay cannot disagree;
- tokens never leave the server: every response is scrubbed, POSTs need the
  page's own Origin and JSON, and the page has a strict Content Security
  Policy (so the prototype's inline styles became classes).

**Why:** the team wanted a usable dashboard before the crew exists. Tirion
stays the main build tool: it writes every agent, the ledger, the checkpoints
and the Night Manager, which is what the judges score. The README lists the
dashboard under Claude.

**Gave up:** Tirion authorship of the dashboard, and the `nf` CLI for now.

## 2026-12-21 · The safe-fix policy fits the fork

**Chose:** `policy.yaml` version 2, built from the fork's first real SonarQube
analysis (198 open issues, 20 rules) and checked against Tabulator's code:
- **Allowed:** S7773 only for `parseInt` and `parseFloat` → `Number.parseInt`
  and `Number.parseFloat` (49 issues). These are the same function objects
  (`Number.parseInt === parseInt`), so behaviour cannot change. Kept for new
  code, as deletions only: S1481, S1128, S1854, S4165.
- **Report only, with the reason, for a person:** S7773 for `isNaN` and
  `isFinite` (34; `Number.isNaN("abc")` is false where `isNaN("abc")` is
  true), S3403 (9 likely real bugs), S128, S905 (one is a deliberate
  `input.scrollHeight;` that forces a layout), S6671, S7727, S9383, S8786.
- **Dropped:** S3504 (`var` → `let` changes scope), S1126 and S1488 (rewrites,
  not deletions; the model changed nothing on S1126 in the trial).
- Every allowed rule names a `shape` (`rename-call` or `delete-only`) that the
  Reviewer checks without a model, plus a one-sentence `fix` that is the only
  change Tirion may make. The Reviewer also rescans the file locally with
  `eslint-plugin-sonarjs` (SonarSource's own rules; it also needs `typescript`
  and `ts-api-utils` installed next to it) before any model review.

**Why:** a trial on Tabulator (4 issues, qwen3.5:9b, all exit 0, all 576 tests
green) gave 1 correct fix, 2 behaviour changes and 1 empty change. Tests did
not catch them; the shape and rescan checks catch all three.

**Gave up:** volume. About 49 fixable issues instead of 198, plus the coverage
lane. The night still fills 6 hours: one PR per issue, each waiting for
SonarQube's pull request analysis.

## 2026-12-21 · Restarts resume from exactly the same place, and the official run has no chaos

**Chose:** before Tirion builds steps 01 to 12, the prompts now say exactly how
a restart resumes:
- one truth per question: the ledger for an item's state, its checkpoint for
  the next step; every ledger move carries a step id, so a replayed step
  changes nothing;
- the fix step resets the worktree before running again, so a half-made edit
  is never reviewed or merged;
- in-flight work finishes before anything new starts;
- every counter that matters (spend, restarts, human inputs, Scout time, Stop)
  lives on disk;
- a kill's debris (cut-short log lines, git lock files, an orphan Tirion) is
  cleared on start-up;
- an issue that crashes the crew 3 times is left for a person, so the night
  cannot loop;
- the plug test kills at every step (`--all`), not only mid-fix.

The official 6-hour run has no deliberate kills (`OFFICIAL_RUN=1` stops
`chaos.sh`); a trial night with chaos is committed alongside it. Every restart
logs its cause and `human_input=0`. A night guard keeps the Mac awake and
records power, Ollama and the container every 5 minutes.

**Why:** the rules count a run as unattended when no person touches it, and
the event's own sample log shows a crash and resume. A crash recovered by
Docker is fine; a kill we scheduled inside the official run could be read as
staged, and a sleeping Mac leaves a gap in the 6 hours.

**Gave up:** "survived 5 kills" inside the official run's log. The trial night
and the plug test show it instead.

## 2026-12-21 · The project is called Night Freight

**Chose:** Night Freight, picked by Mudit, in place of Graveyard Shift. The
command line is `nf` and the crew's branches start with `nf/`.

**Why:** it matches the departures-board design (freight trains run at night
and carry real cargo, here the fixes), says "overnight" without borrowing the
hackathon's own name, and `gs` already belongs to Ghostscript on many machines.

**Kept:** the GitHub repository `muditgaur-1009/Graveyard-Shift` and the
SonarQube project key `muditgaur-1009_Graveyard-Shift`, because changing them
breaks CI and the SonarQube link. Renaming the GitHub repository is safe
(GitHub redirects the old URL); the SonarQube key stays as it is.

## 2026-12-21 · The dashboard looks like a night departures board

**Chose:** a redesign with the `frontend-design-deslop` skill (samber/cc-skills,
MIT, installed for Claude in `~/.claude/skills/`). Issues are departures on a
board, the key figures are split-flap cells, the agent flow is a transit line
map, and the colours are amber signage on a near-black station. Everything is
recorded in `DESIGN.md`, which prompt 13 now points Tirion at.

**Why:** the first design looked like every AI-made dashboard (Inter, rounded
glass cards, a drawn graveyard). A board is instantly readable, explains the
pipeline without words (platform = agent, remark = state), and is memorable in
a demo video. Mudit picked it from three directions.

**Gave up:** the graveyard illustration and a light mode (the product runs at
night).

## 2026-12-21 · Features for impact, a redesigned dashboard, and a CLI

**Chose:** five additions, designed as working prototypes with sample data
(`docs/design/`) and specified for Tirion in prompts 13 and 14:
- a dry-run preview before the night, where unticking a rule edits `policy.yaml`;
- tech debt removed, from SonarQube's own `effort` per issue, as the headline
  number;
- a Morning section with a pull request description for the original project,
  so the fixes reach real users (a person opens it, never the crew);
- past nights with replay, so judges can watch the 6-hour run in minutes;
- the `nf` command line, with the same views, `watch`, and `--json` for scripts.

**Why:** the judges score impact and usefulness. "Minutes of debt removed" and
"a pull request ready for upstream" turn a log of merges into value someone can
see. The preview builds trust before an unattended night. The CLI serves
developers who live in a terminal and judges with only SSH.

**Gave up:** a policy editor beyond on/off per rule (edit `policy.yaml` by hand
for the rest), and opening the upstream pull request automatically.

## 2026-12-20 · qwen3.5:9b is Tirion's local coding model

**Chose:** `qwen3.5:9b` (7.6 GB) for the `local` profile, replacing
`qwen3.6-coder:35b-a3b` (17 GB).

**Why:** on a 24 GB Mac the GPU gets about 16 GB. The 35B model plus Tirion's
65K-token context did not fit, so part of it ran on the CPU. `qwen3.5:9b` runs
100% on the GPU at 65K (8.4 GB loaded), and Qwen's model card puts its tool use
well above the older 30B Qwen (TAU2 79.1 vs 41.9, BFCL-V4 66.1 vs 42.4).

**Checked on 2026-12-20, Tirion 0.5.0.983 headless, $0.00 each:**
- Remove an unused variable (S1481): 35B took 17 min 54 s
  (`sess_7e22edab62d2aec1`); 9b took 31 s (`sess_c3992b6f0fa99c98`). Same diff.
- Fix S1854, S1126 and S3504 in one file, then run the tests: 9b took 45 s
  (`sess_b5b64799a6c612e4`), all 5 tests pass, test file untouched.

**Gave up:** some polish. The 9b left mixed tab and space indentation, and once
gave a wrong file path (it recovered by itself). So the crew should run the
target repo's formatter after each edit, before the Reviewer. Nobody has
published a SWE-bench score for it, so the first run on the fork is the real test.

**Still:** a hosted model for the official night, if the budget allows.

## 2026-12-19 · Docker for the crew, Ollama for the thinking agents

**Chose:** the crew runs in a Linux container (`docker compose up -d crew`).
Ollama runs natively on the Mac and the container reaches it at
`host.docker.internal:11434`. On Linux, `docker compose --profile ollama` runs
Ollama in a container too.

**Why:**
- Omega's own CI tests Linux only. The container gives us Linux on any laptop.
- The fork's `npm install` and tests are someone else's code. They run in the
  container, not on our machine.
- Docker's `restart: unless-stopped` with `init: true` is the restarter: a killed
  crew comes back by itself, with no person involved. This replaces
  `scripts/night-shift.sh` from the strategy doc.
- Ollama in Docker on a Mac cannot use the GPU, so it stays native there.

**Checked on 2026-12-19, Mac (24 GB, Apple silicon):**
- Omega 1.5.0 → `ollama:gemma4:latest`: 3.8 s on the host, 0.7 s warm from the
  container.
- Omega → `ollama:qwen3.6-coder:35b-a3b`: 107 s for one answer (cold load of
  17 GB).
- Tirion 0.5.0.983 headless in the container on `gemma4:latest` through Ollama:
  exit 0, 21 s, $0.00, session `sess_a6562b654776f6d5`.

**Gave up:** a bind-mounted work folder (too slow on a Mac). The fork's clone
lives in a named volume instead.

**Still open:** whether Docker restarting the crew counts as "touching" the agents
(ask on Discord, same question as the restarter script).

## 2026-12-19 · Which model does what

| Part | Model | Why |
| --- | --- | --- |
| Triage, Reporter (Omega) | `ollama:gemma4:latest` | Short judgments, many of them: free and fast locally |
| Fixer, Reviewer (Tirion) | Hosted provider for the official run; `local` (`qwen3.5:9b` on Ollama) for trial runs | Code edits need the strongest model we can afford; see the 2026-12-20 entry for the local choice |

Switch Tirion's model in `config/tirion/user-settings.toml` under `[roles]`.
Switch Omega's with `OMEGA_MODEL`.

## 2026-12-19 · Node's own test runner, no Jest or Vitest

`node --test` runs TypeScript directly (Node 22.18+) and writes lcov for
SonarQube. That means two fewer dependency trees to keep green.

## 2026-12-19 · Who wrote what

Tirion writes the crew (everything the prompts in `docs/tirion-prompts/` ask
for). Claude wrote the scaffolding: Docker, Compose, CI, SonarQube config, the
doctor (`src/doctor/`), `AGENTS.md`, these docs, the prompt pack and the
dashboard and CLI design prototypes (`docs/design/`, sample data only). Tirion
builds the real dashboard and CLI from prompts 13 and 14. The README
lists both, as the rules require.
