# Night Freight

**Your tech debt leaves on the overnight freight. You wake up to SonarQube-passed
pull requests, plus a short list of what needs you.**

![Night Freight's dashboard during the 6-hour run: tech debt removed, merged fixes, and every issue as a departure on a board](docs/images/dashboard-home.png)

An [Omega](https://github.com/future-agi/omega) crew works through a real
open-source fork while nobody watches. It reads the fork's SonarQube issues, takes
only the ones a strict policy allows, has [Tirion](https://github.com/tirioncode/tirion)
write each fix, and merges a pull request only after SonarQube passes it.

Built for the WeMakeDevs Night Shift hackathon (Sonar × Future AGI), December 2026.

| | |
| --- | --- |
| **Demo video** (under 2 minutes) | [youtu.be/sO7SqfswBuQ](https://youtu.be/sO7SqfswBuQ) |
| Pull requests the crew merged | [on the fork](https://github.com/muditgaur-1009/tabulator/pulls?q=is%3Apr+is%3Amerged) of [Tabulator](https://github.com/tabulator-tables/tabulator) |
| SonarQube: this repo | [muditgaur-1009_Graveyard-Shift](https://sonarcloud.io/project/overview?id=muditgaur-1009_Graveyard-Shift) |
| SonarQube: the fork | [muditgaur-1009_tabulator](https://sonarcloud.io/project/overview?id=muditgaur-1009_tabulator) |
| The 6-hour run | `runs/2026-12-23-official/`, 23 December, 17:54 to 23:55 IST; added when it ends |

## How it works

```
SonarQube ─► Scout ─► Triage ─► Fixer ─► Reviewer ─► Gatekeeper ─► merged
             policy    Omega     Tirion   checks +    pull request,
             .yaml     agent              Omega agent SonarQube gate
```

1. **Scout** reads the fork's open issues and keeps only those `policy.yaml` allows.
2. **Triage**, an Omega agent, sees the code around the issue and says whether the
   fix is safe. If not, the item is skipped with its reason.
3. **Fixer** gives the item to Tirion, headless, in its own git worktree.
4. **Reviewer** does not trust "done". Without a model it checks that only the
   reported lines changed, in exactly the allowed way, and that the unit tests
   pass. Then a second Omega agent reads the diff. Two refusals and the item waits
   for a person.
5. **Gatekeeper** opens the pull request, waits for SonarQube's quality gate, and
   merges only if it passes.
6. **Night Manager** owns the queue and the clock; **Reporter** writes the morning report.

![The crew's work as a line map, from Scout to Merged](docs/images/dashboard-flow.png)

**Crash safety.** Each issue is one Omega workflow. Its checkpoint is on disk
before the next step starts, and a ledger records every state change. After a
crash `scripts/night.sh` restarts the crew, which throws away any half-made edit
and resumes the same issue. Pushes, pull requests and merges first check whether
they already happened.

## Quickstart

You need Node 22.18+, git, Tirion, and either Ollama or an OpenRouter key.

```bash
npm ci
cp .env.example .env     # then fill in the SonarQube and GitHub values for your fork
npm run doctor           # checks the setup
npm run dashboard        # http://localhost:4000: check a fork, preview the night, watch it
npm run night            # starts the crew; it runs until NIGHT_STOP_AT
```

- `GITHUB_TOKEN` needs *Contents* and *Pull requests* (read and write) on the fork only.
- `OMEGA_MODEL` picks the agents' model, for example `ollama:gemma4:latest` or
  `openrouter:qwen/qwen3-coder-next`. Tirion's model is set with `tirion auth login --setup`.

### With Docker

You need only Docker and a filled-in `.env`. With `OMEGA_MODEL=openrouter:...` and
`OPENROUTER_API_KEY` set, Tirion gets the same model and key by itself.

```bash
docker compose up -d --build dashboard    # only the dashboard: http://localhost:4000
docker compose up -d --build              # the dashboard and the crew
docker compose logs -f crew               # watch the crew
docker compose down                       # stop; runs/ and state/ stay on your disk
```

- If the crew dies, Docker restarts it and it resumes the same night. A finished
  night stays finished. After a reboot, run `docker compose up -d` again.
- A crew container refuses to start while another crew is working in the same folder.
- For a local model, run Ollama on a Mac directly, or on Linux add `--profile ollama`
  and set `CREW_OLLAMA_HOST=http://ollama:11434`. For another provider, run
  `docker compose run --rm crew tirion auth login --setup` once.
- If port 4000 is taken, set `DASHBOARD_PORT` in `.env`.

The official run used `npm run night` directly on a Mac, not Docker.

## Judge guide: pull the plug

Start the crew, wait for `Tirion is changing …` in the log, then kill it:

```bash
npm run night &
tail -f runs/*/night-shift.log
pkill -9 -f src/night-manager.ts
```

Within seconds the log shows `RESTART` and `RESUME … at=fix`. The same issue
continues, and Triage is not run again. `state/ledger-moves.jsonl` has every state
change, one line each.

## Guardrails

- **`policy.yaml`** lists the rules the crew may fix and why each is safe, what it
  only reports, and paths it never touches. On this fork that is one rule in two
  forms: `parseInt` and `parseFloat` to `Number.parseInt` and `Number.parseFloat`,
  which are the same functions. We chose it after a trial in which Tirion's
  fixes for other rules passed all 576 tests and still changed behaviour
  ([decisions](docs/decisions.md)).
- Tirion runs with `--prompt-permission-mode fail-on-ask`, so it never waits for a
  person, and it never gets a token. Only the Gatekeeper pushes.
- Every log line passes through a secret scrubber.

## Who wrote what

We say this plainly, because the hackathon asks how the project was built.

- **Tirion** writes every code change on the fork. In this repo it wrote the first
  version of the logging, secret scrubbing, timestamps and crash-safe file code
  (`src/log/`, `src/state/`) and the cost module (`src/crew/cost.ts`). Its sessions
  are in [`docs/tirion-sessions/`](docs/tirion-sessions/).
- **Claude** (Claude Code) wrote the rest of the crew (`src/crew/`, `src/ledger/`,
  `src/night-manager.ts`, the final `src/config.ts`), the dashboard, most tests, the
  setup and the documentation. We first tried to build the crew with Tirion on small local
  models, which could not finish the larger modules in time.
- **Omega** 1.5.0 runs the agents and workflows. **SonarQube Cloud** finds the issues
  and decides what merges. The official run's model was Qwen3 Coder Next on OpenRouter.

## Limits

- The policy allows one kind of fix here, so the queue empties early in a 6-hour
  run. The crew then stays on duty and checks SonarQube every 30 minutes.
- The dashboard and log show `$0.00` spent: the crew does not yet record model cost.
- There is no test-writing lane and no `nf` command line yet; both are only designed.
- `docs/tirion-prompts/` is the original build plan. The code is simpler than the plan in places.

## Development

```bash
npm run check     # typecheck, then tests with coverage
```

Decisions: [`docs/decisions.md`](docs/decisions.md) · Design: [`DESIGN.md`](DESIGN.md) ·
Rules for agents: [`AGENTS.md`](AGENTS.md) · License: [MIT](LICENSE)
