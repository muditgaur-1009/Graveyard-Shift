# Decisions

A few lines per choice: what we chose, why, and what we gave up. Newest first.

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
| Fixer, Reviewer (Tirion) | Hosted provider for the official run; `local` (Ollama) for trial runs | Code edits need the strongest model we can afford; a 35B local model on 24 GB is slow and may spill to the CPU |

Switch Tirion's model in `config/tirion/user-settings.toml` under `[roles]`.
Switch Omega's with `OMEGA_MODEL`.

## 2026-12-19 · Node's own test runner, no Jest or Vitest

`node --test` runs TypeScript directly (Node 22.18+) and writes lcov for
SonarQube. That means two fewer dependency trees to keep green.

## 2026-12-19 · Who wrote what

Tirion writes the crew (everything the prompts in `docs/tirion-prompts/` ask
for). Claude wrote the scaffolding: Docker, Compose, CI, SonarQube config, the
doctor (`src/doctor/`), `AGENTS.md`, these docs and the prompt pack. The README
lists both, as the rules require.
