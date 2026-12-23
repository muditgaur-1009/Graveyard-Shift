// Pure functions that turn the view (view.js) into HTML and SVG strings. Every
// value that came from the crew, SonarQube or GitHub is escaped before it joins a
// string. No DOM access here, so it is tested from Node. Written by Claude.
import { STEPS, STATE_STEP, STATE_NAME, FINAL_STATES, clockAt } from "./view.js";

/** @param {unknown} s */
export const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);

/** "HH:MM" for a minute offset into the night. */
export function clockOf(view, tz, t) {
  if (view.startMs == null) return "--:--";
  return clockAt(view.startMs + t * 60000, tz);
}

export const shortName = it => (it.lane === "coverage" ? "Tests for " + it.file.split("/").pop() : it.rule.replace(/^[a-z]+:/, ""));
export const fileName = f => String(f).split("/").pop();

const AGENT_LABEL = { idle: "Idle", working: "Working", waiting: "Waiting", done: "Done", down: "Restarting", stopped: "Stopped" };

export function agentsHtml(view, tz) {
  return view.agents.map(a => `<article class="agent ${esc(a.state)}">
    <div class="head"><h3>${esc(a.name)}</h3><span class="chip">${esc(AGENT_LABEL[a.state] ?? a.state)}</span></div>
    <span class="job">${esc(a.job)}</span><p>${esc(a.say)}</p>
    <span class="when">${a.t == null ? "" : "Last update " + esc(clockOf(view, tz, a.t))}</span></article>`).join("");
}

/** Split-flap cells; a cell flips when its character changed since `old`. */
export function flapCells(text, old) {
  return [...String(text)].map((ch, i) => (ch === " " ? '<i class="sp"></i>' : `<i${old != null && old[i] !== ch ? ' class="flip"' : ""}>${esc(ch)}</i>`)).join("");
}

export function figuresList(view) {
  const f = view.figures;
  const left = Math.max(0, f.timeLeft);
  return {
    big: [
      ["debt", "Tech debt removed", String(f.debtRemoved), "minutes, by SonarQube", "hero"],
      ["merged", "Merged", String(f.merged), "passed the gate", f.merged ? "good" : ""],
      ["needs", "Needs you", String(f.needs), f.needs ? "waiting for the morning" : "nothing so far", f.needs ? "alert" : ""],
      ["left", "Time left", `${Math.floor(left / 60)}:${String(left % 60).padStart(2, "0")}`, "until the night ends", ""],
    ],
    small: [
      ["In progress", String(f.active), ""],
      ["Restarts", String(f.restarts), ""],
      [`Spent of $${f.budget}`, "$" + f.spent.toFixed(2), ""],
      ["Human inputs", String(f.humanInputs), f.humanInputs ? "alert" : ""],
    ],
  };
}

/** @param {Record<string,string>} prev the last text of each big figure; updated in place */
export function figuresHtml(view, prev) {
  const { big, small } = figuresList(view);
  const html = big.map(([id, k, n, unit, cls]) => {
    const cells = flapCells(n, prev[id]);
    prev[id] = n;
    return `<div class="fig ${cls}"><span class="k">${esc(k)}</span><div class="flap" aria-hidden="true">${cells}</div><span class="sr">${esc(n)}</span><span class="u">${esc(unit)}</span></div>`;
  }).join("");
  return html + `<div class="mini">${small.map(([k, n, cls]) => `<div class="${cls}"><span>${esc(k)}</span><b>${esc(n)}</b></div>`).join("")}</div>`;
}

export function pipeHtml(it) {
  const at = STATE_STEP[it.state] ?? 0;
  const bad = it.state === "rejected" || it.state === "needs_you";
  return STEPS.map((s, i) => {
    const cls = i < at ? "done" : i === at ? (bad ? "fail" : it.state === "merged" ? "done" : "now") : "";
    return `<div class="step ${cls}"><b>${esc(s)}</b>${i < at ? "Done" : i === at ? esc(STATE_NAME[it.state] ?? it.state) : ""}</div>`;
  }).join("");
}

export function remark(it) {
  if (it.state === "merged") return ["Merged", "ok"];
  if (it.state === "rejected") return ["Skipped", "sched"];
  if (it.state === "needs_you") return ["Held · needs you", "bad"];
  if (it.state === "queued") return ["Scheduled", "sched"];
  return it.tries > 1 ? [`Delayed · try ${it.tries}`, "late"] : ["On time", "ontime"];
}

