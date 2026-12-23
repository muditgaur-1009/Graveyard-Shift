// One Omega workflow per issue: triage (agent) → fix (Tirion) → review (agent) →
// gate (pull request, SonarQube, merge). A checkpoint is on disk before the next
// step starts (Omega cookbook recipe 39), and every tool may safely run twice.
// Written by Claude.
import { existsSync, mkdirSync, readFileSync, rmSync, symlinkSync } from "node:fs";
import { join } from "node:path";
import {
  AgentWorkflowRunner, OmegaRuntime, ProviderRegistry, ToolRegistry,
  agentStep, createProviderFromModel, defineWorkflow, inputStep, outputStep, tool, toolStep,
} from "@future-agi/omega-core";
import type { Config } from "../config.ts";
import { checkpointPath } from "../ledger/ledger.ts";
import type { Ledger } from "../ledger/ledger.ts";
import type { Item, State } from "../ledger/types.ts";
import { isFinal } from "../ledger/types.ts";
import type { createRunLogger, LogAgent } from "../log/logger.ts";
import { readJson, writeJsonAtomic } from "../state/atomic.ts";
import { github } from "./github.ts";
import { cleanEnv, run } from "./proc.ts";
import { checkRename, lastJson, snippet } from "./shape.ts";

export interface Crew {
  config: Config; ledger: Ledger; log: ReturnType<typeof createRunLogger>;
  stateDir: string; runDir: string; repoDir: string; treesDir: string;
}
const GATE_WAIT_MS = 20 * 60_000;
const sleep = (ms: number) => new Promise(r => setTimeout(r, ms));
export const linesOf = (i: Item): number[] => i.lines ?? (i.line ? [i.line] : []);
export const label = (i: Item): string => `${i.rule?.split(":").pop() ?? "coverage"}@${i.file.split("/").pop()}:${i.line ?? ""}`;

