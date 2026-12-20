# Working in this repo (for Tirion and any other agent)

Graveyard Shift is an Omega crew that clears SonarQube tech debt on an open-source
fork overnight. Tirion writes every code change on the fork; nothing merges until
SonarQube passes the pull request. The design is in the team's strategy doc; the
build order is in `docs/tirion-prompts/`.

## Commands

| Command | What it does |
| --- | --- |
| `npm run check` | Typecheck, then all tests with coverage. Must pass before every commit. |
| `npm test` | Tests only; writes `coverage/lcov.info` for SonarQube. |
| `npm run doctor` | Checks Node, Ollama, the model, Tirion, git, gh, disk and `.env`. |
| `npm run night` | Starts the Night Manager (the crew). |
| `npm run plug-test` | Kill-and-resume test; `PLUG_TEST_STUB=1` needs no keys. |

## Language and style

- TypeScript run directly by Node 22.18+ (type stripping). No build step.
- Erasable syntax only: no `enum`, `namespace`, or constructor parameter properties.
  Use union types and `as const` objects.
- Relative imports end in `.ts`. Type-only imports use `import type`.
- Small pure functions. Every outside effect (process, network, disk, clock, model)
  comes in through a `deps` object, as in `src/doctor/`, so tests use fakes.
- No new npm dependency without a line in `docs/decisions.md` saying why.

## Tests

- `node:test` and `node:assert/strict`, in `test/`, mirroring `src/`.
- Every new file in `src/` gets tests in the same change. Aim for 85% line coverage
  on new code: SonarQube's gate fails below 80%.
- No test may call a real model, GitHub, SonarQube or Tirion. Use fakes, or the
  stub worker (`PLUG_TEST_STUB=1`).

## Omega

- Install and import only `@future-agi/omega-core`, `@future-agi/omega-sdk` and
  `@future-agi/omega-memory`. Never anything from the `@omega/*` scope: it
  belongs to an unrelated third party. Cookbook code says `@omega/core`; rewrite it.
- The model comes from `OMEGA_MODEL` (default `ollama:gemma4:latest`). Ollama's
  address comes from `OLLAMA_HOST`. Never hard-code a model or a key.
- Crash safety uses `AgentWorkflowRunner` with a write-through checkpoint saver
  (cookbook recipe 39), not `omega workflow run`.

## Logs and secrets

- All crew output goes through the run logger (`src/log/`), never bare `console.log`
  (CLI entry points may print a final summary).
- Every log line passes through the secret scrubber first.
- Never edit, trim or rewrite files in `runs/`. They are evidence.
- Never write secrets to code, tests, fixtures or logs. Keys come from the environment.

## Never

- Never change SonarQube quality gate settings or add source code to
  `sonar.exclusions`.
- Never push to this repo from the crew. The crew pushes only to the fork, with
  its own token.
- Never weaken a test to make it pass.
