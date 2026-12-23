// Paste a fork, check it, preview the night, start it; Stop and Resume. Every
// outside effect comes in through deps. Written by Claude.
import type { CheckResult } from "../doctor/checks.ts";
import type { FsDeps, Paths } from "./data.ts";
import { readJson, readJsonl, writeJsonAtomic } from "./data.ts";
import { judge, parsePolicy, setRuleEnabled } from "./policy.ts";
import type { Fetch } from "./remote.ts";
import { githubRepo, RemoteError, Sonar } from "./remote.ts";
import type { CrewEvent } from "./view.ts";
import { effortMinutes } from "./view.ts";

export interface StartDeps {
  fs: FsDeps;
  paths: Paths;
  env: Readonly<Record<string, string | undefined>>;
  fetch: Fetch;
  /** The doctor's model and Tirion checks (src/doctor/), not a copy of them. */
  doctor: () => Promise<CheckResult[]>;
  now: () => Date;
}

const FORK_URL = /^https:\/\/github\.com\/([A-Za-z0-9-]{1,39})\/([A-Za-z0-9._-]{1,100}?)(?:\.git)?\/?$/;

/** owner and repo from a GitHub link, or null. Nothing but a plain repository link passes. */
export function parseForkUrl(url: string): { owner: string; repo: string } | null {
  const m = FORK_URL.exec(url.trim());
  if (!m) return null;
  const repo = m[2]!;
  if (repo === "." || repo === "..") return null;
  return { owner: m[1]!, repo };
}

export interface Check {
  key: "link" | "fork" | "push" | "sonar" | "models";
  label: string;
  status: "pass" | "fail" | "todo";
  detail?: string;
}

export const CHECKS: { key: Check["key"]; label: string }[] = [
  { key: "link", label: "It is a GitHub repository link" },
  { key: "fork", label: "It is a fork, not the original project (the crew never works on someone else's repo)" },
  { key: "push", label: "The crew's GitHub token can push to it" },
  { key: "sonar", label: "SonarQube Cloud has a project for it" },
  { key: "models", label: "Ollama, the model and Tirion answer" },
];

export interface CheckOutcome {
  ok: boolean;
  checks: Check[];
  repo?: string;
  sonarProjectKey?: string;
  message?: string;
}

function outcome(results: Map<Check["key"], { status: "pass" | "fail"; detail?: string }>, message?: string): CheckOutcome {
  const checks = CHECKS.map(c => {
    const r = results.get(c.key);
    return { key: c.key, label: c.label, status: r?.status ?? "todo", ...(r?.detail ? { detail: r.detail } : {}) } as Check;
  });
  return { ok: !message, checks, ...(message ? { message } : {}) };
}

/** Is a night running? A RUN START without a RUN END in the current night's log. */
export async function runActive(deps: StartDeps): Promise<boolean> {
  const run = await readJson<{ runId?: string }>(deps.fs, `${deps.paths.state}/run.json`);
  if (!run?.runId) return false;
  const events = await readJsonl<CrewEvent>(deps.fs, `${deps.paths.runs}/${run.runId}/events.jsonl`);
  return events.some(e => e.kind === "RUN START") && !events.some(e => e.kind === "RUN END");
}

/** The five checks, in order, stopping at the first failure with a sentence that says how to fix it. */
export async function checkFork(url: string, deps: StartDeps): Promise<CheckOutcome> {
  const results = new Map<Check["key"], { status: "pass" | "fail"; detail?: string }>();
  const fail = (key: Check["key"], message: string) => {
    results.set(key, { status: "fail" });
    return outcome(results, message);
  };

  const parsed = parseForkUrl(url);
  if (!parsed) return fail("link", "That is not a GitHub repository link. It should look like https://github.com/you/project");
  results.set("link", { status: "pass" });

  let repo;
  try {
    repo = await githubRepo(deps.fetch, deps.env.GITHUB_TOKEN, parsed.owner, parsed.repo);
  } catch (error) {
    const status = error instanceof RemoteError ? error.status : 0;
    return fail("fork", status === 404
      ? "GitHub has no such repository, or the crew's token cannot see it. Check the link and GITHUB_TOKEN."
      : "GitHub did not answer. Check your connection and try again.");
  }
  if (!repo.fork) return fail("fork", "This is an original repository. Fork it on GitHub first and paste your fork's link: the crew never works on someone else's project.");
  results.set("fork", { status: "pass", detail: repo.parent ? `fork of ${repo.parent}` : "fork" });

  if (!repo.push) return fail("push", "The crew's GitHub token cannot push to this fork. Give GITHUB_TOKEN Contents and Pull requests (read and write) on it.");
  results.set("push", { status: "pass" });

  const sonarKey = deps.env.SONAR_PROJECT_KEY?.trim() || `${parsed.owner}_${parsed.repo}`;
  const sonar = new Sonar(deps.fetch, deps.env.SONAR_HOST_URL, deps.env.SONAR_TOKEN);
  let exists = false;
  try {
    exists = await sonar.projectExists(sonarKey);
  } catch {
    return fail("sonar", "SonarQube Cloud did not answer. Check SONAR_TOKEN and try again.");
  }
  if (!exists) return fail("sonar", `SonarQube Cloud has no project ${sonarKey}. Import the fork at https://sonarcloud.io/projects/create, then set SONAR_PROJECT_KEY.`);
  results.set("sonar", { status: "pass", detail: sonarKey });

  const doctor = await deps.doctor();
  const broken = doctor.find(r => r.status === "fail");
  if (broken) return fail("models", `${broken.name}: ${broken.detail}.${broken.fix ? " " + broken.fix + "." : ""}`);
  results.set("models", { status: "pass" });

  return { ...outcome(results), repo: repo.fullName, sonarProjectKey: sonarKey };
}