export function crewTools(c: Crew) {
  const gh = github(c.config.TARGET_REPO, c.config.GITHUB_TOKEN);
  const say = (kind: string, agent: LogAgent, item: string, text: string, facts: Record<string, unknown> = {}) => c.log.event(kind, { agent, item, say: text, ...facts });
  const need = (id: string): Item => { const i = c.ledger.get(id); if (!i) throw new Error(`no item ${id}`); return i; };
  /** Move only when the item is not already there: a replayed step repeats nothing. */
  const to = (id: string, state: State, note = "", patch: Partial<Item> = {}) => {
    if (need(id).state !== state) c.ledger.move(id, state, { note, patch, stepId: `${id}:${state}:${need(id).history.length}` });
  };
  const giveUp = (id: string, agent: LogAgent, reason: string): never => {
    if (!isFinal(need(id).state)) c.ledger.move(id, "needs_you", { note: reason, patch: { reason } });
    say("NEEDS YOU", agent, id, `${label(need(id))} waits for a person: ${reason}`);
    throw new Error(reason);
  };
  const git = async (cwd: string, args: string[], token = false): Promise<string> => {
    // The token travels in the environment, never in a command line or a URL.
    const auth = token ? {
      GIT_CONFIG_COUNT: "1", GIT_CONFIG_KEY_0: "http.https://github.com/.extraheader",
      GIT_CONFIG_VALUE_0: `AUTHORIZATION: basic ${Buffer.from(`x-access-token:${c.config.GITHUB_TOKEN}`).toString("base64")}`, GIT_TERMINAL_PROMPT: "0",
    } : {};
    const r = await run("git", args, { cwd, env: { ...cleanEnv(), ...auth } });
    if (r.code !== 0) throw new Error(`git ${args[0]} failed: ${r.stderr.trim().slice(0, 200)}`);
    return r.stdout;
  };
  const tree = (id: string) => join(c.treesDir, id.replace(/[^A-Za-z0-9_-]/g, "_"));

  async function problemWith(item: Item): Promise<string | null> {
    const dir = tree(item.id);
    const base = item.baseSha ?? "HEAD";
    const files = (await git(dir, ["diff", "--name-only", base])).trim().split("\n").filter(Boolean);
    if (!files.length) return "nothing was changed";
    if (files.some(f => f !== item.file)) return `other files were changed: ${files.filter(f => f !== item.file).join(", ")}`;
    const shape = checkRename(await git(dir, ["show", `${base}:${item.file}`]), readFileSync(join(dir, item.file), "utf8"), linesOf(item));
    if (shape) return shape;
    const tests = await run("npx", ["jest", "--silent"], { cwd: dir, env: cleanEnv(), timeoutMs: 300_000 });
    return tests.code === 0 ? null : "the fork's unit tests fail";
  }

  const fix = tool({
    name: "fix_with_tirion", description: "Have Tirion make one allowed change in the item's own worktree.",
    inputSchema: { id: "string", verdict: "string" },
    execute: async ({ id, verdict }: { id: string; verdict: string }) => {
      const item = need(id);
      if (item.state === "queued" || item.state === "triaged") {
        const v = lastJson(verdict);
        const why = String(v?.why ?? "the model gave no readable verdict").slice(0, 200);
        to(id, "triaged", why);
        if (v?.safe !== true) {
          to(id, "rejected", why, { reason: why });
          say("REJECT", "TRIAGE", id, `Skipped ${label(item)}: ${why}`);
          throw new Error(`rejected: ${why}`);
        }
        say("TRIAGE", "TRIAGE", id, `${label(item)} is allowed and judged safe: ${why}`, { verdict: "accept" });
      }
      const dir = tree(id), branch = `nf/${id}`;
      if (!existsSync(dir)) {
        await git(c.repoDir, ["fetch", "-q", "origin", c.config.TARGET_BASE_BRANCH], true);
        await git(c.repoDir, ["worktree", "prune"]);
        await git(c.repoDir, ["worktree", "add", "-q", "-f", "-B", branch, dir, `origin/${c.config.TARGET_BASE_BRANCH}`]);
        symlinkSync(join(c.repoDir, "node_modules"), join(dir, "node_modules"));
      }
      const baseSha = item.baseSha ?? (await git(dir, ["rev-parse", "HEAD"])).trim();
      if (need(id).state === "reviewing" && !(await problemWith(need(id)))) return { diff: await git(dir, ["diff", baseSha, "--", item.file]) };
      let feedback = "";
      for (let attempt = 1; attempt <= 2; attempt++) {
        if (need(id).state === "fixed") to(id, "reviewing");
        to(id, "fixing", feedback, { baseSha, branch });
        rmSync(join(c.repoDir, ".git", "worktrees", dir.split("/").pop() ?? "", "index.lock"), { force: true });
        await git(dir, ["reset", "-q", "--hard", baseSha]); // a half-made edit is never built on
        say("FIXER", "FIXER", id, `Tirion is changing ${label(item)} (try ${attempt}).`, { attempt });
        const prompt = [
          `Edit ${item.file}, only on line ${linesOf(item).join(" and line ")}.`, `SonarQube ${item.rule}: ${item.message}`, "",
          "The code (each line to change is marked with >):", "```", snippet(readFileSync(join(dir, item.file), "utf8"), linesOf(item)), "```", "",
          "On every line marked with >, and only there, replace the global parseInt( with Number.parseInt( and the global parseFloat( with Number.parseFloat(. Keep every argument and all whitespace as it is.",
          "Do not touch any other line or file, even if you see the same pattern elsewhere. Do not run tests, do not commit. Reply with one short line.",
          ...(feedback ? ["", `Your previous try was refused: ${feedback}`] : []),
        ].join("\n");
        const r = await run("tirion", ["--prompt", prompt, "--cd", dir, "--format", "result-json", "--prompt-permission-mode", "fail-on-ask", "--timeout", String(c.config.TIRION_TIMEOUT_SECONDS)], {
          cwd: dir, env: cleanEnv(), timeoutMs: (c.config.TIRION_TIMEOUT_SECONDS + 60) * 1000,
          onPid: pid => writeJsonAtomic(join(c.stateDir, "children.json"), [pid]),
        });
        writeJsonAtomic(join(c.stateDir, "children.json"), []);
        let session = "";
        try { session = String((JSON.parse(r.stdout) as { session_id?: string }).session_id ?? ""); } catch { /* no result object */ }
        // Exit 0 is not proof: only the checks below decide.
        to(id, "fixed", "", { tirionSessions: [...need(id).tirionSessions, ...(session ? [session] : [])] });
        to(id, "reviewing");
        feedback = (await problemWith(need(id))) ?? "";
        say(feedback ? "REVIEW" : "FIXER", feedback ? "REVIEWER" : "FIXER", id,
          feedback ? `Refused Tirion's change to ${label(item)}: ${feedback}.` : `Tirion changed ${label(item)}; only the allowed edit, and the unit tests pass.`,
          { tirion_exit: r.code, session, attempt });
        if (!feedback) return { diff: await git(dir, ["diff", baseSha, "--", item.file]) };
      }
      return giveUp(id, "REVIEWER", `Tirion's change was refused twice (${feedback})`);
    },
  });

  const gate = tool({
    name: "gate_and_merge", description: "Open the pull request and merge it only when SonarQube passes it.",
    inputSchema: { id: "string", verdict: "string" },
    execute: async ({ id, verdict }: { id: string; verdict: string }) => {
      const dir = tree(id);
      if (need(id).state === "reviewing") {
        const v = lastJson(verdict);
        if (v?.approve !== true) return giveUp(id, "REVIEWER", `the review agent did not approve: ${String(v?.why ?? "no readable verdict").slice(0, 200)}`);
        to(id, "approved", String(v.why ?? "").slice(0, 200));
        say("REVIEW", "REVIEWER", id, `Approved ${label(need(id))}: ${String(v.why ?? "").slice(0, 200)}`, { verdict: "approve" });
      }
      const item = need(id);
      const branch = item.branch ?? `nf/${id}`;
      if (!item.pr) {
        if ((await git(dir, ["status", "--porcelain", "--untracked-files=no"])).trim()) {
          await git(dir, ["add", "--", item.file]);
          await git(dir, ["-c", `user.name=${c.config.GIT_AUTHOR_NAME}`, "-c", `user.email=${c.config.GIT_AUTHOR_EMAIL}`, "commit", "-q", "-m",
            `fix(sonar): ${item.rule?.split(":").pop()} in ${item.file.split("/").pop()}`, "-m", item.tirionSessions.map(s => `Tirion-Session: ${s}`).join("\n") || "Made by Tirion"]);
        }
        await git(dir, ["push", "-q", "--force", "origin", `HEAD:refs/heads/${branch}`], true);
        const pull = await gh.openPull(branch, c.config.TARGET_BASE_BRANCH, `fix(sonar): ${item.rule?.split(":").pop()} in ${item.file.split("/").pop()}:${item.line}`,
          `SonarQube issue \`${item.sonarKey}\` (${item.rule}): ${item.message}\n\n- Change written by Tirion, session ${item.tirionSessions.at(-1) ?? "unknown"}\n- Only the allowed edit on line ${linesOf(item).join(", ")}; the unit tests pass\n- Merged only if SonarQube passes this pull request\n\nOpened by Night Freight, an unattended Omega crew.`);
        to(id, "pr_open", "", { pr: pull.number, branch });
        say("GATE", "GATE", id, `Opened pull request #${pull.number} for ${label(item)}.`, { pr: `#${pull.number}`, status: "OPEN" });
      }
      const pr = need(id).pr ?? 0;
      to(id, "gate_wait", "", { gateWaitSince: new Date().toISOString() });
      const since = Date.parse(need(id).gateWaitSince ?? "") || Date.now();
      for (;;) {
        const pull = await gh.get(pr);
        if (pull.merged_at) break;
        const status = await sonarPullStatus(c.config, pr, pull.head.sha);
        if (status === "OK") {
          say("GATE", "GATE", id, `SonarQube passed pull request #${pr}.`, { pr: `#${pr}`, status });
          const sha = await gh.merge(pr, pull.head.sha);
          say("MERGE", "GATE", id, `Merged pull request #${pr} (${label(need(id))}).`, { pr: `#${pr}`, sha: sha.slice(0, 7) });
          break;
        }
        if (status === "ERROR") { say("GATE", "GATE", id, `SonarQube failed pull request #${pr}.`, { pr: `#${pr}`, status }); return giveUp(id, "GATE", `SonarQube's gate failed on pull request #${pr}`); }
        if (Date.now() - since > GATE_WAIT_MS) { say("GATE", "GATE", id, `No SonarQube result for #${pr} in 20 minutes.`, { pr: `#${pr}`, status: "TIMEOUT" }); return giveUp(id, "GATE", `SonarQube gave no result for pull request #${pr}`); }
        await sleep(15_000);
      }
      to(id, "merged");
      await git(c.repoDir, ["worktree", "remove", "--force", dir]).catch(() => "");
      return { merged: true, pr };
    },
  });
  return [fix, gate];
}

