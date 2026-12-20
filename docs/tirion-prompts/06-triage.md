# 06 · Triage: the safe-fix policy, then a model

## Goal
Decide for each queued item: accept for Tirion, or reject with a one-line reason.
The policy is the rule; the model only judges what the rules allow.

## Build
- `src/policy.ts`: load and validate `policy.yaml` (write a small YAML reader for
  this file's subset, or justify a dependency in `docs/decisions.md`).
- `src/agents/triage.ts`, two stages:
  1. Deterministic, no model: rule allowlist, severity cap, report-only types,
     `never_touch` globs, "file has tests" for the fix lane (look for a test
     file that imports it), attempts left. Rejections stop here with the rule
     that rejected them.
  2. Omega agent on `OMEGA_MODEL` (default `ollama:gemma4:latest`): given the
     issue, the rule's description and about 30 lines around it, answer JSON
     `{ "safe": boolean, "why": "<one line>" }`. Use Omega's structured output
     if the installed version supports it for Ollama; otherwise parse and
     validate, treating anything unparsable as not safe.
- Log `TRIAGE <id> accept|reject why="..."`.

## Tests
Each policy rule rejects what it should; the model stage with a fake provider
(safe, unsafe, garbage → reject); no model call happens for policy rejections.

## Done means
`npm run check` passes; on the real fork, 20 items triaged by hand look sensible
(paste the lines in the PR).
