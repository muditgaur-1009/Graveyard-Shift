# 13 · The dashboard: paste a fork, watch the night

> **Status (2026-12-21): built by Claude, not by Tirion,** at Mudit's request,
> in `src/dashboard/` with tests in `test/dashboard/` (45 tests, about 96% line
> coverage). `npm run dashboard`, or the `dashboard` service in
> `docker-compose.yml`, serves it at http://localhost:4000. The README says so.
> What is left for Tirion is only what the crew must write so the dashboard can
> read it, in the steps that own it:
> - step 02: append each move to `state/ledger-moves.jsonl` as one JSON line
>   `{ id, ts, from, to, note?, stepId? }`;
> - step 05: store SonarQube's `effort` on each ledger item;
> - step 06: honour `allow.disabled` in `policy.yaml` (rules a person ticked off
>   for tonight on the dashboard);
> - step 09: wait for `state/target.json` when `TARGET_REPO` is empty, check
>   `state/control.json` before each step (see "Stop and Resume" below), and at
>   `RUN END` copy `state/ledger.json` and `state/ledger-moves.jsonl` into
>   `runs/<night>/` so a finished night can be replayed;
> - every event carries `agent`, `say` and `item` (step 01), and the kinds the
>   dashboard reads: `RUN START`, `RUN END`, `RESTART`, `RESUME`, `STOP`,
>   `HEARTBEAT`, `GATE` (with `status=OK|ERROR`), `MERGE`, `NEEDS YOU`, `CRASH`.
> The rest of this prompt is the specification the dashboard was built to.

## Goal
A person who has never seen this repo opens http://localhost:4000, pastes the
link to their fork, and the night starts. Then they watch every agent's state
live, follow each issue from Triage to merge with the reason for every decision,
and read or download the log. Judges use it in the demo video.

The design is fixed: copy the layout, wording, palette and behaviour of
the first prototype (in git history; now `src/dashboard/`) (open it in a browser and press
"Use a sample fork", then "Start the night"). Replace its sample data with the
real files. Where this prompt and the prototype disagree, this prompt wins.

The look is a night departures board, and it is written down in
[`DESIGN.md`](../../DESIGN.md): fonts, OKLCH colour tokens, radii, motion, the
split-flap figures, the departures board on Home and the flow graph drawn as a
line map. Put the tokens in one CSS file and use only them; DESIGN.md wins over
any value you are tempted to invent.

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
- Read every `.jsonl` file with `readJsonl` and every JSON file with `readJson`
  (step 01): while the crew is being killed, the last line can be cut short and
  a `.tmp` file can sit next to the real one. The dashboard shows the last good
  state, never an error.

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

## Features that make the night easier and its result bigger
The redesigned prototype adds these. Build each one; they reuse what earlier
steps made.
- **Preview before starting (dry run).** After the five checks, `POST
  /api/preview` runs the Scout (step 05) and the policy half of Triage (step
  06) with `dryRun: true`: nothing is fixed, no branch is made, no model writes
  code. It returns each allowed rule with a plain-words name, its issue count
  and the sum of SonarQube's `effort` for those issues, plus the coverage-lane
  files, the queue size and a time estimate. Unticking a rule calls `POST
  /api/policy`, which rewrites only the rule list in `policy.yaml` (keep every
  other line and comment) and is refused once a night is running.
- **Tech debt removed.** SonarQube's issue search returns `effort` (such as
  `5min` or `1h10min`) for every issue. Parse it to minutes, store it on the
  ledger item at Scout time, and sum it over merged fix-lane items. Show it as
  the first figure, as a chart over the night, and in the Morning section. It is
  SonarQube's estimate, and the page says so.
- **Morning section.** When `RUN END` arrives: debt removed, merged count, open
  issues and coverage from start to end, restarts survived, and the Needs you
  list with reasons. The Reporter (step 10, small change) also writes
  `runs/<night>/upstream-pr.md`: a pull request description for the original
  project with a table of every merged fix (rule, file and line, change, gate
  result, fork PR). The page shows it with a Copy button and a link to the
  fork's compare page. The crew never opens a pull request on someone else's
  repository; a person does.
- **Past nights and replay.** `GET /api/nights` lists every `runs/*/summary.json`.
  Replay streams that night's `events.jsonl` through the same view at 1×, 4× or
  15× (`GET /api/nights/:id/events`, read-only; `:id` must match a folder name
  exactly). Judges can watch the 6-hour run in minutes.
