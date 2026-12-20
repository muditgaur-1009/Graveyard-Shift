# Night Freight

**Your tech debt leaves on the overnight freight. You wake up to SonarQube-passed
pull requests, plus a short list of what needs you.**

An Omega crew works through a real open-source fork overnight: it fixes
SonarQube issues that a safe-fix policy allows, and writes tests for the
least-covered files. Tirion writes every change. Nothing merges until SonarQube
passes the pull request.

Built for the WeMakeDevs Night Shift hackathon (Sonar × Future AGI), December 2026.

> Morning Report screenshot goes here after the official run.

| | |
| --- | --- |
| Demo video | _link after Dec 22_ |
| SonarQube: this repo | _link_ |
| SonarQube: the target fork | _link_ |
| The 6-hour run log | `runs/<night>/night-shift.log` _(after Dec 20)_ |
| Morning Report | `runs/<night>/morning-report.html` |
| Merged PRs on the fork | _link_ |

## How we meet the scorecard

| Criterion | What we built | Proof |
| --- | --- | --- |
| Tirion and SonarQube (25) | Every crew file written in Tirion with Vortex on; agents fix real issues on a real fork | `docs/tirion-sessions/`; issues before and after; green gate on both projects |
| Omega (25) | Seven agents with one job each; one checkpointed Omega workflow per item | Handoff lines in the log; chaos run with 0 repeated steps; `npm run plug-test` |
| Tools working together (20) | Omega hands every change to Tirion; the Gatekeeper merges only on a passing PR gate | One ledger line per merge with gate status and Tirion session id |
| Real-world usefulness (20) | Safe-fix policy, test-only coverage lane, a "Needs you" queue | PRs a maintainer could accept; a report that admits failures |

## Architecture

```
SonarQube ──► Scout ──► Triage ──► Fixer ──► Reviewer ──► Gatekeeper ──► merge
 (issues,      (queue)   (policy +   (Tirion)  (Tirion,     (PR, waits for
  coverage)               Ollama)               read-only)   CI + PR gate)
                     Night Manager: queue, budget, clock, heartbeat
                     Reporter: Morning Report from the ledger
```

Each item runs as its own Omega workflow with write-through checkpoints. A
ledger records every state change atomically, and every outside effect checks
before it acts, so a kill at any moment loses nothing and repeats nothing.

## Quickstart

You need Node 22.18+, Docker Desktop and Ollama.

```bash
./scripts/setup.sh
```

It creates `.env` and the Tirion settings file, pulls the Omega model into
Ollama, installs packages, builds the crew image and runs the health check. Then:

1. **Fill in `.env`**: SonarQube and GitHub values for the fork. Every variable
   is explained there.
2. **Install Tirion on your machine** (to build the code):
   ```bash
   curl -fsSL https://raw.githubusercontent.com/tirioncode/tirion/main/install.sh | sh
   ```
   The crew's container has its own Tirion already.
3. **Choose Tirion's model** in `config/tirion/user-settings.toml` (`[roles]`):
   `local` runs on Ollama for free; for a hosted provider run
   `docker compose run --rm crew tirion auth login --setup`.
4. **Check everything, inside the container:**
   ```bash
   docker compose run --rm crew node src/doctor/cli.ts --live
   ```
5. **Start the night:**
   ```bash
   docker compose up -d crew
   ```
   Watch it with `npm run logs`.

   _Coming with build steps 13 and 14:_ `docker compose up -d` also starts a
   dashboard at http://localhost:4000. Paste your fork's link, preview the night
   (which rules, how many issues, how much tech debt) and start it. Then watch
   each agent live, the flow between them and SonarQube's numbers; in the
   morning, copy a ready pull request for the original project. The same from a
   terminal: `npm run nf` (status), `npm run nf -- watch`, `-- preview <fork>`,
   `-- report`.

   Try both designs now, with sample data: open
   [`docs/design/dashboard-prototype.html`](docs/design/dashboard-prototype.html)
   in a browser, and run `npm run -s design:cli` (then `-- watch` or `-- help`).

On Linux, or without Ollama installed, run Ollama in Docker as well:
`docker compose --profile ollama up -d`, with `CREW_OLLAMA_HOST=http://ollama:11434`
in `.env`.

### Models

| Part | Default | Change it with |
| --- | --- | --- |
| Omega agents (Triage, Reporter) | `ollama:gemma4:latest` | `OMEGA_MODEL` in `.env` (any `vendor:model`) |
| Tirion (Fixer, Reviewer) | profile `local`: `qwen3.5:9b` on Ollama | `[roles] build` in `config/tirion/user-settings.toml` |

## Judge guide: pull the plug in 60 seconds

_Coming with build step 11:_ `npm run plug-test` starts the crew on a tiny
fixture repo, kills it with SIGKILL mid-fix, restarts it, and prints PASS only if
every finished step ran exactly once. `PLUG_TEST_STUB=1` replaces Tirion, GitHub
and SonarQube with a scripted fake, so it needs no keys. Stub mode proves the
crash safety; the real overnight log in `runs/` is the evidence for real runs.

## Guardrails

- `policy.yaml`: which SonarQube rules the crew may fix, size caps, paths it must
  never touch, and two attempts per item before "Needs you".
- Tirion runs headless with `--prompt-permission-mode fail-on-ask`, so it can
  never wait for a human.
- Hooks in the fork block `git push`, `rm -rf` and edits to lockfiles or CI.
  Only the Gatekeeper pushes.
- The fork's main branch requires a pull request and the SonarQube check.

## Development

```bash
npm run check     # typecheck + tests with coverage (writes coverage/lcov.info)
npm run doctor    # environment health check; add -- --live to call the model
```

Build order and prompts: [`docs/tirion-prompts/`](docs/tirion-prompts/README.md).
Choices and trade-offs: [`docs/decisions.md`](docs/decisions.md).
Rules for agents working here: [`AGENTS.md`](AGENTS.md).

## Tools used

- **Tirion**: main build tool. Wrote the crew's code; also the crew's worker on
  the fork. Sessions in `docs/tirion-sessions/`.
- **Omega** (`@future-agi/omega-core`, `-sdk`, `-memory` 1.5.0): the agents,
  workflows and checkpoints.
- **SonarQube Cloud**: analysis and the quality gate on both projects.
- **Ollama**: local models for Omega's agents, and optionally for Tirion.
- **Secondary AI tool: Claude**, for planning, reviews, documentation and the
  repo scaffolding (Docker, CI, SonarQube config, the doctor in `src/doctor/`,
  the Tirion prompt pack, the design prototypes). Its design work followed the
  `frontend-design-deslop` skill by samber (MIT); the result is in `DESIGN.md`.

## Limits and next steps

_Written honestly after the official run._

## License

MIT. See [LICENSE](LICENSE).