/** The pull request's own quality gate, but only for the commit we pushed. */
export async function sonarPullStatus(config: Config, pr: number, sha: string): Promise<string> {
  try {
    const res = await fetch(`${config.SONAR_HOST_URL}/api/project_pull_requests/list?project=${encodeURIComponent(config.SONAR_PROJECT_KEY)}`, { headers: { Authorization: `Bearer ${config.SONAR_TOKEN}` }, signal: AbortSignal.timeout(20_000) });
    if (!res.ok) return "WAIT";
    const list = (await res.json()) as { pullRequests?: { key: string; commit?: { sha?: string }; status?: { qualityGateStatus?: string } }[] };
    const found = list.pullRequests?.find(p => p.key === String(pr));
    return found?.commit?.sha === sha ? (found.status?.qualityGateStatus ?? "WAIT") : "WAIT";
  } catch { return "WAIT"; }
}

const TRIAGE = `You are Triage on an overnight code crew. You get one SonarQube issue and the code around it.
The only edit allowed is: on the marked lines, parseInt( becomes Number.parseInt( and parseFloat( becomes Number.parseFloat(. These are the same function objects in JavaScript.
It is unsafe only if a marked line does not call the global parseInt or parseFloat, or if a local variable named Number, parseInt or parseFloat is in scope.
Answer with one JSON object and nothing else: {"safe": true or false, "why": "one short sentence"}`;
const REVIEW = `You are the Reviewer on an overnight code crew. You did not write this change. The only allowed edit is parseInt( → Number.parseInt( or parseFloat( → Number.parseFloat( on the reported lines, arguments unchanged.
Approve if the diff does exactly that and nothing else.
Answer with one JSON object and nothing else: {"approve": true or false, "why": "one short sentence"}`;