- **Notifications.** A "Notify me" toggle uses the browser's Notification API
  (asked for only on click) for `NEEDS YOU` and `RUN END`, with an in-page
  message when permission is refused.
- **Pages as tabs.** Home, Crew & flow, SonarQube, Issues, Log, Morning and
  Nights, one page each, as an ARIA tab list (`role="tablist"`, arrow keys,
  Home and End) under the top bar. Crew & flow shows the seven agents, the
  current issue's steps, then the agent flow graph, so who is working and how
  the work moves are read together. The URL keeps the page (`#/crew`; an old
  `#/flow` link opens it too), so a
  reload or a shared link opens it. Tabs carry badges: issue count (red with
  the Needs you count when there is one), log lines, a tick on Morning when the
  report is ready. A hidden page's graphs redraw when it is shown.
- **Home is where the night runs.** The fork-link card goes through Fork,
  Preview, Start, Running, and stays on Home after the start as the control
  card: the fork's name and link, what the crew is doing in one line, a
  progress bar to `NIGHT_STOP_AT`, and the buttons. Beside it, the figures;
  under it, "Right now" (the current issue and its steps) and the latest 7
  events. While a night runs, the intro text is hidden so the controls are at
  the top.
- **Start, Stop, Resume.** Start is the preview's button. Stop needs a second
  press within 4 seconds ("Press again to stop"). Resume appears while
  stopped. After `RUN END`, "Start a new night" goes back to the form with the
  link filled in. See "Stop and Resume" below for what they do.
- **Finding things.** Issue filters (all, in progress, merged, needs you,
  skipped); a log search box; every issue's dialog shows the matching CLI
  command (`nf item <id>`, step 14).

## Stop and Resume
A person pressing a button is a human input, and the hackathon counts only
unattended hours. So both are allowed, logged and counted, never hidden.
- `POST /api/stop` and `POST /api/resume` (same Origin and content-type rules
  as start) write `state/control.json` atomically: `{ action: "stop" | "run",
  at, by: "dashboard" }`.
- `src/night-manager.ts` (small change, with step 09's tests extended): check
  `control.json` before starting each step. On `stop`: let the current step
  finish its write, log `STOP by=dashboard human_input=1`, keep the heartbeat,
  start nothing. On `run` after a stop: log `RESUME by=dashboard
  human_input=1`, run `recoverInFlight`, carry on. A restart by Docker while
  stopped stays stopped.
- `summary.json` gets `humanInputs`, and `RUN END` logs `human_inputs=<n>`. The
  control card says how many there were and that such a night does not count
  as unattended. The Morning Report lists each one with its time.
- Stop is not a kill. `docker compose stop crew` stays the hard stop, and the
  chaos test keeps using SIGKILL.

## Safety
- Tokens never reach the browser: no response body, header or log line holds
  `GITHUB_TOKEN`, `SONAR_TOKEN` or any other secret.
- `POST /api/start` accepts only `Content-Type: application/json` and an
  `Origin` of `http://localhost:4000` or `http://127.0.0.1:4000` (with the
  configured port), so another website cannot start a night.
- Headers on every response: `Content-Security-Policy: default-src 'self';
  style-src 'self' https://fonts.googleapis.com; font-src
  https://fonts.gstatic.com`, `X-Content-Type-Options: nosniff`.
- The only controls that change a running night are Stop and Resume, and
  each is logged as a human input with its time. The official 6-hour run
  must show `human_inputs=0`.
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

- Preview: a dry run makes no branch, commit, pull request or model edit;
  `/api/policy` keeps comments and other keys, and is refused while running.
- `effort` parsing: `5min`, `1h`, `1h10min`, `2d` (a SonarQube day is 8 hours),
  missing.
- `upstream-pr.md` from a fixture ledger (snapshot), with no secrets in it.
- Stop and Resume: `control.json` is written atomically; the Night Manager
  starts no step while stopped, finishes the step in flight, resumes without
  repeating a finished step, stays stopped across a restart, and counts
  `human_inputs` in `RUN END` and `summary.json`. The second-press rule and
  the button states per run state (running, stopped, restarting, finished).
- Tabs: arrow keys move between tabs; `#/sonar` opens the SonarQube page;
  exactly one page is visible.

## Done means
`npm run check` passes with 85% coverage or more on the new files. With
`PLUG_TEST_STUB=1`, `docker compose up -d` then pasting a fork link at
http://localhost:4000 shows the stub night live, including a kill and a restart,
and it matches the prototype on a 400 px phone screen and a desktop.
