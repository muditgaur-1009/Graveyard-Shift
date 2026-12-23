// Child processes for the crew: git, the fork's tests and Tirion. Written by Claude.
import { spawn } from "node:child_process";

export interface RunResult { code: number; stdout: string; stderr: string; timedOut: boolean }
export interface RunOptions { cwd: string; env?: Record<string, string | undefined>; timeoutMs?: number; onPid?: (pid: number) => void }

/** Runs a command in its own process group with stdin closed (Tirion would read it as prompt text). */
export function run(command: string, args: readonly string[], o: RunOptions): Promise<RunResult> {
  return new Promise((resolve, reject) => {
    const child = spawn(command, [...args], { cwd: o.cwd, env: o.env ?? process.env, detached: true, stdio: ["ignore", "pipe", "pipe"] });
    let stdout = "", stderr = "", timedOut = false;
    if (child.pid) o.onPid?.(child.pid);
    const timer = setTimeout(() => { timedOut = true; killGroup(child.pid); }, o.timeoutMs ?? 120_000);
    child.stdout.on("data", d => { stdout += String(d); });
    child.stderr.on("data", d => { stderr += String(d); });
    child.on("error", e => { clearTimeout(timer); reject(e); });
    child.on("close", code => { clearTimeout(timer); resolve({ code: code ?? 143, stdout, stderr, timedOut }); });
  });
}

export function killGroup(pid: number | undefined): void {
  if (!pid) return;
  try { process.kill(-pid, "SIGKILL"); } catch { /* already gone */ }
}

/** Only what a child needs: never a token. */
export const cleanEnv = (): Record<string, string | undefined> => ({
  PATH: process.env.PATH, HOME: process.env.HOME, TMPDIR: process.env.TMPDIR, LANG: "en_US.UTF-8", OLLAMA_HOST: process.env.OLLAMA_HOST, TIRION_HOME: process.env.TIRION_HOME,
});
