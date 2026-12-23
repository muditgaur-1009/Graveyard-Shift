// Wiring only: fetch, the live stream, clicks, tabs and the dialog. The logic
// lives in view.js (shared with the server) and render.js. Written by Claude.
import { buildView } from "./view.js";
import * as R from "./render.js";

const $ = s => document.querySelector(s);
const TABS = [["home", "Home"], ["crew", "Crew & flow"], ["sonar", "SonarQube"], ["issues", "Issues"], ["log", "Log"], ["morning", "Morning"], ["nights", "Nights"]];

let data = null;          // DashboardData from /api/data (or a past night in replay)
let view = null;          // the last View drawn
let mode = "live";        // "live" | "replay"
let replay = null;        // { id, data, t, speed, timer }
let tab = "home";
let filter = "ALL", query = "", stateFilter = "all", rawView = false, follow = true;
let notifyOn = false, prevFlow = null, prevPhase = null, prevNeeds = 0;
let formOpen = false;     // the person pressed "Start a new night"
const prevFigs = {};
let lastCheck = null;     // { forkUrl, repo }

const tz = () => data?.settings?.timeZone || "Asia/Kolkata";
const toast = text => {
  const el = $("#toast");
  el.textContent = text;
  el.style.display = "block";
  clearTimeout(toast.t);
  toast.t = setTimeout(() => (el.style.display = "none"), 4000);
};
const notify = (title, body) => {
  if (!notifyOn) return;
  try {
    if ("Notification" in window && Notification.permission === "granted") new Notification(title, { body });
    else toast(`${title}: ${body}`);
  } catch {
    toast(`${title}: ${body}`);
  }
};