/** Runs one issue, or resumes it from its checkpoint. Returns whether it was resumed. */
export async function runItem(c: Crew, item: Item): Promise<void> {
  const model = c.config.OMEGA_MODEL;
  const triage = { id: "triage", name: "Triage", instructions: TRIAGE, model, tools: [] };
  const reviewer = { id: "reviewer", name: "Reviewer", instructions: REVIEW, model, tools: [] };
  const workflow = defineWorkflow({
    id: "fix-one-issue", name: "Fix one issue",
    steps: [
      inputStep(),
      agentStep("triage", triage, { input: "{{input.brief}}" }),
      toolStep("fix", "fix_with_tirion", { arguments: { id: "{{input.id}}", verdict: "{{nodes.triage.content}}" } }),
      agentStep("review", reviewer, { input: "The issue: {{input.message}}\n\nThe diff:\n{{nodes.fix.content.diff}}" }),
      toolStep("gate", "gate_and_merge", { arguments: { id: "{{input.id}}", verdict: "{{nodes.review.content}}" } }),
      outputStep("done", { inputFrom: "nodes.gate.content" }),
    ],
  }).workflow;
  const tools = new ToolRegistry();
  for (const t of crewTools(c)) tools.register(t);
  const runtime = new OmegaRuntime({ tools, providers: new ProviderRegistry().register(createProviderFromModel(model)) });
  const file = checkpointPath(c.stateDir, item.id);
  mkdirSync(join(c.stateDir, "checkpoints"), { recursive: true });
  const runner = new AgentWorkflowRunner({
    runtime, agents: [triage, reviewer],
    onEvent: event => { if (event.kind === "workflow.checkpointed") writeJsonAtomic(file, event.checkpoint); },
  });
  type Checkpoint = Parameters<typeof runner.resume>[2]["checkpoint"];
  const saved = readJson<Checkpoint | null>(file, null);
  let error = "";
  try {
    let out;
    if (saved) {
      const at = saved.nextNodeIds.join(",");
      c.log.resume({ item: item.id, at, replayed: 1, skippedFinished: c.ledger.list(i => isFinal(i.state)).length });
      out = await runner.resume(workflow, { input: saved.state.input ?? null }, { checkpoint: saved });
    } else {
      const source = await run("git", ["show", `origin/${c.config.TARGET_BASE_BRANCH}:${item.file}`], { cwd: c.repoDir });
      const brief = `File ${item.file}, line ${item.line}\nSonarQube ${item.rule}: ${item.message}\n\n${snippet(source.stdout, linesOf(item), 12)}`;
      out = await runner.run(workflow, { input: { id: item.id, message: item.message, brief } });
    }
    error = out.steps.find(s => s.status === "failed")?.error ?? (out.status === "succeeded" ? "" : out.status);
  } catch (e) { error = e instanceof Error ? e.message : String(e); }
  const now = c.ledger.get(item.id);
  if (now && !isFinal(now.state)) {
    const reason = error || "the workflow ended early";
    c.ledger.move(item.id, "needs_you", { patch: { reason } });
    c.log.event("NEEDS YOU", { agent: "NIGHT", item: item.id, say: `${label(item)} waits for a person: ${reason}` });
  }
  rmSync(file, { force: true });
}
