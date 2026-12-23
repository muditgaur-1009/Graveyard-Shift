# Tirion prompt pack: build order

Tirion is our main build tool, and the hackathon scores how central it was. Every
file the crew is made of is written by Tirion from these prompts. Claude wrote
the scaffolding (Docker, CI, the doctor, docs) and these prompts; the README
says so.

## How to run one step

1. Start Tirion in this repo. Vortex (`/config vortex`) adds SonarQube checks
   inside Tirion, but it needs a paid SonarQube plan and our free organization
   does not have it (checked 2026-12-21). SonarQube Cloud still analyses every
   push and pull request, and the quality gate is what decides.
2. Paste the prompt, or point Tirion at the file:
   `Read docs/tirion-prompts/02-ledger.md and do it.` Plan mode first for the
   bigger steps (04, 05, 08, 09).
3. When it finishes: `npm run check` must pass. Read the diff. Commit with a
   `Tirion-Session: <id>` trailer.
4. Export the session into `docs/tirion-sessions/` (proof for the judges).
5. Push. Check that SonarQube's gate on `main` is green before the next step.

## How we build now: tests first, small tasks (from 2026-12-21)

Tirion runs on a local model (qwen3.5:9b through Ollama), which is free but
struggles with a whole step at once. So each step is built like this:

1. Claude writes the step's tests from the prompt: they are the specification
   (the README says so). Each test file starts with a line saying who wrote it.
2. Tirion gets one small task per source file: "make these tests pass by
   changing only this file", with the exact failures pasted in. Tests,
   `tsconfig.json` and `package.json` are off limits; anything Tirion changes
   there is undone.
3. Claude reviews the code against the prompt and the rules, then commits the
   step with every `Tirion-Session:` id.

`.env` is moved out of the repo while Tirion runs, so no token reaches a model.

### Scope for the hackathon

Must have (qualification and the core score): 01, 02, 03, 04, 05, 06, 08, 09,
10, 11. Step 07 starts with only its no-model checks (empty diff, wrong file,
size, shape, local rescan); the Tirion review run comes later if there is
time. Later, if time allows: 12's chaos script (the trial night can be killed
by hand), and 14 (`nf`). Step 13, the dashboard, is done (written by Claude).

## Order and owners

| # | Step | Suggested owner | Day |
| --- | --- | --- | --- |
| 01 | Config and run logger | Mudit | Sat |
| 02 | Ledger | Mudit | Sat |
| 03 | Omega item workflow with checkpoints | Mudit | Sat |
| 04 | Tirion worker (and stub) | Mudit | Sat |
| 05 | Scout (SonarQube) | Shruti | Sat |
| 06 | Triage (policy + Ollama model) | Shruti | Sat |
| 07 | Reviewer | Mudit | Sun |
| 08 | Gatekeeper (GitHub + gate) | Mudit | Sun |
| 09 | Night Manager (entry point) | Mudit | Sun |
| 10 | Reporter (Morning Report) | Shruti | Sun |
| 11 | Plug test | Shruti | Sun |
| 12 | Chaos, preflight, fork setup | Shruti | Sun |
| 13 | Dashboard (paste a fork, preview, watch live, morning, replay) | Done (Claude) | Mon |
| 14 | `nf` command line | Mudit | Mon |

Step 13 needs 01, 02, 05, 06, 09 and 10; step 14 needs 13's `view.ts` and
`start.ts`. Their designs are fixed by the first prototype (in git history; now `src/dashboard/`)
(open it in a browser) and `docs/design/cli-prototype.mjs`
(`npm run -s design:cli -- help`). Both use sample data only.

Steps 01 to 04 are a chain. 05 and 06 only need 01 and 02, so Shruti can start
them as soon as 02 is merged.

## Rules every prompt assumes

- Follow `AGENTS.md`.
- One step per session, one commit or a few small ones per step.
- If a prompt and the code disagree, say so instead of guessing.
