// A made-up night for the dashboard's tests: events, ledger moves, a ledger, a
// crash and restart, and SonarQube snapshots, written into a temp folder.
// Test data only: it is never written to the real runs/ folder.
import { mkdirSync, writeFileSync } from "node:fs";
import type { CrewEvent, LedgerItem, Move, SonarSnapshot } from "../../src/dashboard/view.ts";

export interface Night {
  runId: string;
  start: Date;
  events: CrewEvent[];
  moves: Move[];
  items: LedgerItem[];
  sonar: SonarSnapshot[];
}

const FILES = ["src/js/modules/Format/defaults/formatters/money.js", "src/js/modules/Sort/Sort.js", "src/js/core/ColumnManager.js",
  "src/js/modules/Edit/defaults/editors/number.js", "src/js/modules/ResizeColumns/ResizeColumns.js", "src/js/core/RowManager.js",
  "src/js/modules/Page/Page.js", "src/js/modules/Format/defaults/formatters/progress.js"];

/**
 * A night that started `minutesAgo` before `now`. Items 1–4 merged (item 2 after a
 * gate failure), item 5 needs a person, item 6 is in review when the clock stops,
 * items 7 and 8 are queued; the crew crashed once and Docker restarted it.
 */
export function makeNight(now: Date, minutesAgo = 150): Night {
  const start = new Date(now.getTime() - minutesAgo * 60_000);
  const at = (min: number) => new Date(start.getTime() + min * 60_000).toISOString();
  const events: CrewEvent[] = [];
  const moves: Move[] = [];
  const ev = (min: number, kind: string, agent: string, say: string, extra: Record<string, unknown> = {}) =>
    events.push({ ts: at(min), kind, agent, say, ...extra });
  const mv = (min: number, id: string, from: string, to: string, note?: string) =>
    moves.push({ id, ts: at(min), from, to, ...(note ? { note } : {}) });
  const items: LedgerItem[] = FILES.map((file, i) => ({
    id: `AZ-${1000 + i}`, lane: "fix", rule: "javascript:S7773", file, line: 20 + i * 7,
    message: "Prefer `Number.parseInt` over `parseInt`.", effort: "2min", state: "queued", attempts: 0, costUsd: 0,
  }));

  ev(0, "RUN START", "NIGHT", "The night has started. Nobody touches the crew from here until morning.", { human_input: "disabled", target: "you/tabulator" });
  ev(1, "SCOUT", "SCOUT", "SonarQube lists 198 open issues; 8 are allowed tonight.", { queued: 8 });
  let t = 3;
  const run = (n: number, outcome: "merged" | "gatefail" | "needs" | "inreview") => {
    const it = items[n]!;
    const id = it.id;
    ev(t, "TRIAGE", "TRIAGE", `${id} is on the allowed list and the model says the change is safe.`, { item: id, verdict: "accept" }); events.at(-1)!.item = id;
    mv(t, id, "queued", "triaged"); t += 1;
    mv(t, id, "triaged", "fixing");
    ev(t, "FIXER", "FIXER", "Tirion is writing the change.", { item: id }); t += 3;
    mv(t, id, "fixing", "fixed");
    ev(t, "FIXER", "FIXER", "Tirion finished: 1 line changed, tests pass.", { item: id, exit: 0 });
    mv(t, id, "fixed", "reviewing");
    ev(t, "REVIEW", "REVIEWER", "Reviewing: shape rename-call, one file, rescan clean.", { item: id });
    if (outcome === "inreview") return;
    t += 2;
    if (outcome === "needs") {
      mv(t, id, "reviewing", "fixing");
      ev(t, "REVIEW", "REVIEWER", "Changes needed: the diff touched a second line.", { item: id, verdict: "changes" }); t += 3;
      mv(t, id, "fixing", "fixed"); mv(t, id, "fixed", "reviewing"); t += 2;
      mv(t, id, "reviewing", "needs_you", "failed twice");
      it.reason = "The review failed twice: Tirion kept changing a second line.";
      ev(t, "NEEDS YOU", "REVIEWER", `${id} failed review twice, so it waits for a person.`, { item: id });
      t += 1;
      return;
    }
    mv(t, id, "reviewing", "approved"); mv(t, id, "approved", "pr_open");
    it.pr = 40 + n;
    ev(t, "GATE", "GATE", `Opened pull request #${40 + n} on your fork.`, { item: id, pr: `#${40 + n}` });
    mv(t, id, "pr_open", "gate_wait"); t += 4;
    if (outcome === "gatefail") {
      ev(t, "GATE", "GATE", "SonarQube's gate failed on the pull request; back to the Fixer once.", { item: id, status: "ERROR" });
      mv(t, id, "gate_wait", "fixing"); t += 3;
      mv(t, id, "fixing", "fixed"); mv(t, id, "fixed", "reviewing"); t += 2;
      mv(t, id, "reviewing", "approved"); mv(t, id, "approved", "pr_open"); mv(t, id, "pr_open", "gate_wait"); t += 4;
    }
    ev(t, "GATE", "GATE", "SonarQube passed the pull request.", { item: id, status: "OK" });
    mv(t, id, "gate_wait", "merged");
    ev(t, "MERGE", "GATE", `Merged pull request #${40 + n} into main.`, { item: id, sha: "abc1234" });
    it.state = "merged";
    t += 2;
  };
  run(0, "merged");
  run(1, "gatefail");
  run(2, "merged");
  ev(t, "HEARTBEAT", "NIGHT", "Still on duty.", { queue: 5 });
  t += 30;
  ev(t, "RESTART", "NIGHT", "Docker restarted the crew by itself. It reloaded its checkpoints: 1 step will run again, 3 finished issues are skipped.", { n: 1, cause: "crash", human_input: 0 });
  ev(t, "RESUME", "NIGHT", "Resumed from the checkpoint.", { at: "fix", replayed: 1, skipped_finished: 3 });
  t += 1;
  run(3, "merged");
  run(4, "needs");
  run(5, "inreview");
  // The Night Manager's heartbeat, every 5 minutes up to now (step 09).
  for (let m = 5; m < minutesAgo; m += 5) ev(m, "HEARTBEAT", "NIGHT", "Still on duty.", { queue: 2 });
  for (const it of items) {
    const last = [...moves].reverse().find(m => m.id === it.id);
    if (last) it.state = last.to;
  }
  const sonar: SonarSnapshot[] = [];
  for (let m = 0, k = 0; m <= minutesAgo; m += 15, k++) {
    const merged = moves.filter(x => x.to === "merged" && Date.parse(x.ts) <= Date.parse(at(m))).length;
    sonar.push({ ts: at(m), violations: 198 - merged, coverage: 71.4, sqale_index: 406 - merged * 2, gate: "OK" });
  }
  return { runId: "2026-12-21-night", start, events: events.sort((a, b) => Date.parse(a.ts) - Date.parse(b.ts)), moves, items, sonar };
}

/** Write a night into root/runs and root/state the way the crew does. */
export function writeNight(root: string, night: Night, policy: string): void {
  mkdirSync(`${root}/runs/${night.runId}`, { recursive: true });
  mkdirSync(`${root}/state`, { recursive: true });
  writeFileSync(`${root}/runs/${night.runId}/events.jsonl`, night.events.map(e => JSON.stringify(e)).join("\n") + "\n");
  writeFileSync(`${root}/state/ledger-moves.jsonl`, night.moves.map(m => JSON.stringify(m)).join("\n") + "\n");
  writeFileSync(`${root}/state/ledger.json`, JSON.stringify({ items: night.items }, null, 2));
  writeFileSync(`${root}/state/run.json`, JSON.stringify({ runId: night.runId, start: night.start.toISOString(), restarts: 1, humanInputs: 0 }));
  writeFileSync(`${root}/state/target.json`, JSON.stringify({ repo: "you/tabulator", sonarProjectKey: "you_tabulator", requestedAt: night.start.toISOString() }));
  writeFileSync(`${root}/state/sonar-history.jsonl`, night.sonar.map(s => JSON.stringify(s)).join("\n") + "\n");
  writeFileSync(`${root}/policy.yaml`, policy);
}
