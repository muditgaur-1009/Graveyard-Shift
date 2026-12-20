# Decisions

A few lines per choice: what we chose, why, and what we gave up. Newest first.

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