export function boardHtml(view, tz) {
  const cur = view.current?.id;
  const rank = it => (it.id === cur && !FINAL_STATES.includes(it.state) ? 0 : it.state === "queued" ? 2 : FINAL_STATES.includes(it.state) ? 3 : 1);
  const rows = [...view.items].sort((a, b) => rank(a) - rank(b) || (rank(a) === 3 ? b.lastT - a.lastT : 0)).slice(0, 10);
  if (!rows.length) return '<tr><td colspan="5" class="empty">No departures yet. The Scout is asking SonarQube what is open.</td></tr>';
  return rows.map(it => {
    const [rm, cls] = remark(it);
    const live = it.id === cur && !FINAL_STATES.includes(it.state);
    return `<tr tabindex="0" data-id="${esc(it.id)}"${live ? ' class="cur"' : ""}><td>${it.lastT < 0 ? "--:--" : esc(clockOf(view, tz, it.lastT))}</td><td>${esc(shortName(it))}</td><td class="file">${esc(fileName(it.file))}</td><td class="plat">${it.state === "queued" ? "—" : esc(STEPS[STATE_STEP[it.state] ?? 0])}</td><td class="rm ${cls}">${esc(rm)}</td></tr>`;
  }).join("");
}

export function itemsHtml(view, filter) {
  const list = view.items.filter(it => filter === "all" || (filter === "active" ? !FINAL_STATES.includes(it.state) && it.state !== "queued" : it.state === filter));
  if (!list.length) return `<tr><td colspan="6" class="muted">${view.items.length ? "No issues in this state." : "The list fills in when the Scout reports."}</td></tr>`;
  return list.map(it => {
    const cls = FINAL_STATES.includes(it.state) ? it.state : it.state === "queued" ? "" : "active";
    return `<tr tabindex="0" data-id="${esc(it.id)}"><td><b>${esc(shortName(it))}</b><div class="file">${esc(it.file)}${it.line ? ":" + esc(it.line) : ""}</div></td><td>${it.lane === "coverage" ? "Coverage" : "Fix"}</td><td><span class="st ${cls}">${esc(STATE_NAME[it.state] ?? it.state)}</span></td><td class="num">${esc(it.tries)}</td><td class="num">${it.effortMin ? esc(it.effortMin) + " min" : ""}</td><td>${it.pr ? "#" + esc(it.pr) : ""}</td></tr>`;
  }).join("");
}

const NAMES = { NIGHT: "Night Manager", SCOUT: "Scout", TRIAGE: "Triage", FIXER: "Fixer", REVIEWER: "Reviewer", GATE: "Gatekeeper", REPORTER: "Reporter", SONAR: "SonarQube sync" };

export function lineHtml(line, view, tz, raw) {
  if (raw) return `<div class="line raw ${esc(line.tone)}">${esc(line.raw)}</div>`;
  return `<div class="line ${esc(line.tone)}"><span class="t">${esc(clockOf(view, tz, line.t))}</span><span class="a">${esc(NAMES[line.agent] ?? line.agent)}</span>${esc(line.say)}</div>`;
}

export function checksHtml(checks) {
  return checks.map(c => {
    const ic = c.status === "pass" ? "✓" : c.status === "fail" ? "✗" : "·";
    return `<li><span class="ic ${esc(c.status)}">${ic}</span><span>${esc(c.label)}${c.detail ? ` <span class="muted">(${esc(c.detail)})</span>` : ""}</span></li>`;
  }).join("");
}

