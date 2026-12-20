# 13 · The dashboard: paste a fork, watch the night

## Goal
A person who has never seen this repo opens http://localhost:4000, pastes the
link to their fork, and the night starts. Then they watch every agent's state
live, follow each issue from Triage to merge with the reason for every decision,
and read or download the log. Judges use it in the demo video.

The design is fixed: copy the layout, wording, palette and behaviour of
`docs/design/dashboard-prototype.html` (open it in a browser and press
"Use a sample fork", then "Start the night"). Replace its sample data with the
real files. Where this prompt and the prototype disagree, this prompt wins.

## Where the data comes from
The dashboard only reads what the crew already writes. It never talks to the
crew process, so it keeps working while the crew is killed and restarted.
- `runs/<RUN_ID>/events.jsonl`: one event per line (step 01). Every event has
  `ts`, `kind`, `agent` (NIGHT, SCOUT, TRIAGE, FIXER, REVIEWER, GATE, REPORTER),
  `say` (one plain sentence for a person), and `item` when it is about one issue.
- `state/ledger.json`: every item with its state, history, PR, Tirion sessions,
  attempts and reason (step 02).
- `state/run.json` and `runs/<RUN_ID>/summary.json` (step 09).
- `state/sonar-history.jsonl`: the dashboard's own SonarQube snapshots (below).

## Syncing with SonarQube
The dashboard shows what SonarQube itself says, not what the crew believes.
- `src/dashboard/sonar-sync.ts`: every 5 minutes, and right after each `MERGED`
  event, ask SonarQube Cloud about the fork's main branch with the client from
  step 05 (do not write a second one): `api/measures/component` for
  `violations`, `code_smells`, `bugs`, `coverage` and
  `duplicated_lines_density`, and `api/qualitygates/project_status` for the
  gate. Read-only: it never changes anything in SonarQube.
- Append each snapshot to `state/sonar-history.jsonl` (`ts`, the five numbers,
  gate status), so the charts survive a dashboard restart. Log it as an event
  with `agent: "SONAR"` and a `say` such as "SonarQube says main has 32 open
  issues and 72.7% coverage. Quality gate: passed."
- If SonarQube is down or rate-limits, keep the last snapshot, show "Last
  synced at 03:40, retrying", and back off (1, 2, 4, up to 15 minutes). Never
  crash the dashboard over it.
- Pull request gates come from the Gatekeeper's events (step 08), with a link
  to each pull request's SonarQube page.

## Build
- `src/dashboard/view.ts`: pure functions, no I/O.
  - `agentStates(events)`: for each of the 7 agents, `idle | working | waiting |
    down | done`, its last `say` and time. GATE is `waiting` while a pull request
    waits for SonarQube. After a `KILLED` or a gap in heartbeats longer than 10
    minutes, NIGHT is `down`, until `RESTART`.
  - `figures(ledger, events, config)`: time left until `NIGHT_STOP_AT`, merged,
    in progress, needs you, spend of `NIGHT_BUDGET_USD`, restarts.
  - `currentItem(ledger, events)`: the item of the newest event that has one, its
    step (Scout, Triage, Fixer, Reviewer, Gatekeeper, Merged) and its last `say`.
  - `restartBanner(events)`: the newest RESTART, with replayed and skipped counts.
  - `flowCounts(events)`: how many items went along each edge of the flow graph:
    Scout→Triage, Triage→Fixer, Triage→Skipped, Fixer→Reviewer,
    Reviewer→Gatekeeper, Reviewer→Fixer (tests failed, retry), Reviewer→Needs
    you, Gatekeeper→Fixer (gate failed, retry), Gatekeeper→Merged.
  - `history(events, sonarHistory)`: time series for the charts: merged,
    skipped and needs you over the night; SonarQube open issues and coverage
    over the night.
- `src/dashboard/start.ts`: `checkFork(url, deps)` runs the five checks shown on
  the start form, in order, and stops at the first failure with a sentence that
  says how to fix it:
  1. The link matches `^https://github\.com/<owner>/<repo>(\.git)?/?$` (owner
     1–39 of `[A-Za-z0-9-]`, repo 1–100 of `[A-Za-z0-9._-]`). Nothing else.
  2. GitHub says `fork: true` (`GET /repos/<owner>/<repo>`). The crew never
     works on an original repository.
  3. `permissions.push` is true for `GITHUB_TOKEN`.
  4. SonarQube Cloud has the project (`api/components/show`). The key is
     `SONAR_PROJECT_KEY` if set, otherwise `<owner>_<repo>`.
  5. The doctor's model and Tirion checks pass (reuse `src/doctor/`, do not copy it).
  On success it writes `state/target.json` (`{ repo, sonarProjectKey,
  requestedAt }`) atomically, as the ledger does. A second start while a run is
  active is refused.
