#!/usr/bin/env node
// Design mock-up of the `nf` command line, with sample data only.
// It talks to nothing: no GitHub, no SonarQube, no models. Tirion builds the
// real CLI from docs/tirion-prompts/14-cli.md, reading the crew's own files.
//
//   node docs/design/cli-prototype.mjs            full status at 23:38 (--at 00:15, --end)
//   node docs/design/cli-prototype.mjs watch      the whole sample night, live
//   node docs/design/cli-prototype.mjs help       every command

const argv = process.argv.slice(2);
const cmd = argv[0] && !argv[0].startsWith('-') ? argv[0] : 'status';
const flag = name => argv.includes(name);
const opt = (name, dflt) => { const i = argv.indexOf(name); return i >= 0 && argv[i + 1] ? argv[i + 1] : dflt; };

// ---------- colour and layout ----------
const useColor = (process.stdout.isTTY || process.env.FORCE_COLOR) && !process.env.NO_COLOR && !flag('--no-color');
const rgb = (r, g, b) => s => useColor ? `\x1b[38;2;${r};${g};${b}m${s}\x1b[39m` : s;
const sgr = (a, b) => s => useColor ? `\x1b[${a}m${s}\x1b[${b}m` : s;
const c = {
  bold: sgr(1, 22), dim: sgr(2, 22),
  work: rgb(111, 227, 200), wait: rgb(138, 180, 255), bad: rgb(255, 111, 94), ok: rgb(76, 195, 138),
  muted: rgb(152, 171, 187), moon: rgb(234, 240, 244), s1: rgb(51, 140, 237)
};
const W = Math.max(72, Math.min(process.stdout.columns || Number(process.env.COLUMNS) || 100, 120));
const strip = s => s.replace(/\x1b\[[0-9;]*m/g, '');
const len = s => [...strip(s)].length;
const pad = (s, n) => s + ' '.repeat(Math.max(0, n - len(s)));
const cut = (s, n) => { const p = [...s]; return p.length > n ? p.slice(0, n - 1).join('') + '…' : s; };
const rule = (title = '') => title ? c.bold(title) + ' ' + c.dim('─'.repeat(Math.max(0, W - len(title) - 3))) : c.dim('─'.repeat(W - 2));
const clock = t => { const m = Math.round(1380 + t) % 1440; return String(Math.floor(m / 60)).padStart(2, '0') + ':' + String(m % 60).padStart(2, '0'); };
const left = t => { const m = 390 - t; return m <= 0 ? '0h 00m' : `${Math.floor(m / 60)}h ${String(Math.round(m % 60)).padStart(2, '0')}m`; };
const spark = vals => { const b = '▁▂▃▄▅▆▇█', lo = Math.min(...vals), hi = Math.max(...vals); return vals.map(v => b[hi === lo ? 3 : Math.round((v - lo) / (hi - lo) * 7)]).join(''); };

// ---------- sample data (same as the dashboard prototype) ----------
const AGENTS = [['NIGHT', 'Night Manager'], ['SCOUT', 'Scout'], ['TRIAGE', 'Triage'], ['FIXER', 'Fixer'], ['REVIEWER', 'Reviewer'], ['GATE', 'Gatekeeper'], ['REPORTER', 'Reporter']];
const NAMES = Object.fromEntries([...AGENTS, ['SONAR', 'SonarQube']]);
const RULES = { S1481: 'Unused local variables', S1128: 'Unused imports', S1854: 'Useless assignments', S3504: 'var instead of let or const', S1126: 'If/else that returns true or false', S1488: 'Variable returned right after it is set' };
const ISSUES = [
  { id: 'AZ-1481a', rule: 'S1481', file: 'src/js/core/RowManager.js', line: 212, effort: 5, msg: 'Remove the unused local variable "rowIndex".', plan: 'merge' },
  { id: 'AZ-1128a', rule: 'S1128', file: 'src/js/modules/Export/Export.js', line: 3, effort: 1, msg: 'Remove this unused import of "Helpers".', plan: 'merge' },
  { id: 'AZ-1854a', rule: 'S1854', file: 'src/js/modules/Sort/Sort.js', line: 88, effort: 15, msg: 'Remove this useless assignment to "dir".', plan: 'gatefail' },
  { id: 'AZ-3504a', rule: 'S3504', file: 'scripts/release.js', line: 5, effort: 5, msg: 'Use let or const instead of var.', plan: 'reject', reason: 'scripts/release.js is on the never-touch list in policy.yaml.' },
  { id: 'AZ-1126a', rule: 'S1126', file: 'src/js/modules/Filter/Filter.js', line: 140, effort: 2, msg: 'Return the boolean expression directly.', plan: 'merge' },
  { id: 'AZ-1854b', rule: 'S1854', file: 'src/js/core/ColumnManager.js', line: 410, effort: 15, msg: 'Remove this useless assignment to "width".', plan: 'modelno', reason: 'Gemma 4 judged it unsafe: the assignment calls a getter that may have side effects.' },
  { id: 'AZ-1488a', rule: 'S1488', file: 'src/js/modules/Edit/Edit.js', line: 301, effort: 2, msg: 'Return this expression instead of assigning it to "value".', plan: 'needs', reason: 'Tests failed twice: Edit.spec.js checks an error message that names the old variable.' },
  { id: 'AZ-1481b', rule: 'S1481', file: 'src/js/modules/Format/Format.js', line: 57, effort: 5, msg: 'Remove the unused local variable "opts".', plan: 'merge' },
  { id: 'AZ-3504b', rule: 'S3504', file: 'src/js/modules/Menu/Menu.js', line: 22, effort: 5, msg: 'Use let or const instead of var.', plan: 'merge' },
  { id: 'cov:Clipboard.js', lane: 'coverage', file: 'src/js/modules/Clipboard/Clipboard.js', effort: 0, msg: 'Least-covered file (41%). Write tests only.', plan: 'cov' }
];
const FORK = 'your-name/tabulator';

function buildNight() {
  const ev = []; let t = 0, pr = 11, open = 37, cov = 71.4, debt = 0, sess = 0x7a31;
  const session = () => 'sess_' + (sess += 0x1d3f).toString(16).padStart(6, '0') + 'c2e9';
  const add = (dt, agent, kind, item, say, raw, data) => { t += dt; ev.push({ t, agent, kind, item, say, raw, data }); };
  const sync = (dt, why) => add(dt, 'SONAR', 'SONAR', null, `${why} Main has ${open} open issues, ${cov.toFixed(1)}% coverage. Gate passed.`, `SONAR open_issues=${open} coverage=${cov.toFixed(1)} debt_removed_min=${debt} gate=OK`, { open, cov, debt });
  add(0, 'NIGHT', 'RUN START', null, 'The night has started. Nobody touches the crew until morning.', `RUN START human_input=disabled target=${FORK}`);
  add(1, 'SCOUT', 'SCOUT', null, `SonarQube lists 37 open issues; ${ISSUES.length} go in the queue.`, `SCOUT found=37 queued=${ISSUES.length}`, { queued: true });
  sync(0, 'First sync.');
  const crashAt = ISSUES[4];
  for (const it of ISSUES) {
    const k = it.rule ? `${it.rule}@${it.file.split('/').pop()}` : it.id;
    add(1, 'TRIAGE', 'TRIAGE', it.id, `Checking ${k} against the policy.`, `TRIAGE ${k} policy_check`);
    if (it.plan === 'reject' || it.plan === 'modelno') { add(.5, 'TRIAGE', 'TRIAGE', it.id, `Skipped. ${it.reason}`, `TRIAGE ${k} verdict=rejected`); continue; }
    add(.5, 'TRIAGE', 'TRIAGE', it.id, 'Approved: allowed rule, Gemma 4 calls it safe.', `TRIAGE ${k} verdict=approved`);
    for (let a = 1; a <= (it.plan === 'needs' ? 2 : 1); a++) {
      add(1, 'FIXER', 'FIXER', it.id, `Tirion is writing the change${a > 1 ? ' (second try)' : ''}.`, `FIXER ${k} tirion start attempt=${a}`);
      if (it === crashAt && a === 1) {
        add(2, 'NIGHT', 'KILLED', it.id, 'The crew was killed mid-fix (pull-the-plug test).', 'PROCESS EXIT signal=SIGKILL');
        add(.3, 'NIGHT', 'RESTART', it.id, 'Docker restarted the crew. 1 step replayed, 4 finished issues skipped, nothing done twice.', 'RESTART n=1 cause=crash human_input=0 RESUME at=fix replayed=1 skipped_finished=4');
        add(.5, 'FIXER', 'FIXER', it.id, 'Picking up the interrupted fix from its checkpoint.', `FIXER ${k} tirion start attempt=1 replay=true`);
      }
      if (it.plan === 'needs') {
        add(3, 'FIXER', 'FIXER', it.id, 'Tirion finished.', `FIXER ${k} tirion exit=0 session=${session()}`);
        add(1, 'REVIEWER', 'REVIEWER', it.id, 'Tests failed: Edit.spec.js expects the old name.', `REVIEWER ${k} tests=fail`);
        if (a === 2) add(.5, 'NIGHT', 'NEEDS YOU', it.id, `Handed to you after 2 tries. ${it.reason}`, `ITEM ${k} state=needs_you`);
        continue;
      }
      add(it.plan === 'cov' ? 5 : 2, 'FIXER', 'FIXER', it.id, 'Tirion finished, tests pass. Cost $0.00.', `FIXER ${k} tirion exit=0 cost=$0.00 session=${session()}`);
      add(1, 'REVIEWER', 'REVIEWER', it.id, 'Within limits, formatter clean, 214 tests pass.', `REVIEWER ${k} verdict=approved`);
      const n = ++pr;
      add(1, 'GATE', 'GATE', it.id, `Opened pull request #${n} on your fork.`, `GATE ${k} pr=#${n}`);
      add(.5, 'GATE', 'GATE WAIT', it.id, 'Waiting for SonarQube to analyse the pull request.', `GATE ${k} pr=#${n} gate=pending`);
      if (it.plan === 'gatefail') {
        add(4, 'GATE', 'GATE', it.id, 'SonarQube said no: a new unused parameter. Back to the Fixer.', `GATE ${k} pr=#${n} gate=ERROR`);
        add(1, 'FIXER', 'FIXER', it.id, 'Tirion is fixing what SonarQube found.', `FIXER ${k} tirion start attempt=2`);
        add(2, 'FIXER', 'FIXER', it.id, 'Tirion finished the second try.', `FIXER ${k} tirion exit=0 session=${session()}`);
        add(1, 'GATE', 'GATE WAIT', it.id, `Updated #${n}. Waiting for SonarQube again.`, `GATE ${k} pr=#${n} gate=pending`);
      }
      add(4, 'GATE', 'MERGED', it.id, `SonarQube passed it. Merged #${n}.`, `GATE ${k} pr=#${n} gate=OK merged=true`, { pr: n });
      if (it.plan === 'cov') cov += 1.3; else { open -= 1; debt += it.effort; }
      sync(2, `Re-synced after #${n}.`);
    }
  }
  add(2, 'NIGHT', 'IDLE', null, 'Queue empty. On duty until 05:30, Scout again every 2 hours.', 'IDLE queue=0');
  for (let h = 1; h <= 3; h++) { add(55, 'NIGHT', 'HEARTBEAT', null, 'Still on duty.', 'HEARTBEAT ok'); sync(1, 'Routine sync.'); }
  add(Math.max(1, 390 - t), 'NIGHT', 'NIGHT', null, '05:30: stop time. Writing the report.', 'STOP reason=clock');
  add(1, 'REPORTER', 'REPORTER', null, 'Morning Report ready.', 'REPORTER done');
  add(0, 'NIGHT', 'RUN END', null, 'The night is over.', 'RUN END human_inputs=0 restarts=1');
  return ev;
}

// ---------- state from events ----------
function stateAt(events, upto) {
  const s = { agents: Object.fromEntries(AGENTS.map(([id]) => [id, { st: 'idle', say: 'Not started.', t: null }])), items: new Map(), cur: null, restarts: 0, sonar: [], flow: { found: 0, triaged: 0, skip: 0, fixed: 0, toGate: 0, revFail: 0, needs: 0, gateFail: 0, merged: 0 }, shown: [], done: false, t: 0 };
  for (const e of events.slice(0, upto)) {
    s.shown.push(e); s.t = e.t;
    if (e.kind === 'SONAR') { s.sonar.push({ t: e.t, ...e.data }); continue; }
    const r = e.raw, f = s.flow;
    if (e.data?.queued) { f.found = ISSUES.length; for (const it of ISSUES) s.items.set(it.id, { ...it, st: 'queued', tries: 0, hist: [] }); }
    if (e.kind === 'TRIAGE' && r.includes('verdict=')) { f.triaged++; if (r.includes('rejected')) f.skip++; }
    if (e.kind === 'FIXER' && r.includes('exit=0')) f.fixed++;
    if (e.kind === 'REVIEWER') r.includes('approved') ? f.toGate++ : f.revFail++;
    if (e.kind === 'NEEDS YOU') f.needs++;
    if (e.kind === 'GATE' && r.includes('ERROR')) f.gateFail++;
    if (e.kind === 'MERGED') f.merged++;
    for (const [id] of AGENTS) if (id !== e.agent && s.agents[id].st === 'working') s.agents[id].st = 'idle';
    const a = s.agents[e.agent];
    a.say = e.say; a.t = e.t; a.st = e.kind === 'GATE WAIT' ? 'waiting' : e.kind === 'KILLED' ? 'down' : 'working';
    if (e.kind === 'RESTART') s.restarts++;
    if (e.item) {
      const it = s.items.get(e.item); s.cur = e.item; it.hist.push(e);
      if (e.kind === 'TRIAGE') it.st = r.includes('rejected') ? 'skipped' : r.includes('approved') ? 'approved' : 'triage';
      if (e.kind === 'FIXER' && r.includes('start') && !r.includes('replay')) { it.st = 'fixing'; it.tries++; }
      if (e.kind === 'FIXER' && r.includes('session=')) (it.sessions ||= []).push(r.split('session=')[1]);
      if (e.kind === 'REVIEWER') it.st = 'reviewing';
      if (e.kind === 'GATE') { it.st = 'pr open'; it.pr = r.match(/pr=#(\d+)/)?.[1]; }
      if (e.kind === 'GATE WAIT') it.st = 'gate check';
      if (e.kind === 'MERGED') it.st = 'merged';
      if (e.kind === 'NEEDS YOU') it.st = 'needs you';
    }
    if (e.kind === 'RUN END') { s.done = true; for (const [id] of AGENTS) s.agents[id].st = id === 'REPORTER' || id === 'NIGHT' ? 'done' : 'idle'; }
  }
  return s;
}

// ---------- views ----------
const DOT = { working: c.work('●'), waiting: c.wait('◌'), down: c.bad('✕'), done: c.ok('✓'), idle: c.muted('○') };
const ST_INK = { merged: c.ok, 'needs you': c.bad, skipped: c.bad, queued: c.muted };
const ST_ICON = { merged: c.ok('✓'), 'needs you': c.bad('!'), skipped: c.muted('–'), queued: c.muted('·') };

function header(s) {
  const status = s.done ? c.ok('✓ NIGHT FINISHED') : s.agents.NIGHT.st === 'down' ? c.bad('✕ RESTARTING') : c.work('● RUNNING');
  const l = `  ${c.moon('☾')} ${c.bold('NIGHT FREIGHT')}  ${c.muted(`night of Dec 21 · fork ${FORK} · ${clock(s.t)}`)}`;
  return [l + ' '.repeat(Math.max(2, W - len(l) - len(status) - 2)) + status, '  ' + rule()];
}
function figures(s) {
  const v = [...s.items.values()], n = st => v.filter(i => i.st === st).length;
  const debt = s.sonar.at(-1)?.debt ?? 0;
  const cells = [[c.work(c.bold(`${debt} min`)), 'debt removed'], [c.ok(c.bold(String(n('merged')))), 'merged'], [(n('needs you') ? c.bad : c.bold)(String(n('needs you'))), 'needs you'], [c.bold(left(s.t)), 'time left'], [c.bold('$0.00 / $12'), 'spent'], [c.bold(String(s.restarts)), s.restarts === 1 ? 'restart' : 'restarts']];
  const per = W >= 96 ? cells.length : 3, w = Math.floor((W - 4) / per), out = [];
  for (let i = 0; i < cells.length; i += per) {
    const row = cells.slice(i, i + per);
    out.push('  ' + row.map(([a]) => pad(a, w)).join(''), '  ' + row.map(([, b]) => pad(c.muted(b), w)).join(''));
  }
  return [...out, ''];
}
function crew(s) {
  const out = ['  ' + rule('CREW')];
  for (const [id, name] of AGENTS) {
    const a = s.agents[id], st = { working: c.work, waiting: c.wait, down: c.bad, done: c.ok, idle: c.muted }[a.st](pad(a.st, 8));
    out.push(`   ${DOT[a.st]} ${pad(c.bold(name), 15)}${st}  ${cut(a.say, W - 40)}${a.t == null ? '' : '  ' + c.muted(clock(a.t))}`);
  }
  return [...out, ''];
}
function current(s) {
  if (!s.cur) return [];
  const it = s.items.get(s.cur);
  const at = { queued: 0, triage: 1, approved: 1, skipped: 1, fixing: 2, reviewing: 3, 'pr open': 4, 'gate check': 4, merged: 5, 'needs you': 3 }[it.st] ?? 0;
  const bad = it.st === 'skipped' || it.st === 'needs you';
  const steps = ['Scout', 'Triage', 'Fixer', 'Reviewer', 'Gatekeeper', 'Merged'].map((n, i) => i < at || (i === at && it.st === 'merged') ? c.ok(n + ' ✓') : i === at ? (bad ? c.bad(n + ' ✕') : c.work(n + ' ●')) : c.muted(n + ' ·')).join(c.dim(' ─ '));
  return ['  ' + rule('CURRENT ISSUE'), `   ${c.bold(it.rule || 'coverage')} ${c.muted('·')} ${it.file}${it.line ? ':' + it.line : ''}`, `   ${it.msg}`, `   ${steps}`, `   ${c.muted('why:')} ${cut(it.hist.at(-1)?.say || '', W - 10)}`, ''];
}
function flowView(s) {
  const f = s.flow, e = (n, ink = c.muted) => ink(`━${n}━▶`);
  const main = `${c.bold('Scout')} ${f.found} ${e(f.triaged)} ${c.bold('Triage')} ${f.triaged} ${e(f.triaged - f.skip)} ${c.bold('Fixer')} ${f.fixed} ${e(f.fixed)} ${c.bold('Reviewer')} ${f.toGate + f.revFail} ${e(f.toGate)} ${c.bold('Gatekeeper')} ${f.merged + f.gateFail} ${e(f.merged, c.ok)} ${c.ok(c.bold('Merged ' + f.merged))}`;
  const retries = f.revFail - f.needs + f.gateFail;
  const side = `${c.bad(`┗━${f.skip}━▶ Skipped`)}   ${c.bad(`┗━${f.needs}━▶ Needs you`)}   ${c.wait(`↺ ${retries} ${retries === 1 ? 'retry' : 'retries'}`)}${W >= 110 ? ' ' + c.muted('(tests or gate failed, back to the Fixer)') : ''}`;
  if (len(main) + 3 <= W) return ['  ' + rule('FLOW'), '   ' + main, '   ' + ' '.repeat(len(`Scout ${f.found} ━${f.triaged}━▶ `)) + side, ''];
  return ['  ' + rule('FLOW'), `   Scout ${f.found} → Triage ${f.triaged} → Fixer ${f.fixed} → Reviewer ${f.toGate + f.revFail} → Gatekeeper ${f.merged + f.gateFail} → ${c.ok('Merged ' + f.merged)}`, '   ' + side, ''];
}
function sonarView(s) {
  if (!s.sonar.length) return ['  ' + rule('SONARQUBE'), c.muted('   Not synced yet.'), ''];
  const a = s.sonar[0], b = s.sonar.at(-1), f = s.flow;
  const row = (label, key, fmt) => `   ${pad(label, 14)}${pad(fmt(a[key]), 8)}${c.s1(spark(s.sonar.map(p => p[key])))} ${c.bold(fmt(b[key]))}`;
  return ['  ' + rule('SONARQUBE'), `   ${c.ok('✓ quality gate on main passed')}  ${c.muted('·')}  synced ${clock(b.t)}  ${c.muted('·')}  PR gates ${c.ok(f.merged + ' passed')}, ${f.gateFail ? c.bad(f.gateFail + ' failed') : '0 failed'}`,
    row('open issues', 'open', v => String(v)), row('coverage', 'cov', v => v.toFixed(1) + '%'), row('debt removed', 'debt', v => v + ' min'), ''];
}
function itemsView(s, only) {
  const v = [...s.items.values()].filter(i => !only || i.st === only);
  const out = ['  ' + rule(`ISSUES (${v.length})`)];
  for (const it of v) out.push(`   ${ST_ICON[it.st] || c.work('●')} ${pad(c.bold(it.rule || 'coverage'), 10)}${pad(cut(it.file.split('/').slice(-2).join('/') + (it.line ? ':' + it.line : ''), 34), 36)}${pad((ST_INK[it.st] || c.work)(it.st), 12)}${it.pr ? c.muted('#' + it.pr) : ''}  ${c.dim(it.id)}`);
  if (!v.length) out.push(c.muted('   none'));
  return [...out, ''];
}
function logView(s, n, agent, raw) {
  const v = s.shown.filter(e => !agent || NAMES[e.agent].toLowerCase().startsWith(agent.toLowerCase())).slice(-n);
  const ink = e => /ERROR|fail|KILLED|NEEDS|rejected/.test(e.raw) ? c.bad : /merged|approved|exit=0|RESTART|passed/.test(e.raw) ? c.ok : x => x;
  return ['  ' + rule(raw ? 'LOG (raw)' : 'LATEST'), ...v.map(e => raw ? `   ${c.muted(`2026-12-${e.t >= 60 ? 22 : 21}T${clock(e.t)}:00+05:30`)} ${e.raw}` : `   ${c.muted(clock(e.t))}  ${pad(c.bold(NAMES[e.agent]), 15)}${ink(e)(cut(e.say, W - 26))}`), ''];
}
const footer = () => [c.muted(`  nf watch · nf log --agent fixer · nf items --needs-you · nf item <id> · nf report · nf help`), c.dim('  Design mock-up with sample data. Tirion builds the real CLI from docs/tirion-prompts/14-cli.md.')];

function status(s) {
  return [...header(s), ...figures(s), ...crew(s), ...current(s), ...flowView(s), ...sonarView(s), ...itemsView(s), ...logView(s, 6), ...footer()].join('\n');
}

// ---------- commands ----------
const events = buildNight();
const at = opt('--at', null);
const atMin = at && /^\d\d:\d\d$/.test(at) ? (Number(at.slice(0, 2)) * 60 + Number(at.slice(3)) - 1380 + 1440) % 1440 : 38;
const upto = events.filter(e => e.t <= atMin).length;
const now = stateAt(events, flag('--end') ? events.length : upto);
const print = lines => console.log(Array.isArray(lines) ? lines.join('\n') : lines);

switch (cmd) {
  case 'status': print(status(now)); break;
  case 'watch': {
    if (!process.stdout.isTTY) { print(status(stateAt(events, events.length))); break; }
    const ms = Number(opt('--every', 140));
    let i = 0;
    process.stdout.write('\x1b[?1049h\x1b[?25l');
    const quit = () => { process.stdout.write('\x1b[?25h\x1b[?1049l'); print(status(stateAt(events, i))); process.exit(0); };
    process.on('SIGINT', quit);
    const timer = setInterval(() => {
      i++;
      process.stdout.write('\x1b[H\x1b[2J' + status(stateAt(events, i)) + '\n' + c.muted('  Ctrl+C to stop watching (the crew keeps running)'));
      if (i >= events.length) { clearInterval(timer); setTimeout(quit, 1500); }
    }, ms);
    break;
  }
  case 'items': print([...header(now), ...itemsView(now, flag('--needs-you') ? 'needs you' : flag('--merged') ? 'merged' : opt('--state', null))]); break;
  case 'item': {
    const it = now.items.get(argv[1]) || stateAt(events, events.length).items.get(argv[1]);
    if (!it) { print(c.bad(`  No issue with id "${argv[1] || ''}". Try: nf items`)); process.exitCode = 1; break; }
    print(['', `  ${c.bold(it.rule ? `${it.rule} · ${RULES[it.rule]}` : 'Coverage lane')}`, `  ${it.file}${it.line ? ':' + it.line : ''}`, `  ${it.msg}`, '',
      `  ${pad(c.muted('state'), 22)}${(ST_INK[it.st] || c.work)(it.st)}`, `  ${pad(c.muted('tries'), 22)}${it.tries}`, `  ${pad(c.muted('debt'), 22)}${it.effort ? it.effort + ' min (SonarQube)' : '–'}`,
      `  ${pad(c.muted('pull request'), 22)}${it.pr ? '#' + it.pr + ' on the fork' : '–'}`, `  ${pad(c.muted('Tirion sessions'), 22)}${(it.sessions || []).join(', ') || '–'}`, `  ${pad(c.muted('why it ended here'), 22)}${it.reason || (it.st === 'merged' ? 'SonarQube passed the pull request.' : 'still in progress')}`,
      '', '  ' + rule('HISTORY'), ...it.hist.map(e => `   ${c.muted(clock(e.t))}  ${pad(c.bold(NAMES[e.agent]), 15)}${e.say}`), '']);
    break;
  }
  case 'log': print(logView(now, Number(opt('-n', 30)), opt('--agent', null), flag('--raw'))); break;
  case 'preview': {
    const url = argv[1] || `https://github.com/${FORK}`;
    const ok = /^https:\/\/github\.com\/[A-Za-z0-9-]{1,39}\/[A-Za-z0-9._-]{1,100}?(\.git)?\/?$/.test(url);
    const checks = ['It is a GitHub repository link', 'It is a fork, not the original project', "The crew's token can push to it", 'SonarQube Cloud has a project for it', 'Ollama, Gemma 4 and Tirion answer'];
    print(['', `  ${c.moon('☾')} ${c.bold('PREVIEW OF TONIGHT')}  ${c.muted(url)}`, '  ' + rule(), ...checks.map((t, i) => `   ${ok || i ? (ok ? c.ok('✓') : c.muted('·')) : c.bad('✕')} ${t}`), '']);
    if (!ok) { print(c.bad('  That is not a GitHub repository link. It should look like https://github.com/you/project')); process.exitCode = 1; break; }
    const by = {}; for (const i of ISSUES) if (i.rule) (by[i.rule] ||= []).push(i);
    print(['  ' + rule('RULES THE POLICY ALLOWS'), ...Object.entries(by).map(([r, l]) => `   ${c.ok('☑')} ${pad(c.bold(RULES[r]), 42)}${pad(c.muted(r), 8)}${pad(l.length + (l.length === 1 ? ' issue' : ' issues'), 10)}${l.reduce((a, i) => a + i.effort, 0)} min`), `   ${c.ok('☑')} ${pad(c.bold('Tests for the least-covered file'), 42)}${pad(c.muted('cov'), 8)}1 file`, '',
      `   ${c.bold(String(ISSUES.length))} queued  ${c.muted('·')}  ${c.bold(ISSUES.filter(i => i.rule).reduce((a, i) => a + i.effort, 0) + ' min')} of debt in reach  ${c.muted('·')}  ~2h of work, on duty to 05:30  ${c.muted('·')}  $0.00 local`, '',
      c.muted('  Nothing was changed: this was a dry run. Edit policy.yaml to drop a rule, then:'), `  ${c.work('nf start ' + url)}`, '']);
    break;
  }
  case 'stop': case 'resume': print(['', cmd === 'stop' ? `  ${c.bold('Stop the night?')} The current step finishes writing, then the crew waits. ${c.muted('[y/N]')}` : `  ${c.work('●')} Resumed from the last checkpoint. Nothing finished is done again.`, c.bad('  Logged as a human input: a night with human inputs does not count as unattended.'), c.muted('  In the real CLI this writes state/control.json, exactly like the dashboard buttons.'), '']); break;
  case 'start': print(['', c.muted('  In the real CLI: the same five checks as preview, then the night starts and this becomes `nf watch`.'), c.muted('  Try: node docs/design/cli-prototype.mjs watch'), '']); break;
  case 'report': {
    const s = stateAt(events, events.length), a = s.sonar[0] ?? { open: 0, cov: 0, debt: 0 }, b = s.sonar.at(-1) ?? a;
    const merged = [...s.items.values()].filter(i => i.st === 'merged'), needs = [...s.items.values()].filter(i => i.st === 'needs you');
    print(['', `  ${c.moon('☾')} ${c.bold('MORNING REPORT')}  ${c.muted('night of Dec 21 → 22')}`, '  ' + rule(), `   ${c.work(c.bold(b.debt + ' minutes'))} of tech debt removed, by SonarQube's estimate.`,
      `   ${c.ok(merged.length + ' merged')}, each passed by SonarQube  ${c.muted('·')}  open issues ${a.open} → ${b.open}  ${c.muted('·')}  coverage ${a.cov.toFixed(1)}% → ${b.cov.toFixed(1)}%`,
      `   ${s.restarts} crash survived, nothing done twice  ${c.muted('·')}  0 human inputs  ${c.muted('·')}  $0.00 spent`, '',
      '  ' + rule('NEEDS YOU'), ...needs.map(i => `   ${c.bad('!')} ${c.bold(i.rule)} ${i.file}:${i.line}  ${c.muted(i.reason)}`), '',
      '  ' + rule('FOR THE ORIGINAL PROJECT'), c.muted('   A pull request description is ready in runs/<night>/upstream-pr.md. Review it, then open the pull request yourself.'), `   ${c.work('nf upstream --copy')}  ${c.muted('copies it to the clipboard')}`, '',
      c.muted('  Full report: runs/2026-12-22-night/morning-report.html'), '']);
    break;
  }
  case 'nights': print(['', `  ${c.bold('PAST NIGHTS')}`, '  ' + rule(), `   ${c.ok('✓')} ${pad(c.bold('Dec 21 → 22'), 16)}7 merged · 33 min debt · 1 needs you · 1 restart   ${c.muted('runs/2026-12-22-night')}`, `   ${c.ok('✓')} ${pad(c.bold('Dec 20 trial'), 16)}2 merged · 6 min debt · 0 need you · 1 restart    ${c.muted('runs/2026-12-20-trial')}`, `   ${c.ok('✓')} ${pad(c.bold('Plug test'), 16)}PASS · 2 kills · 0 repeated steps              ${c.muted('runs/2026-12-20-plug')}`, '', c.muted('  nf replay <night>   plays a night back in the terminal, minute by minute'), '']); break;
  case 'help': default:
    print(['', `  ${c.moon('☾')} ${c.bold('nf')} ${c.muted('— Night Freight from the terminal')}`, '',
      ...[['nf', 'everything at a glance: crew, current issue, flow, SonarQube, issues, latest log'], ['nf preview <fork-url>', 'dry run: checks, rules, issues and debt in reach; changes nothing'], ['nf start <fork-url>', 'the same checks, then starts the night'], ['nf watch', 'live view that redraws as the crew works (Ctrl+C leaves the crew running)'], ['nf items [--needs-you|--merged]', 'every issue tonight, filtered'], ['nf item <id>', "one issue's full history, pull request, Tirion sessions, reason"], ['nf log [--agent fixer] [--raw] [-n 50]', 'the log in plain words, or raw for proof'], ['nf report', 'the Morning Report summary'], ['nf upstream --copy', 'the pull request description for the original project'], ['nf stop  /  nf resume', 'stop after the current step, or carry on from the last checkpoint (each is logged as a human input)'], ['nf nights', 'past nights'], ['nf replay <night>', 'play a past night back'], ['nf doctor', 'health check (npm run doctor)']].map(([a, b]) => `   ${pad(c.work(a), 40)}${b}`),
      '', c.muted('  Every command also takes --json, for scripts. NO_COLOR=1 turns colour off.'), c.dim('  This is a design mock-up with sample data.'), '']);
}
