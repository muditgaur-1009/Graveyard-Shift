import assert from "node:assert/strict";
import { copyFileSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { stripTypeScriptTypes } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import type { DashboardData } from "../../src/dashboard/view.ts";
import { buildView } from "../../src/dashboard/view.ts";
import { makeNight } from "./fixture.ts";

// The browser loads render.js next to view.js (view.ts without its types); set that up the same way.
process.removeAllListeners("warning");
const dir = mkdtempSync(join(tmpdir(), "nf-render-"));
writeFileSync(join(dir, "view.js"), stripTypeScriptTypes(readFileSync(new URL("../../src/dashboard/view.ts", import.meta.url), "utf8")));
copyFileSync(new URL("../../src/dashboard/public/render.js", import.meta.url), join(dir, "render.js"));
const R = await import(join(dir, "render.js"));

const EVIL = `<img src=x onerror="alert('x')">&`;
const NOW = new Date("2026-12-22T01:30:00+05:30");

function view() {
  const n = makeNight(NOW, 150);
  n.items[5]!.file = `src/${EVIL}.js`;
  n.items[5]!.message = EVIL;
  n.events.push({ ts: NOW.toISOString(), kind: "FIXER", agent: "FIXER", say: EVIL, item: n.items[5]!.id });
  const data: DashboardData = {
    runId: n.runId, events: n.events, moves: n.moves, items: n.items,
    run: { runId: n.runId, start: n.start.toISOString() }, control: null, sonar: n.sonar,
    settings: { nightStopAt: "05:30", timeZone: "Asia/Kolkata", budgetUsd: 12, repo: "you/tabulator" }, target: null,
  };
  return buildView(data, NOW.getTime());
}

const noRawTag = (html: string) => {
  assert.ok(!html.includes("<img"), "a hostile value must never become a tag");
  assert.ok(!html.includes(`onerror="alert`), "nor an attribute");
};

test("escaping: & < > \" '", () => {
  assert.equal(R.esc(EVIL), "&lt;img src=x onerror=&quot;alert(&#39;x&#39;)&quot;&gt;&amp;");
  assert.equal(R.esc(undefined), "");
});

test("hostile say, file names and ids come out escaped everywhere", () => {
  const v = view();
  noRawTag(R.boardHtml(v, "Asia/Kolkata"));
  noRawTag(R.itemsHtml(v, "all"));
  noRawTag(v.feed.map((l: unknown) => R.lineHtml(l, v, "Asia/Kolkata", false)).join(""));
  noRawTag(v.feed.map((l: unknown) => R.lineHtml(l, v, "Asia/Kolkata", true)).join(""));
  noRawTag(R.agentsHtml(v, "Asia/Kolkata"));
  noRawTag(R.pipeHtml(v.current));
  noRawTag(R.nightsHtml([{ id: EVIL, summary: { start: EVIL, items: { merged: EVIL } } }]));
  noRawTag(R.checksHtml([{ label: EVIL, status: "fail", detail: EVIL }]));
  noRawTag(R.previewHtml({ queue: 1, debtInReach: 2, hours: 0.1, totalOpen: 3, outOfPolicy: 1,
    rules: [{ rule: EVIL, name: EVIL, fix: EVIL, count: 1, effortMin: 2, enabled: true }], reportOnly: [{ rule: EVIL, count: 1, why: EVIL }] }).rules);
});

test("the departures board: the live item first, remarks in words", () => {
  const v = view();
  const html = R.boardHtml(v, "Asia/Kolkata");
  assert.match(html, /class="cur"/);
  assert.match(html, /MERGED|Merged/);
  assert.match(html, /Held · needs you/);
  assert.match(html, /Scheduled/);
  assert.deepEqual(R.remark({ state: "fixing", tries: 2 }), ["Delayed · try 2", "late"]);
});

test("split-flap cells flip only where the text changed", () => {
  assert.equal(R.flapCells("12", undefined), "<i>1</i><i>2</i>");
  assert.equal(R.flapCells("13", "12"), '<i>1</i><i class="flip">3</i>');
  assert.equal(R.flapCells("1 2", "1 2"), '<i>1</i><i class="sp"></i><i>2</i>');
  const prev: Record<string, string> = {};
  R.figuresHtml(view(), prev);
  assert.equal(prev.merged, "4");
});

test("the flow map and the charts draw, and grown edges are found", () => {
  const v = view();
  const svg = R.flowSvg(v, 800);
  assert.match(svg, /id="e-gt-mg"/);
  assert.match(svg, /1 · gate failed, retry/);
  assert.deepEqual(R.grownEdges(null, v.flow), []);
  assert.ok(R.grownEdges({ ...v.flow, merged: v.flow.merged - 1 }, v.flow).includes("gt-mg"));
  const chart = R.chartSvg({ series: [{ name: "Merged", key: "merged", pts: v.outHist, color: "red" }], lo: 0, hi: 6, fmt: String, W: 600, length: v.length, now: v.t, view: v, tz: "Asia/Kolkata" });
  assert.match(chart.svg, /<path d="M/);
  assert.equal(R.valueAt(v.outHist, "merged", v.t), 4);
});

test("the upstream pull request draft lists each merged fix", () => {
  const text = R.upstreamDraft(view());
  assert.match(text, /This pull request removes 4 SonarQube issues/);
  assert.equal((text.match(/^\| javascript:S7773/gm) ?? []).length, 4);
  assert.equal(R.upstreamDraft({ items: [], figures: { debtRemoved: 0 } }), "");
});