export function previewHtml(p) {
  const est = [
    [p.queue, "issues queued"],
    [p.debtInReach + " min", "debt in reach"],
    ["~" + Math.max(0.1, p.hours) + "h", "of work, then on duty"],
    ["$0.00", "model cost, local"],
  ].map(([b, s]) => `<div><b>${esc(b)}</b><span>${esc(s)}</span></div>`).join("");
  const rules = p.rules.map(r => `<tr>
    <td><input type="checkbox" data-rule="${esc(r.rule)}" ${r.enabled ? "checked" : ""} ${r.count ? "" : "disabled"} aria-label="Fix ${esc(r.name)}"></td>
    <td><b>${esc(r.name)}</b><div class="file">${esc(r.rule)} · ${esc(r.fix)}</div></td>
    <td class="num">${esc(r.count)}</td><td class="num">${esc(r.effortMin)} min</td></tr>`).join("");
  const report = p.reportOnly.map(r => `<p class="m0 mt6"><b>${esc(r.count)} × ${esc(r.rule)}</b>: ${esc(r.why)}</p>`).join("")
    + (p.outOfPolicy ? `<p class="m0 mt6">${esc(p.outOfPolicy)} more are outside the policy (other rules, never-touch files or too severe).</p>` : "");
  const reportCount = p.reportOnly.reduce((a, r) => a + r.count, 0) + p.outOfPolicy;
  return { est, rules, report, reportSummary: `Left for a person: ${reportCount} of SonarQube's ${p.totalOpen} open issues` };
}

export function nightsHtml(nights) {
  if (!nights.length) return '<p class="muted">No nights yet. Each night keeps its log in <code>runs/</code>.</p>';
  return `<table class="list"><thead><tr><th>Night</th><th class="num">Merged</th><th class="num">Restarts</th><th class="num">Human inputs</th><th><span class="sr">Replay</span></th></tr></thead><tbody>` +
    nights.map(n => {
      const s = n.summary ?? {};
      const items = s.items ?? {};
      return `<tr><td><b>${esc(n.id)}</b>${s.start ? `<div class="file">${esc(s.start)}</div>` : ""}</td><td class="num">${esc(items.merged ?? "—")}</td><td class="num">${esc(s.restarts ?? "—")}</td><td class="num">${esc(s.humanInputs ?? "—")}</td><td class="act"><button class="small" data-night="${esc(n.id)}">Replay</button></td></tr>`;
    }).join("") + "</tbody></table>";
}

// ---------- the flow as a line map ----------
export const NODES = [
  { id: "scout", name: "Scout", x: 0.07, y: 0.44, agent: "SCOUT", n: f => f.found, unit: "found", tip: "Asks SonarQube which issues are open on your fork." },
  { id: "triage", name: "Triage", x: 0.245, y: 0.44, agent: "TRIAGE", n: f => f.triaged, unit: "checked", tip: "Checks policy.yaml, then asks the model whether the fix is safe." },
  { id: "fixer", name: "Fixer", x: 0.42, y: 0.44, agent: "FIXER", n: f => f.approved + f.revFail + f.gateFail, unit: "runs", tip: "Hands the issue to Tirion, which edits the code and runs the tests." },
  { id: "rev", name: "Reviewer", x: 0.595, y: 0.44, agent: "REVIEWER", n: f => f.fixed, unit: "reviews", tip: "Checks the shape of the change, the size limits, a rescan and the tests." },
  { id: "gate", name: "Gatekeeper", x: 0.77, y: 0.44, agent: "GATE", n: f => f.toGate, unit: "checks", tip: "Opens a pull request and merges only when SonarQube passes it." },
  { id: "merged", name: "Merged", x: 0.93, y: 0.44, end: "ok", n: f => f.merged, unit: "on main", tip: "Fixes now on the main branch of your fork." },
  { id: "skip", name: "Skipped", x: 0.245, y: 0.83, end: "bad", n: f => f.skip, unit: "skipped", tip: "Not allowed or not safe. The report lists each one with its reason." },
  { id: "needs", name: "Needs you", x: 0.595, y: 0.83, end: "bad", n: f => f.needs, unit: "for you", tip: "Failed twice, so it waits for a person in the morning." },
];
export const EDGES = [
  { id: "sc-tr", a: "scout", b: "triage", n: f => f.triaged },
  { id: "tr-fx", a: "triage", b: "fixer", n: f => f.approved },
  { id: "tr-sk", a: "triage", b: "skip", n: f => f.skip, to: "bad" },
  { id: "fx-rv", a: "fixer", b: "rev", n: f => f.fixed },
  { id: "rv-gt", a: "rev", b: "gate", n: f => f.toGate },
  { id: "rv-ny", a: "rev", b: "needs", n: f => f.needs, to: "bad" },
  { id: "gt-mg", a: "gate", b: "merged", n: f => f.merged, to: "ok" },
  { id: "rv-fx", a: "rev", b: "fixer", n: f => f.revFail, loop: 50, dx: 6, label: "tests failed, retry" },
  { id: "gt-fx", a: "gate", b: "fixer", n: f => f.gateFail, loop: 95, dx: -6, label: "gate failed, retry" },
];
const INK = { ok: "var(--ok)", bad: "var(--bad)" };