async function api(path, body) {
  const res = await fetch(path, body === undefined ? {} : { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const out = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(out.error || `The server answered ${res.status}.`);
  return out;
}

// ---------- tabs ----------
$("#tabs").innerHTML = TABS.map(([id, name]) => `<button role="tab" id="tab-${id}" data-tab="${id}" aria-controls="panel-${id}" aria-selected="false" tabindex="-1">${name}<span class="badge" id="badge-${id}"></span></button>`).join("");
for (const el of document.querySelectorAll("[data-panel]")) el.id = "panel-" + el.dataset.panel;
function switchTab(id, focus) {
  if (id === "flow") id = "crew";
  if (!TABS.some(t => t[0] === id)) id = "home";
  tab = id;
  for (const b of $("#tabs").children) {
    const on = b.dataset.tab === id;
    b.setAttribute("aria-selected", on);
    b.tabIndex = on ? 0 : -1;
    if (on && focus) b.focus();
  }
  for (const p of document.querySelectorAll("[data-panel]")) p.hidden = p.dataset.panel !== id;
  history.replaceState(null, "", "#/" + id);
  draw();
  window.scrollTo(0, 0);
}
$("#tabs").onclick = ev => { const b = ev.target.closest("[data-tab]"); if (b) switchTab(b.dataset.tab); };
$("#tabs").onkeydown = ev => {
  if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(ev.key)) return;
  const i = TABS.findIndex(t => t[0] === tab), n = TABS.length;
  const j = ev.key === "Home" ? 0 : ev.key === "End" ? n - 1 : (i + (ev.key === "ArrowRight" ? 1 : -1) + n) % n;
  ev.preventDefault();
  switchTab(TABS[j][0], true);
};
document.addEventListener("click", ev => { const g = ev.target.closest("[data-go]"); if (g) switchTab(g.dataset.go); });
const badge = (id, text, cls = "") => { const b = $("#badge-" + id); b.textContent = text; b.className = "badge " + cls; };

// ---------- setup: check, preview, start ----------
function setSteps(n) { [...$("#stepsBar").children].forEach((s, i) => (s.className = i < n - 1 ? "done" : i === n - 1 ? "on" : "")); }
function showStage(n) {
  $("#stage1").hidden = n !== 1;
  $("#stage2").hidden = n !== 2;
  $("#stage3").hidden = n !== 3;
  setSteps(n === 3 ? 4 : n);
}
$("#checks").innerHTML = R.checksHtml([
  { label: "It is a GitHub repository link", status: "todo" },
  { label: "It is a fork, not the original project (the crew never works on someone else's repo)", status: "todo" },
  { label: "The crew's GitHub token can push to it", status: "todo" },
  { label: "SonarQube Cloud has a project for it", status: "todo" },
  { label: "Ollama, the model and Tirion answer", status: "todo" },
]);
$("#sampleBtn").onclick = () => { $("#forkUrl").value = "https://github.com/" + data.settings.repo; $("#forkUrl").focus(); };

async function runPreview() {
  const forkUrl = $("#forkUrl").value.trim();
  $("#err").textContent = "";
  $("#checkBtn").disabled = true;
  $("#checkBtn").textContent = "Checking…";
  try {
    const out = await api("/api/preview", { forkUrl });
    $("#checks").innerHTML = R.checksHtml(out.check.checks);
    if (!out.check.ok) { $("#err").textContent = out.check.message; return; }
    lastCheck = { forkUrl, repo: out.check.repo };
    const p = R.previewHtml(out.preview);
    $("#est").innerHTML = p.est;
    $("#rules").innerHTML = p.rules;
    $("#reportList").innerHTML = p.report;
    $("#reportSum").textContent = p.reportSummary;
    showStage(2);
  } catch (error) {
    $("#err").textContent = error.message;
  } finally {
    $("#checkBtn").disabled = false;
    $("#checkBtn").textContent = "Check and preview";
  }
}
$("#setup").onsubmit = ev => { ev.preventDefault(); void runPreview(); };
$("#backBtn").onclick = () => showStage(1);
$("#rules").onchange = async ev => {
  const rule = ev.target.dataset.rule;
  if (!rule) return;
  try {
    await api("/api/policy", { rule, enabled: ev.target.checked });
    toast(`${rule} ${ev.target.checked ? "is back on" : "is off"} for tonight (policy.yaml).`);
    await runPreview();
  } catch (error) {
    ev.target.checked = !ev.target.checked;
    toast(error.message);
  }
};
$("#startBtn").onclick = async () => {
  $("#startBtn").disabled = true;
  try {
    const out = await api("/api/start", { forkUrl: lastCheck?.forkUrl ?? $("#forkUrl").value });
    if (!out.ok) { toast(out.message); return; }
    formOpen = false;
    toast("Handed to the crew. It starts as soon as it reads state/target.json.");
    await refresh();
  } catch (error) {
    toast(error.message);
  } finally {
    $("#startBtn").disabled = false;
  }
};

// ---------- stop, resume, new night ----------
let armTimer;
$("#stopBtn").onclick = async () => {
  const b = $("#stopBtn");
  if (!b.classList.contains("armed")) {
    b.classList.add("armed");
    b.textContent = "Press again to stop";
    clearTimeout(armTimer);
    armTimer = setTimeout(() => { b.classList.remove("armed"); b.textContent = "Stop"; }, 4000);
    return;
  }
  clearTimeout(armTimer);
  b.classList.remove("armed");
  b.textContent = "Stop";
  try { await api("/api/stop", {}); toast("Stop sent. The current step finishes writing, then the crew waits."); } catch (e) { toast(e.message); }
  await refresh();
};
$("#resumeBtn").onclick = async () => {
  try { await api("/api/resume", {}); toast("Resume sent. The crew carries on from its last checkpoint."); } catch (e) { toast(e.message); }
  await refresh();
};
$("#newBtn").onclick = () => {
  formOpen = true;
  $("#forkUrl").value = view?.fork ? "https://github.com/" + view.fork : "";
  showStage(1);
  draw();
};

// ---------- log, filters, items, dialog ----------
const FILTERS = [["all", "All"], ["active", "In progress"], ["merged", "Merged"], ["needs_you", "Needs you"], ["rejected", "Skipped"]];
$("#stateFilter").innerHTML = FILTERS.map(([k, n]) => `<button class="small" data-s="${k}" aria-pressed="${k === "all"}">${n}</button>`).join("");
$("#stateFilter").onclick = ev => {
  const b = ev.target.closest("button"); if (!b) return;
  stateFilter = b.dataset.s;
  for (const x of $("#stateFilter").children) x.setAttribute("aria-pressed", x === b);
  draw();
};
const AG = [["ALL", "All"], ["NIGHT", "Night Manager"], ["SCOUT", "Scout"], ["TRIAGE", "Triage"], ["FIXER", "Fixer"], ["REVIEWER", "Reviewer"], ["GATE", "Gatekeeper"], ["REPORTER", "Reporter"]];
$("#filters").innerHTML = AG.map(([id, n]) => `<button class="small" data-f="${id}" aria-pressed="${id === "ALL"}">${n}</button>`).join("");
$("#filters").onclick = ev => {
  const b = ev.target.closest("button"); if (!b) return;
  filter = b.dataset.f;
  for (const x of $("#filters").children) x.setAttribute("aria-pressed", x === b);
  drawLog();
};
$("#viewPlain").onclick = () => { rawView = false; $("#viewPlain").setAttribute("aria-pressed", true); $("#viewRaw").setAttribute("aria-pressed", false); drawLog(); };
$("#viewRaw").onclick = () => { rawView = true; $("#viewRaw").setAttribute("aria-pressed", true); $("#viewPlain").setAttribute("aria-pressed", false); drawLog(); };
$("#follow").onclick = () => { follow = !follow; $("#follow").setAttribute("aria-pressed", follow); drawLog(); };
$("#logSearch").oninput = ev => { query = ev.target.value.trim().toLowerCase(); drawLog(); };
$("#download").onclick = () => {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([view.feed.map(l => l.raw).join("\n") + "\n"], { type: "text/plain" }));
  a.download = `${view.runId || "night"}.log`;
  a.click();
  URL.revokeObjectURL(a.href);
};

