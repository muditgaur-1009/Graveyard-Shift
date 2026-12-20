# 14 · The `nf` command line

## Goal
Everything the dashboard shows, in a terminal, well decorated and readable at
80 columns. Developers live in the terminal; judges may only have SSH to the
overnight machine. Run with no arguments, `nf` prints the whole picture.

The design is fixed: copy the layout, wording and colours of
`docs/design/cli-prototype.mjs` (run `npm run -s design:cli`, then
`npm run -s design:cli -- watch` and `-- help`). Replace its sample data with
the real files. Where this prompt and the mock-up disagree, this prompt wins.

## Build
- `src/cli/main.ts`, run as `nf` (`"bin": { "nf": "src/cli/main.ts" }` in
  `package.json`, plus `"nf": "node --env-file-if-exists=.env src/cli/main.ts"`
  in scripts). Same `deps` pattern as `src/doctor/`.
- Reuse, never copy: `src/dashboard/view.ts` for agent states, figures, current
  item, flow counts and chart series; `src/dashboard/start.ts` for the five
  checks and the dry run; the logger's files for events.
- `src/cli/render.ts`: pure functions from a view model to lines of text. Width
  from `process.stdout.columns` (80 to 120, default 100). Colour only on a TTY,
  never with `NO_COLOR` or `--no-color`; `FORCE_COLOR` turns it on. Truncate
  with `…`, never wrap a table row. Sparklines (`▁▂▃▄▅▆▇█`) for SonarQube trends.
- Commands:

| Command | What it prints |
| --- | --- |
| `nf` | Header and status, figures, crew, current issue with its steps, flow, SonarQube (gate, sync time, open issues, coverage, debt removed), issues, latest 6 events, a tips line |
| `nf preview <fork-url>` | The five checks, then the dry run: rules with counts and debt, the estimate. Changes nothing |
| `nf start <fork-url>` | The same checks, then writes `state/target.json` (as the dashboard does) and becomes `nf watch` |
| `nf watch` | Redraws on every new event (`fs.watch` on `events.jsonl`, 1-second poll fallback) in the terminal's alternate screen. Ctrl+C restores the screen and leaves the crew running |
| `nf items [--needs-you\|--merged\|--state <s>]` | Every issue tonight |
| `nf item <id>` | One issue: rule, file, message, state, tries, debt, pull request, Tirion sessions, reason, history |
| `nf log [--agent <name>] [--raw] [-n <count>]` | The log in plain words, or the raw lines |
| `nf report` | The Morning Report summary and where the full report is |
| `nf upstream [--copy]` | Prints `upstream-pr.md`; `--copy` puts it on the clipboard (`pbcopy`, `wl-copy` or `xclip`, through deps) |
| `nf nights`, `nf replay <night> [--speed 15]` | Past nights; replay one in the terminal |
| `nf stop`, `nf resume` | The dashboard's Stop and Resume (same `control.json`, same logging as a human input). `nf stop` asks "Stop the night? [y/N]" unless `--yes` |
| `nf doctor` | Runs the existing doctor |
| `nf help` | Every command with one line each |

- Every command takes `--json` and then prints one JSON document and nothing
  else, for scripts and CI.
- Exit codes: 0 fine, 1 bad input (unknown command, bad link, unknown id), 2 a
  check failed. Errors say how to fix them, as the doctor does.

## Safety
- Same rules as the dashboard: no token or secret ever printed, also not in
  `--json`; output passes through the scrubber from step 01.
- `start` refuses a link that is not a fork, exactly like the dashboard.
- Read-only except `start` (writes `target.json`), `stop` and `resume`
  (write `control.json`, each logged as a human input) and `upstream --copy`.

## Tests
- Render snapshots with `NO_COLOR` at 80 and 120 columns from fixture events
  and a fixture ledger: status, items, item, log, report.
- Colour codes appear only with a TTY or `FORCE_COLOR`, never with `NO_COLOR`.
- Truncation: a long file path or message never makes a line wider than the
  terminal.
- `--json` for every command parses, and contains no fake token.
- `watch` with a fake file watcher redraws once per appended event and restores
  the screen on SIGINT.
- Exit codes for an unknown command, a bad link and an unknown id.

## Done means
`npm run check` passes with 85% coverage or more on `src/cli/`. With
`PLUG_TEST_STUB=1`, `nf start <fork>` then `nf watch` shows the stub night live,
and `nf` after it matches the mock-up at 80 columns.