export function flowSvg(view, W) {
  const H = 300, R = 9, f = view.flow, most = Math.max(1, f.found);
  const states = Object.fromEntries(view.agents.map(a => [a.id, a.state]));
  const at = id => { const n = NODES.find(x => x.id === id); return { x: n.x * W, y: n.y * H }; };
  let out = '<defs><marker id="arr" viewBox="0 0 8 8" refX="4" refY="4" markerWidth="10" markerHeight="10" markerUnits="userSpaceOnUse" orient="auto"><path d="M0 0L8 4L0 8z" fill="var(--info)"/></marker></defs>';
  for (const e of EDGES) {
    const a = at(e.a), b = at(e.b), n = e.n(f);
    let d, label = "", w;
    if (e.loop) {
      const top = a.y - e.loop, bx = b.x + e.dx, c = 10;
      d = `M${a.x} ${a.y - R} V${top + c} Q${a.x} ${top} ${a.x - c} ${top} H${bx + c} Q${bx} ${top} ${bx} ${top + c} V${b.y - R - 7}`;
      w = n ? 2.5 + 4 * n / most : 2;
      if (n) label = `<text class="elab" x="${(a.x + bx) / 2}" y="${top - 8}" text-anchor="middle">${esc(n)} · ${esc(e.label)}</text>`;
    } else {
      d = Math.abs(a.y - b.y) < 1 ? `M${a.x} ${a.y} H${b.x}` : `M${a.x} ${a.y} V${b.y}`;
      w = n ? 3 + 9 * n / most : 2;
    }
    const ink = n ? (e.loop ? "var(--info)" : INK[e.to] || "var(--accent)") : "var(--border)";
    out += `<path id="e-${e.id}" d="${d}" fill="none" stroke="${ink}" stroke-width="${w.toFixed(1)}" stroke-linecap="round" stroke-linejoin="round"${n ? "" : ' stroke-dasharray="2 7"'}${e.loop && n ? ' marker-end="url(#arr)"' : ""}/>${label}`;
  }
  for (const n of NODES) {
    const p = at(n.id), st = n.agent ? states[n.agent] : "";
    const live = st === "working" || st === "waiting", tone = st === "waiting" ? "var(--info)" : "var(--accent)";
    const mark = n.end
      ? `<rect x="${p.x - 10}" y="${p.y - 10}" width="20" height="20" rx="3" fill="${n.n(f) ? INK[n.end] : "var(--well)"}" stroke="${INK[n.end]}" stroke-width="3"/>`
      : (live ? `<circle cx="${p.x}" cy="${p.y}" r="${R + 6}" fill="none" stroke="${tone}" stroke-width="2"/>` : "") +
        `<circle cx="${p.x}" cy="${p.y}" r="${R}" fill="${live ? tone : "var(--well)"}" stroke="${live ? tone : "var(--fg)"}" stroke-width="3"/>`;
    const low = n.y > 0.6, mid = n.id === "merged";
    const tx = mid ? p.x : p.x + (low ? 18 : 16), anchor = mid ? "middle" : "start";
    const ny = low ? p.y - 2 : mid ? p.y - 20 : p.y - 16, cy = low ? p.y + 16 : mid ? p.y + 30 : p.y + 24;
    out += `<g tabindex="0"><title>${esc(n.name + ": " + n.tip)}</title><rect x="${mid ? p.x - 32 : p.x - 18}" y="${p.y - 34}" width="${mid ? 64 : 118}" height="72" fill="transparent"/>${mark}
      <text class="nm" x="${tx}" y="${ny}" text-anchor="${anchor}">${esc(n.name.toUpperCase())}</text>
      <text class="cnt" x="${tx}" y="${cy}" text-anchor="${anchor}">${esc(n.n(f))} ${esc(n.unit)}</text></g>`;
  }
  return out;
}