function openItem(id) {
  const it = view?.items.find(i => i.id === id); if (!it) return;
  $("#dTitle").textContent = it.lane === "coverage" ? "Tests for " + R.fileName(it.file) : `${it.rule}: ${it.msg}`;
  $("#dMsg").textContent = `${it.file}${it.line ? ", line " + it.line : ""}`;
  const facts = [
    ["State", it.state], ["Tries", it.tries], ["Rule", it.rule || "coverage lane"],
    ["Debt", it.effortMin ? it.effortMin + " min, by SonarQube" : "not counted"],
    ["Pull request", it.pr ? "#" + it.pr + " on your fork" : "none"],
    ["Tirion sessions", it.sessions.join(", ") || "none"],
    ["Why it ended here", it.reason || (it.state === "merged" ? "SonarQube passed the pull request." : "Still in progress.")],
  ];
  $("#dFacts").innerHTML = facts.map(([k, v]) => `<dt>${R.esc(k)}</dt><dd>${R.esc(v)}</dd>`).join("");
  $("#dHist").innerHTML = it.hist.map(h => `<li><span class="muted">${R.esc(R.clockOf(view, tz(), h.t))}</span><span>${R.esc(h.say)}</span></li>`).join("") || '<li><span></span><span class="muted">Waiting in the queue.</span></li>';
  $("#dCli").textContent = `nf item ${it.id}`;
  $("#drawer").showModal();
}
for (const sel of ["#items", "#board"]) {
  $(sel).onclick = ev => { const r = ev.target.closest("tr[data-id]"); if (r) openItem(r.dataset.id); };
  $(sel).onkeydown = ev => { if (ev.key === "Enter") { const r = ev.target.closest("tr[data-id]"); if (r) openItem(r.dataset.id); } };
}
$("#dClose").onclick = () => $("#drawer").close();

$("#notify").onclick = async () => {
  notifyOn = !notifyOn;
  if (notifyOn && "Notification" in window && Notification.permission === "default") { try { await Notification.requestPermission(); } catch { /* refused */ } }
  if (notifyOn && "Notification" in window && Notification.permission === "denied") toast("The browser blocked notifications; you will get messages on this page instead.");
  $("#notify").setAttribute("aria-pressed", notifyOn);
  toast(notifyOn ? "You will be told when an issue needs you and when the night ends." : "Notifications off.");
};

// ---------- drawing ----------
function drawLog() {
  if (!view) return;
  const box = $("#log");
  const lines = view.feed.filter(l => (filter === "ALL" || l.agent === filter) && (!query || (l.say + " " + l.raw).toLowerCase().includes(query)));
  box.innerHTML = lines.map(l => R.lineHtml(l, view, tz(), rawView)).join("") || '<div class="line muted">Nothing logged yet.</div>';
  if (follow) box.scrollTop = box.scrollHeight;
}