- `src/dashboard/server.ts`: `node:http`, no framework. Listens on
  `DASHBOARD_PORT` (default 4000).
  - `GET /`: the page. `GET /app.js`, `GET /render.js`, `GET /style.css`: static
    files from `src/dashboard/public/`.
  - `GET /api/state`: everything the page draws, from `view.ts`.
  - `GET /api/stream`: Server-Sent Events. Sends each new line of
    `events.jsonl` as it is appended (track the byte offset; `fs.watch` with a
    1-second poll as fallback). On reconnect, `Last-Event-ID` (the line number)
    resumes without gaps or repeats.
  - `GET /api/items/:id`: one ledger item with its full history.
  - `GET /api/log.txt`: `night-shift.log` as a download.
  - `POST /api/start` with `{ "forkUrl": "..." }`: runs `checkFork` and returns
    each check's result.
- The page has two graph sections, drawn as SVG from `/api/state` (no chart
  library):
  - **How the work is flowing:** the agents as boxes, edges as thick as the
    number of items that went that way, counts on the edges, the working agent
    outlined, and a dot that travels along an edge when a new event moves an
    item (none under `prefers-reduced-motion`). Each box explains its agent on
    hover and keyboard focus.
  - **The night so far, checked against SonarQube:** the sync line (last sync
    time, gate on main, pull request gates passed and failed, open issues and
    coverage from start to now), then three step-line charts with one y-axis
    each: issues finished (merged, skipped, needs you), open issues, and
    coverage. The x-axis is the whole night, start to `NIGHT_STOP_AT`. Labels
    sit at the line ends; hovering shows a hairline and every value at that
    time. A "Show these numbers as a table" section holds the same data.
  - Colours: `#338ced`, `#e76624`, `#00a888` for the three series. They pass
    the colour-blind and contrast checks on the dashboard's `#17212c` panels.
- `src/dashboard/public/render.js`: plain JavaScript ES module (browsers cannot
  run TypeScript), JSDoc types. Pure functions that turn `/api/state` and events
  into HTML strings. Every value is escaped (`& < > " '`) before it joins a
  string. Tested from `test/` like any other file.
- `src/dashboard/public/app.js`: only wiring: fetch, EventSource, clicks,
  filters, the item dialog. Keep it short; the logic lives in `render.js`.
- `src/night-manager.ts` (small change): if `TARGET_REPO` is empty, wait for
  `state/target.json` (check every 5 s, log `WAITING for a fork link` every
  5 minutes) and then start the night with it.
- `docker-compose.yml`: add a `dashboard` service from the same image, command
  `node src/dashboard/server.ts`, `ports: ["127.0.0.1:4000:4000"]`, the same
  `runs/` and `state/` mounts and `.env`, `restart: unless-stopped`.
- README: replace "edit `TARGET_REPO`" in the quickstart with "open
  http://localhost:4000 and paste your fork".

## Safety
- Tokens never reach the browser: no response body, header or log line holds
  `GITHUB_TOKEN`, `SONAR_TOKEN` or any other secret.
- `POST /api/start` accepts only `Content-Type: application/json` and an
  `Origin` of `http://localhost:4000` or `http://127.0.0.1:4000` (with the
  configured port), so another website cannot start a night.
- Headers on every response: `Content-Security-Policy: default-src 'self';
  style-src 'self' https://fonts.googleapis.com; font-src
  https://fonts.gstatic.com`, `X-Content-Type-Options: nosniff`.
- After a night starts the page has no controls that change the run. The
  hackathon counts only unattended hours; to stop, `docker compose stop crew`.
- Paths are never built from request input except `:id`, which must match a
  ledger id exactly.

## Tests
- URL check: accepts a plain link, `.git`, a trailing slash; rejects http, other
  hosts, extra path parts, query strings, spaces and quotes.
- `checkFork` with fake GitHub and SonarQube: not a fork, no push access, no
  SonarQube project, doctor failure, success (writes `target.json`), and a
  refused second start.
- `view.ts` from fixture events and a fixture ledger: agent states across a
  KILLED and RESTART, figures, current item, banner counts, flow counts
  (including both retry loops), chart series.
- `sonar-sync.ts` with a fake SonarQube: a snapshot is written and logged; a
  failure keeps the last snapshot and backs off; nothing but GET requests are
  sent.
- `render.js`: a hostile value (`<img onerror>`) in `say`, file names and ids
  comes out escaped.
- Server, on a random port with fakes: the Origin rule, the content type rule,
  `/api/stream` sends appended lines and resumes from `Last-Event-ID`, no
  response contains the fake token or the fake SonarQube token.

## Done means
`npm run check` passes with 85% coverage or more on the new files. With
`PLUG_TEST_STUB=1`, `docker compose up -d` then pasting a fork link at
http://localhost:4000 shows the stub night live, including a kill and a restart,
and it matches the prototype on a 400 px phone screen and a desktop.