/** Edges whose count grew since `before`: a dot runs along each. */
export function grownEdges(before, after) {
  if (!before) return [];
  return EDGES.filter(e => e.n(after) > e.n(before)).map(e => e.id);
}

// ---------- step-line charts ----------
export function chartSvg({ series, lo, hi, fmt, W, length, now, view, tz }) {
  const H = 190, m = { l: 50, r: series.length > 1 ? 92 : 60, t: 12, b: 24 };
  const x = t => m.l + (Math.min(Math.max(t, 0), length) / length) * (W - m.l - m.r);
  const y = v => m.t + (1 - (v - lo) / (hi - lo || 1)) * (H - m.t - m.b);
  let out = "";
  for (let i = 0; i <= 3; i++) {
    const v = lo + ((hi - lo) * i) / 3, yy = y(v);
    out += `<line x1="${m.l}" x2="${W - m.r}" y1="${yy}" y2="${yy}" stroke="var(--line)"/><text x="${m.l - 6}" y="${yy + 4}" text-anchor="end">${esc(fmt(v))}</text>`;
  }
  const marks = (W - m.l - m.r) > 220 ? [0, 1 / 3, 2 / 3, 1] : [0, 1];
  for (const k of marks) out += `<text x="${x(k * length)}" y="${H - 6}" text-anchor="middle">${esc(clockOf(view, tz, k * length))}</text>`;
  const ends = [];
  for (const s of series) {
    const pts = s.pts.filter(p => p[s.key] != null);
    if (!pts.length) continue;
    let d = `M${x(pts[0].t)} ${y(pts[0][s.key])}`;
    for (const p of pts.slice(1)) d += ` H${x(p.t)} V${y(p[s.key])}`;
    d += ` H${x(Math.max(now, pts[pts.length - 1].t))}`;
    out += `<path d="${d}" fill="none" stroke="${s.color}" stroke-width="2" stroke-linejoin="round"/>`;
    ends.push({ y: y(pts[pts.length - 1][s.key]), text: (s.name ? s.name + " " : "") + fmt(pts[pts.length - 1][s.key]) });
  }
  ends.sort((a, b) => a.y - b.y);
  for (let i = 1; i < ends.length; i++) if (ends[i].y - ends[i - 1].y < 14) ends[i].y = ends[i - 1].y + 14;
  for (const e of ends) out += `<text class="end" x="${x(now) + 6}" y="${e.y + 4}">${esc(e.text)}</text>`;
  out += `<line class="hair" x1="0" x2="0" y1="${m.t}" y2="${H - m.b}" stroke="var(--muted)" visibility="hidden"/>`;
  return { svg: out, m, x, H };
}

/** The value of a step series at minute t. */
export function valueAt(pts, key, t) {
  let v;
  for (const p of pts) {
    if (p.t <= t) v = p[key];
    else break;
  }
  return v;
}

/** A pull request description for the original project, from the merged fixes. */
export function upstreamDraft(view) {
  const merged = view.items.filter(i => i.state === "merged");
  const fixes = merged.filter(i => i.lane !== "coverage"), tests = merged.filter(i => i.lane === "coverage");
  if (!merged.length) return "";
  return [
    "Fix SonarQube issues: " + [...new Set(fixes.map(i => i.rule))].join(", "),
    "",
    `This pull request removes ${fixes.length} SonarQube issue${fixes.length === 1 ? "" : "s"} (about ${view.figures.debtRemoved} minutes of tech debt by SonarQube's estimate)${tests.length ? " and adds tests for " + tests.map(i => fileName(i.file)).join(", ") : ""}. Each change is small, keeps behaviour the same, and passed the existing tests and the SonarQube quality gate on our fork.`,
    "",
    "| Rule | File | Change | Gate |",
    "| --- | --- | --- | --- |",
    ...fixes.map(i => `| ${i.rule} | ${i.file}${i.line ? ":" + i.line : ""} | ${i.msg} | passed${i.pr ? ` (#${i.pr} on the fork)` : ""} |`),
    ...tests.map(i => `| coverage | ${i.file} | new tests only | passed${i.pr ? ` (#${i.pr} on the fork)` : ""} |`),
    "",
    "Made by Night Freight: Omega agents chose the issues, Tirion wrote the changes, SonarQube checked every one. A person reviewed this description before opening it.",
  ].join("\n");
}