function pulse(id) {
  if (matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  const path = document.getElementById("e-" + id); if (!path) return;
  const len = path.getTotalLength(), dot = document.createElementNS("http://www.w3.org/2000/svg", "circle");
  dot.setAttribute("r", 6); dot.setAttribute("fill", "var(--fg)"); dot.setAttribute("stroke", "var(--well)"); dot.setAttribute("stroke-width", 2);
  path.parentNode.appendChild(dot);
  const t0 = performance.now(), dur = 700;
  const step = now => {
    const k = Math.min(1, (now - t0) / dur), pt = path.getPointAtLength(k * len);
    dot.setAttribute("cx", pt.x); dot.setAttribute("cy", pt.y);
    if (k < 1 && dot.isConnected) requestAnimationFrame(step); else dot.remove();
  };
  requestAnimationFrame(step);
}

function drawChart(box, series, lo, hi, fmt) {
  const svg = box.querySelector("svg"), tip = box.querySelector(".tip");
  const W = svg.clientWidth || 300;
  const c = R.chartSvg({ series, lo, hi, fmt, W, length: view.length, now: Math.min(view.t, view.length), view, tz: tz() });
  svg.innerHTML = c.svg;
  svg.onpointermove = ev => {
    const r = svg.getBoundingClientRect(), px = ev.clientX - r.left;
    const t = Math.max(0, Math.min(view.t, ((px - c.m.l) / (W - c.m.l - c.m.r)) * view.length));
    const hair = svg.querySelector(".hair");
    hair.setAttribute("x1", c.x(t)); hair.setAttribute("x2", c.x(t)); hair.setAttribute("visibility", "visible");
    tip.textContent = "";
    const head = document.createElement("b"); head.textContent = R.clockOf(view, tz(), t); tip.appendChild(head);
    for (const s of series) {
      const v = R.valueAt(s.pts, s.key, t); if (v == null) continue;
      const d = document.createElement("div"); d.textContent = `${s.name || s.label}: ${fmt(v)}`; tip.appendChild(d);
    }
    tip.style.display = "block";
    tip.style.left = Math.min(px + 12, r.width - tip.offsetWidth - 4) + "px";
    tip.style.top = "40px";
  };
  svg.onpointerleave = () => { tip.style.display = "none"; const h = svg.querySelector(".hair"); if (h) h.setAttribute("visibility", "hidden"); };
}

function drawCharts() {
  const top = Math.max(4, ...view.outHist.map(o => Math.max(o.merged, o.skipped, o.needs)));
  drawChart($("#cOut"), [
    { name: "Merged", key: "merged", pts: view.outHist, color: "var(--s1)" },
    { name: "Skipped", key: "skipped", pts: view.outHist, color: "var(--s2)" },
    { name: "Needs you", key: "needs", pts: view.outHist, color: "var(--s3)" },
  ], 0, Math.ceil(top / 3) * 3, v => String(Math.round(v)));
  const opens = view.sonarHist.map(p => p.open).filter(v => v != null);
  const oHi = opens.length ? Math.ceil((Math.max(...opens) + 3) / 5) * 5 : 40;
  const oLo = opens.length ? Math.max(0, Math.floor((Math.min(...opens) - 3) / 5) * 5) : 0;
  drawChart($("#cOpen"), [{ label: "Open issues", key: "open", pts: view.sonarHist, color: "var(--s1)" }], oLo, Math.max(oHi, oLo + 5), v => String(Math.round(v)));
  const dHi = Math.max(30, Math.ceil(((view.figures.debtRemoved || 0) + 5) / 15) * 15);
  drawChart($("#cDebt"), [{ label: "Debt removed", key: "debt", pts: view.sonarHist, color: "var(--s1)" }], 0, dHi, v => Math.round(v) + " min");
  const rows = [];
  for (const o of view.outHist) rows.push({ t: o.t, merged: o.merged, skipped: o.skipped, needs: o.needs });
  for (const s of view.sonarHist) rows.push({ t: s.t, open: s.open, cov: s.cov, debt: s.debt });
  rows.sort((a, b) => a.t - b.t);
  $("#numTable").innerHTML = rows.map(n => `<tr><td class="mono">${R.esc(R.clockOf(view, tz(), n.t))}</td><td class="num">${R.esc(n.merged ?? "")}</td><td class="num">${R.esc(n.skipped ?? "")}</td><td class="num">${R.esc(n.needs ?? "")}</td><td class="num">${R.esc(n.open ?? "")}</td><td class="num">${n.cov == null ? "" : R.esc(Number(n.cov).toFixed(1)) + "%"}</td><td class="num">${n.debt == null ? "" : R.esc(n.debt) + " min"}</td></tr>`).join("");
}

function drawSync() {
  const box = $("#sync");
  const s = view.sync;
  if (!s) { box.innerHTML = '<span class="muted">Not synced with SonarQube yet. The dashboard asks every 5 minutes.</span>'; return; }
  const parts = [
    ["muted", `Last synced at ${R.clockOf(view, tz(), s.last)}${s.retrying ? ", retrying" : ""}`],
    [s.gate === "OK" ? "gate" : "", s.gate === "OK" ? "✓ Quality gate on main: passed" : `Quality gate on main: ${s.gate === "NONE" ? "no result yet" : s.gate.toLowerCase()}`],
    ["", `Pull request gates: ${s.prPassed} passed, ${s.prFailed} failed`],
    ["", `Open issues ${s.firstOpen ?? "?"} → ${s.lastOpen ?? "?"}${s.lastCov != null ? ` · coverage ${Number(s.firstCov).toFixed(1)}% → ${Number(s.lastCov).toFixed(1)}%` : " · no coverage data in SonarQube"}`],
  ];
  box.textContent = "";
  for (const [cls, text] of parts) { const sp = document.createElement("span"); if (cls) sp.className = cls; sp.textContent = text; box.appendChild(sp); }
}

const PHASE_PILL = { idle: ["", "Ready"], requested: ["stop", "Waiting for the crew"], running: ["running", "Running"], stopped: ["stop", "Stopped by you"], down: ["down", "Crew down, restarting"], finished: ["done", "Night finished"] };

function drawControl() {
  const v = view;
  const live = mode === "live";
  const [pillCls, pillText] = PHASE_PILL[v.phase];
  $("#pill").className = "pill " + pillCls;
  $("#pillText").textContent = mode === "replay" ? `Replay of ${replay.id}` : pillText;
  $("#clock").textContent = v.startMs == null ? "--:--" : R.clockOf(v, tz(), v.t);
  const started = v.phase !== "idle";
  const showLive = started && !formOpen;
  $("#hero").classList.toggle("live", showLive);
  $("#figs").hidden = !showLive;
  $("#homeNow").hidden = !showLive;
  if (showLive) showStage(3);
  else if ($("#stage3").hidden === false) showStage(1);
  if (!showLive) return;
  $("#forkName").textContent = v.fork || "your fork";
  $("#forkLink").href = "https://github.com/" + (v.fork || "").split("/").map(encodeURIComponent).join("/");
  $("#ctlDot").className = "dot " + ({ running: "run", stopped: "stop", down: "down", finished: "done", requested: "stop" }[v.phase] ?? "");
  const left = Math.max(0, v.figures.timeLeft);
  $("#ctlState").textContent = {
    requested: "The fork is handed over (state/target.json). The night starts when the crew picks it up: docker compose up -d crew.",
    running: `Working since ${R.clockOf(v, tz(), 0)} · ${Math.floor(left / 60)}h ${String(left % 60).padStart(2, "0")}m left`,
    stopped: `Stopped by you. ${Math.floor(left / 60)}h ${String(left % 60).padStart(2, "0")}m left in the night.`,
    down: "The crew stopped answering. Docker restarts it by itself.",
    finished: `Finished. ${v.figures.merged} merged, ${v.figures.debtRemoved} min of tech debt removed.`,
  }[v.phase] ?? "";
  $("#progBar").style.transform = `scaleX(${Math.min(1, v.t / v.length)})`;
  $("#ticks").innerHTML = [0, 1 / 3, 2 / 3, 1].map(k => `<span>${R.esc(R.clockOf(v, tz(), k * v.length))}</span>`).join("");
  $("#stopBtn").hidden = !live || !["running", "down"].includes(v.phase);
  $("#resumeBtn").hidden = !live || v.phase !== "stopped";
  $("#newBtn").hidden = !live || v.phase !== "finished";
  $("#ctlNote").textContent = v.phase === "finished" ? "The night is over. Its log stays in runs/, and the Morning tab has the report."
    : v.humanInputs ? `This night has ${v.humanInputs} human input${v.humanInputs === 1 ? "" : "s"}, logged with the time. A night with human inputs does not count as unattended for the hackathon.`
    : "Stop lets the current step finish writing, then waits. Resume continues from the last checkpoint, so nothing is done twice. Each press is logged as a human input.";
  $("#banner").classList.toggle("show", Boolean(v.banner));
  if (v.banner) $("#banner").textContent = `Restarted at ${R.clockOf(v, tz(), v.banner.t)}. ${v.banner.say}`;
}

function drawMorning() {
  const done = view.phase === "finished";
  $("#mEmpty").hidden = done;
  $("#mFull").hidden = !done;
  if (!done) return;
  const s = view.sync;
  $("#mDebt").textContent = view.figures.debtRemoved + " min";
  $("#mLine").textContent = `${view.figures.merged} change${view.figures.merged === 1 ? "" : "s"} merged, each passed by SonarQube.${s ? ` Open issues ${s.firstOpen ?? "?"} → ${s.lastOpen ?? "?"}.` : ""} ${view.restarts} restart${view.restarts === 1 ? "" : "s"} survived.`;
  const needs = view.items.filter(i => i.state === "needs_you");
  $("#mNeeds").textContent = needs.length ? needs.map(i => `${i.rule} in ${R.fileName(i.file)}${i.reason ? ": " + i.reason : ""}`).join(" · ") : "nothing.";
  if (!$("#mPR").dataset.fromFile) $("#mPR").value = R.upstreamDraft(view);
  const [owner, repo] = (view.fork || "you/repo").split("/");
  $("#mCompare").href = `https://github.com/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/compare`;
}

function draw() {
  if (!data) return;
  const at = mode === "replay" ? replay.data.startMs + replay.t * 60000 : Date.now();
  view = buildView(mode === "replay" ? replay.data : data, at);
  if (mode === "replay") view.fork = replay.data.target?.repo || view.fork;
  drawControl();
  $("#figs").innerHTML = R.figuresHtml(view, prevFigs);
  $("#board").innerHTML = R.boardHtml(view, tz());
  $("#nowFeed").innerHTML = view.feed.slice(-7).map(l => R.lineHtml(l, view, tz(), false)).join("") || '<div class="line muted">Nothing yet.</div>';
  if (view.current) {
    const it = view.current;
    const where = it.lane === "coverage" ? "Coverage for " + it.file : `${it.rule} in ${it.file}${it.line ? ":" + it.line : ""}`;
    $("#nowCur").textContent = `${where} · ${it.msg}`;
    $("#nowPipe").innerHTML = R.pipeHtml(it);
    $("#curTitle").textContent = "Current issue: " + (it.lane === "coverage" ? "coverage for " + R.fileName(it.file) : `${it.rule} in ${R.fileName(it.file)}`);
    $("#curMsg").textContent = it.msg + (it.line ? ` (line ${it.line})` : "");
    $("#pipe").innerHTML = R.pipeHtml(it);
    const last = it.hist[it.hist.length - 1];
    $("#why").hidden = !last;
    if (last) $("#why").textContent = "Why: " + last.say;
  } else {
    $("#nowCur").textContent = view.phase === "requested" ? "Waiting for the crew to pick up the fork." : "Waiting for the Scout to ask SonarQube what is open.";
    $("#nowPipe").innerHTML = "";
  }
  $("#agents").innerHTML = R.agentsHtml(view, tz());
  if (tab === "crew") {
    const svg = $("#flow");
    svg.innerHTML = R.flowSvg(view, svg.clientWidth || 800);
    for (const id of R.grownEdges(prevFlow, view.flow)) pulse(id);
  }
  prevFlow = view.flow;
  if (tab === "sonar") { drawSync(); drawCharts(); }
  if (tab === "issues") $("#items").innerHTML = R.itemsHtml(view, stateFilter);
  if (tab === "log") drawLog();
  drawMorning();
  const needs = view.figures.needs;
  badge("issues", needs ? String(needs) : view.items.length ? String(view.items.length) : "", needs ? "alert" : "");
  badge("log", view.feed.length ? String(view.feed.length) : "");
  badge("morning", view.phase === "finished" ? "✓" : "", "good");
  badge("crew", view.phase === "running" ? "●" : "", "good");
  if (mode === "live") {
    if (needs > prevNeeds) notify("An issue needs you", view.items.filter(i => i.state === "needs_you").at(-1)?.reason || "See the Issues tab.");
    if (prevPhase && prevPhase !== "finished" && view.phase === "finished") notify("The night is over", `${view.figures.merged} merged, ${view.figures.debtRemoved} minutes of tech debt removed.`);
    prevNeeds = needs;
    prevPhase = view.phase;
  }
}

// ---------- live data ----------
let refreshing = null;
async function refresh() {
  if (refreshing) return refreshing;
  refreshing = (async () => {
    try {
      data = await api("/api/data");
      $("#sampleBtn").hidden = !data.settings.repo;
      if (data.settings.repo) $("#sampleBtn").textContent = `Use my fork (${data.settings.repo})`;
      if (mode === "live") draw();
    } catch (error) {
      toast("Could not read the night: " + error.message);
    } finally {
      refreshing = null;
    }
  })();
  return refreshing;
}
let soon;
const refreshSoon = () => { clearTimeout(soon); soon = setTimeout(() => void refresh(), 400); };
const stream = new EventSource("/api/stream");
stream.addEventListener("line", refreshSoon);
stream.addEventListener("change", refreshSoon);
setInterval(() => { if (mode === "live") draw(); }, 15000);

// ---------- past nights and replay ----------
async function loadNights() {
  try {
    const nights = await api("/api/nights");
    $("#nightList").innerHTML = R.nightsHtml(nights);
  } catch {
    $("#nightList").innerHTML = '<p class="muted">Could not list the nights.</p>';
  }
}
$("#nightList").onclick = ev => { const b = ev.target.closest("button[data-night]"); if (b) void startReplay(b.dataset.night); };
$("#mReplay").onclick = () => { if (view?.runId) void startReplay(view.runId); };
$("#mReport").onclick = () => toast("The Morning Report is in runs/<night>/morning-report.html, written by the Reporter.");
$("#mCopy").onclick = async () => {
  try { await navigator.clipboard.writeText($("#mPR").value); toast("Copied the pull request description."); }
  catch { $("#mPR").select(); toast("Select all and copy: the browser blocked the clipboard."); }
};
async function startReplay(id) {
  try {
    const d = await api(`/api/nights/${encodeURIComponent(id)}/data`);
    const first = d.events.find(e => e.kind === "RUN START") ?? d.events[0];
    if (!first) { toast("That night has no events to replay."); return; }
    d.startMs = Date.parse(d.run?.start ?? first.ts);
    clearInterval(replay?.timer);
    replay = { id, data: d, t: 0, speed: 15 };
    mode = "replay";
    $("#replayBar").hidden = false;
    $("#footNote").hidden = true;
    $("#replayNote").textContent = `Replaying ${id}: one second is ${replay.speed} minutes of the night`;
    for (const x of document.querySelectorAll(".spd")) x.setAttribute("aria-pressed", Number(x.dataset.s) === replay.speed);
    replay.timer = setInterval(() => {
      replay.t += replay.speed / 4;
      const end = buildView(d, Number.MAX_SAFE_INTEGER).length;
      if (replay.t >= end + 1) { clearInterval(replay.timer); toast("Replay finished."); }
      draw();
    }, 250);
    switchTab("home");
  } catch (error) {
    toast(error.message);
  }
}
for (const b of document.querySelectorAll(".spd")) b.onclick = () => {
  if (!replay) return;
  replay.speed = Number(b.dataset.s);
  for (const x of document.querySelectorAll(".spd")) x.setAttribute("aria-pressed", x === b);
  $("#replayNote").textContent = `Replaying ${replay.id}: one second is ${replay.speed} minutes of the night`;
};
$("#liveBtn").onclick = () => {
  clearInterval(replay?.timer);
  replay = null;
  mode = "live";
  $("#replayBar").hidden = true;
  $("#footNote").hidden = false;
  draw();
};

new ResizeObserver(() => { if (view && tab === "crew") $("#flow").innerHTML = R.flowSvg(view, $("#flow").clientWidth || 800); }).observe($("#flow"));
new ResizeObserver(() => { if (view && tab === "sonar") drawCharts(); }).observe($("#cOut"));

await refresh();
await loadNights();
switchTab((location.hash.match(/^#\/(\w+)/) || [])[1] || "home");
