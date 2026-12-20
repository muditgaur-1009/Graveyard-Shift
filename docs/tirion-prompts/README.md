# Tirion prompt pack: build order

Tirion is our main build tool, and the hackathon scores how central it was. Every
file the crew is made of is written by Tirion from these prompts. Claude wrote
the scaffolding (Docker, CI, the doctor, docs) and these prompts; the README
says so.

## How to run one step

1. Start Tirion in this repo with Vortex on (`/config vortex`), so its SonarQube
   checks run on every change.
2. Paste the prompt, or point Tirion at the file:
   `Read docs/tirion-prompts/02-ledger.md and do it.` Plan mode first for the
   bigger steps (04, 05, 08, 09).
3. When it finishes: `npm run check` must pass. Read the diff. Commit with a
   `Tirion-Session: <id>` trailer.
4. Export the session into `docs/tirion-sessions/` (proof for the judges).
5. Push. Check that SonarQube's gate on `main` is green before the next step.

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
| 13 | Dashboard (paste a fork, preview, watch live, morning, replay) | Shruti | Mon |
| 14 | `nf` command line | Mudit | Mon |

Step 13 needs 01, 02, 05, 06, 09 and 10; step 14 needs 13's `view.ts` and
`start.ts`. Their designs are fixed by `docs/design/dashboard-prototype.html`
(open it in a browser) and `docs/design/cli-prototype.mjs`
(`npm run -s design:cli -- help`). Both use sample data only.

Steps 01 to 04 are a chain. 05 and 06 only need 01 and 02, so Shruti can start
them as soon as 02 is merged.

## Rules every prompt assumes

- Follow `AGENTS.md`.
- One step per session, one commit or a few small ones per step.
- If a prompt and the code disagree, say so instead of guessing.