export interface PreviewRule {
  rule: string;
  name: string;
  fix: string;
  count: number;
  effortMin: number;
  enabled: boolean;
}

export interface Preview {
  repo: string;
  sonarProjectKey: string;
  totalOpen: number;
  rules: PreviewRule[];
  reportOnly: { rule: string; count: number; why: string }[];
  outOfPolicy: number;
  queue: number;
  debtInReach: number;
  hours: number;
}

/** The dry run: SonarQube's open issues through the policy. Nothing is fixed, branched or written. */
export async function preview(repoFullName: string, sonarKey: string, deps: StartDeps): Promise<Preview> {
  const sonar = new Sonar(deps.fetch, deps.env.SONAR_HOST_URL, deps.env.SONAR_TOKEN);
  const policy = parsePolicy(await deps.fs.readFile(deps.paths.policy));
  const issues = await sonar.openIssues(sonarKey);
  const byRule = new Map<string, PreviewRule>();
  const report = new Map<string, { rule: string; count: number; why: string }>();
  let outOfPolicy = 0;
  for (const issue of issues) {
    const file = issue.component.includes(":") ? issue.component.slice(issue.component.indexOf(":") + 1) : issue.component;
    const v = judge(policy, { ...issue, file });
    if (v.kind === "allow" || v.kind === "disabled") {
      const r = byRule.get(v.entry.rule) ?? { rule: v.entry.rule, name: "", fix: v.entry.fix, count: 0, effortMin: 0, enabled: v.kind === "allow" };
      r.count++;
      r.effortMin += effortMinutes(issue.effort);
      byRule.set(v.entry.rule, r);
    } else if (v.kind === "report") {
      const key = `${v.rule}|${v.why}`;
      const r = report.get(key) ?? { rule: v.rule, count: 0, why: v.why };
      r.count++;
      report.set(key, r);
    } else outOfPolicy++;
  }
  // Allowed rules with nothing to fix tonight are still listed, so they can be seen.
  for (const entry of policy.allow) {
    if (!byRule.has(entry.rule)) byRule.set(entry.rule, { rule: entry.rule, name: "", fix: entry.fix, count: 0, effortMin: 0, enabled: !policy.disabled.includes(entry.rule) });
  }
  const rules = [...byRule.values()].sort((a, b) => b.count - a.count);
  for (const r of rules) r.name = await sonar.ruleName(r.rule, deps.env.SONAR_ORGANIZATION);
  const on = rules.filter(r => r.enabled);
  const queue = on.reduce((a, r) => a + r.count, 0);
  return {
    repo: repoFullName,
    sonarProjectKey: sonarKey,
    totalOpen: issues.length,
    rules,
    reportOnly: [...report.values()].sort((a, b) => b.count - a.count),
    outOfPolicy,
    queue,
    debtInReach: on.reduce((a, r) => a + r.effortMin, 0),
    // About 6 minutes an issue: a Tirion run, a review, and SonarQube's pull request analysis.
    hours: Math.round((queue * 6) / 60 * 10) / 10,
  };
}

/** Untick or tick one allowed rule in policy.yaml; refused while a night runs. */
export async function setPolicyRule(rule: string, enabled: boolean, deps: StartDeps): Promise<void> {
  if (await runActive(deps)) throw new Error("A night is running: the policy can change only between nights.");
  const text = await deps.fs.readFile(deps.paths.policy);
  const next = setRuleEnabled(text, rule, enabled);
  // Written in place: in Docker policy.yaml is a single-file mount, which a rename
  // cannot replace. Safe, because rules change only between nights.
  await deps.fs.writeFile(deps.paths.policy, next);
}

/** Hand the fork to the crew: state/target.json, which the Night Manager waits for. */
export async function requestStart(url: string, deps: StartDeps): Promise<CheckOutcome> {
  if (await runActive(deps)) return { ok: false, checks: [], message: "A night is already running. Stop it, or wait for its RUN END, before starting another." };
  const result = await checkFork(url, deps);
  if (!result.ok || !result.repo) return result;
  await deps.fs.mkdir(deps.paths.state);
  await writeJsonAtomic(deps.fs, `${deps.paths.state}/target.json`, {
    repo: result.repo,
    sonarProjectKey: result.sonarProjectKey,
    requestedAt: deps.now().toISOString(),
  });
  return result;
}

/** Stop or Resume: state/control.json, read by the Night Manager before each step. */
export async function setControl(action: "stop" | "run", deps: StartDeps): Promise<void> {
  if (!(await runActive(deps))) throw new Error("No night is running.");
  await writeJsonAtomic(deps.fs, `${deps.paths.state}/control.json`, { action, at: deps.now().toISOString(), by: "dashboard" });
}
