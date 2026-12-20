// The real outside world for the doctor: processes, disk and the model.
import { execFile } from "node:child_process";
import { statfs } from "node:fs/promises";
import type { DoctorDeps, ExecResult } from "./checks.ts";

export function execCommand(command: string, args: readonly string[]): Promise<ExecResult> {
  return new Promise((resolve, reject) => {
    execFile(command, [...args], { timeout: 15_000 }, (error, stdout, stderr) => {
      if (error && (error as NodeJS.ErrnoException).code === "ENOENT") {
        reject(new Error(`${command} is not on PATH`));
        return;
      }
      const code = error ? (typeof error.code === "number" ? error.code : 1) : 0;
      resolve({ code, stdout: String(stdout), stderr: String(stderr) });
    });
  });
}

export async function freeDiskBytes(path: string): Promise<number> {
  const stats = await statfs(path);
  return stats.bavail * stats.bsize;
}

/** One prompt through Omega to the model spec (for example ollama:gemma4:latest). */
export async function askModel(model: string, prompt: string): Promise<string> {
  const { agent, runAgent, createProviderFromModel } = await import("@future-agi/omega-core");
  const probe = agent({ name: "Doctor", instructions: "Follow the instruction exactly.", model });
  const result = await runAgent(probe, prompt, { providers: [createProviderFromModel(model)] });
  return String(result.content ?? "");
}

export function systemDeps(): DoctorDeps {
  return {
    env: process.env,
    nodeVersion: process.version,
    fetch: (url, init) => fetch(url, init),
    exec: execCommand,
    freeDiskBytes,
    askModel,
    now: () => Date.now(),
  };
}
