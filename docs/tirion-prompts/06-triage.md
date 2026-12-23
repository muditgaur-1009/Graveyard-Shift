# 06 · Triage: the safe-fix policy, then a model

## Goal
Decide for each queued item: accept for Tirion, or reject with a one-line reason.
The policy is the rule; the model only judges what the rules allow.

## Build
- `src/policy.ts`: load and validate `policy.yaml` version 2 (write a small YAML
  reader for this file's subset, or justify a dependency in
  `docs/decisions.md`). An allow entry is `{ rule, only_messages?, shape, fix,
  why? }` with `shape` one of `rename-call` or `delete-only`; a report-only
  entry is `{ rule, only_messages?, why }`. `matchRule(issue)` returns the
  allow entry, the report-only entry, or nothing: an issue matches an entry when
  the rule is equal and, if `only_messages` is set, SonarQube's message
  contains one of those strings. An unknown `shape`, or an allow entry without
  `fix`, is a load error.
- `src/agents/triage.ts`, two stages:
  1. Deterministic, no model: rule allowlist (with `only_messages`), severity
     cap, report-only types and rules (rejected with that entry's `why`, which
     goes to the Morning Report), `never_touch` globs, "file has tests" for the
     fix lane (look for a test file that imports it), attempts left, and
     `allow.disabled` (rules a person ticked off for tonight on the dashboard's
     preview). Rejections
     stop here with the rule that rejected them. An accepted item carries its
     allow entry's `shape` and `fix` to the Fixer and the Reviewer.
  2. Omega agent on `OMEGA_MODEL` (default `ollama:gemma4:latest`): given the
     issue, the rule's description and about 30 lines around it, answer JSON
     `{ "safe": boolean, "why": "<one line>" }`. Use Omega's structured output
     if the installed version supports it for Ollama; otherwise parse and
     validate, treating anything unparsable as not safe.
- Log `TRIAGE <id> accept|reject why="..."`.

## Tests
Each policy rule rejects what it should; `only_messages` splits one rule
(S7773 `parseInt` accepted, S7773 `isNaN` report-only with its reason); the
real `policy.yaml` loads; the model stage with a fake provider (safe, unsafe,
garbage → reject); no model call happens for policy rejections.

## Done means
`npm run check` passes; on the real fork, 20 items triaged by hand look sensible
(paste the lines in the PR).
