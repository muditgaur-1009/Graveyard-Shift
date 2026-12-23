// Starts the dashboard: `npm run dashboard`, then open http://localhost:4000.
// Written by Claude.
import { readFile } from "node:fs/promises";
import { stripTypeScriptTypes } from "node:module";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { checkCommand, checkModelPulled, checkOllama, DEFAULT_OMEGA_MODEL } from "../doctor/checks.ts";
import { systemDeps } from "../doctor/system.ts";
import { nodeFs, pathsFrom } from "./data.ts";
import { createDashboard } from "./server.ts";

const here = dirname(fileURLToPath(import.meta.url));
// DASHBOARD_ROOT points the dashboard at another folder holding runs/, state/ and policy.yaml (demos, tests).
const root = process.env.DASHBOARD_ROOT ? resolve(process.env.DASHBOARD_ROOT) : resolve(here, "../..");
const PUBLIC = new Set(["index.html", "style.css", "app.js", "render.js"]);

/** Static files; view.js is view.ts with its types stripped, so page and server share one tested file. */
export function assetLoader(dir: string): (name: string) => Promise<string | null> {
  let viewJs: string | null = null;
  return async name => {
    if (name === "view.js") {
      viewJs ??= stripTypeScriptTypes(await readFile(resolve(dir, "view.ts"), "utf8"));
      return viewJs;
    }
    if (!PUBLIC.has(name)) return null;
    try {
      return await readFile(resolve(dir, "public", name), "utf8");
    } catch {
      return null;
    }
  };
}

async function main(): Promise<void> {
  // stripTypeScriptTypes is marked experimental in Node 22; its warning is noise here.
  process.removeAllListeners("warning");
  const doctorDeps = systemDeps();
  const model = process.env.OMEGA_MODEL?.trim() || DEFAULT_OMEGA_MODEL;
  const { server, close } = createDashboard({
    fs: await nodeFs(),
    paths: pathsFrom(root),
    env: process.env,
    fetch: (url, init) => fetch(url, init),
    doctor: async () => [
      await checkOllama(doctorDeps),
      await checkModelPulled(doctorDeps, model),
      await checkCommand(doctorDeps, "Tirion", "tirion", ["--version"], { status: "fail", fix: "Install Tirion: https://www.tirioncode.com/docs/" }),
    ],
    now: () => new Date(),
    asset: assetLoader(here),
    sync: process.env.DASHBOARD_SYNC !== "0",
  });
  const port = Number(process.env.DASHBOARD_PORT) || 4000;
  const host = process.env.DASHBOARD_HOST || "127.0.0.1";
  server.listen(port, host, () => {
    // A CLI entry point may print one line for the person who started it.
    process.stdout.write(`Night Freight dashboard: http://localhost:${port}\n`);
  });
  for (const signal of ["SIGINT", "SIGTERM"] as const) process.on(signal, () => {
    close();
    process.exit(0);
  });
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) void main();
