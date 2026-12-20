// Environment checks behind `npm run doctor`. Every outside call comes in through
// DoctorDeps, so the tests run each check against fakes.

export type Status = "pass" | "warn" | "fail";

export interface CheckResult {
  name: string;
  status: Status;
  detail: string;
  fix?: string;
}

export interface ExecResult {
  code: number;
  stdout: string;
  stderr: string;
}

export interface DoctorDeps {
  env: Readonly<Record<string, string | undefined>>;
  nodeVersion: string;
  fetch: (url: string, init?: { signal?: AbortSignal }) => Promise<{ ok: boolean; status: number; json(): Promise<unknown> }>;
  exec: (command: string, args: readonly string[]) => Promise<ExecResult>;
  freeDiskBytes: (path: string) => Promise<number>;
  askModel: (model: string, prompt: string) => Promise<string>;
  now: () => number;
}

export interface DoctorOptions {
  /** Also send one real prompt through Omega to the configured model. */
  live?: boolean;
  /** Treat missing night-run settings as failures instead of warnings. */
  strict?: boolean;
}

export const MIN_NODE = [22, 18, 0] as const;
export const MIN_FREE_DISK_GB = 10;
export const DEFAULT_OLLAMA_HOST = "http://localhost:11434";
export const DEFAULT_OMEGA_MODEL = "ollama:gemma4:latest";
export const HTTP_TIMEOUT_MS = 3000;

/** Settings the overnight run cannot start without (unless PLUG_TEST_STUB=1). */
export const NIGHT_SETTINGS = [
  "SONAR_TOKEN",
  "SONAR_ORGANIZATION",
  "SONAR_PROJECT_KEY",
  "GITHUB_TOKEN",
  "TARGET_REPO",
] as const;

const TIRION_INSTALL =
  "curl -fsSL https://raw.githubusercontent.com/tirioncode/tirion/main/install.sh | sh -s -- --no-app";

/** Reads OLLAMA_HOST the way Ollama does: scheme defaults to http, port to 11434. */
export function ollamaBaseUrl(host: string | undefined): string {
  const raw = host?.trim();
  if (!raw) return DEFAULT_OLLAMA_HOST;
  const withScheme = /^[a-z]+:\/\//i.test(raw) ? raw : `http://${raw}`;
  const url = new URL(withScheme);
  if (!url.port) url.port = "11434";
  return `${url.protocol}//${url.host}`;
}

/** Splits an Omega model spec such as "ollama:gemma4:latest" into vendor and model. */
export function parseModelSpec(spec: string): { vendor: string; model: string } {
  const at = spec.indexOf(":");
  if (at <= 0 || at === spec.length - 1) {
    throw new Error(`Model spec "${spec}" should look like vendor:model, such as ${DEFAULT_OMEGA_MODEL}`);
  }
  return { vendor: spec.slice(0, at).toLowerCase(), model: spec.slice(at + 1) };
}

/** True when `have` (such as "v22.23.5") is at least `min`. */
export function versionAtLeast(have: string, min: readonly number[]): boolean {
  const parts = have.replace(/^v/, "").split(".").map((p) => Number.parseInt(p, 10) || 0);
  for (let i = 0; i < min.length; i++) {
    const a = parts[i] ?? 0;
    const b = min[i] ?? 0;
    if (a !== b) return a > b;
  }
  return true;
}

/** Ollama treats "gemma4" and "gemma4:latest" as the same model. */
export function sameOllamaModel(a: string, b: string): boolean {
  const norm = (n: string) => (n.includes(":") ? n : `${n}:latest`);
  return norm(a) === norm(b);
}

export function checkNode(nodeVersion: string): CheckResult {
  const ok = versionAtLeast(nodeVersion, MIN_NODE);
  return ok
    ? { name: "Node.js", status: "pass", detail: nodeVersion }
    : {
        name: "Node.js",
        status: "fail",
        detail: `${nodeVersion} is older than ${MIN_NODE.join(".")}, which Omega needs`,
        fix: "Install Node 22.18 or later (nvm install 22)",
      };
}

export function checkNightSettings(env: DoctorDeps["env"], strict: boolean): CheckResult {
  const name = "Night settings (.env)";
  if (env.PLUG_TEST_STUB === "1") {
    return { name, status: "pass", detail: "stub mode: Tirion, GitHub and SonarQube are faked" };
  }
  const missing = NIGHT_SETTINGS.filter((key) => !env[key]?.trim());
  if (missing.length === 0) return { name, status: "pass", detail: "all set" };
  return {
    name,
    status: strict ? "fail" : "warn",
    detail: `missing ${missing.join(", ")}`,
    fix: "cp .env.example .env, then fill these in (see the comments there)",
  };
}

async function getJson(deps: DoctorDeps, url: string): Promise<unknown> {
  const res = await deps.fetch(url, { signal: AbortSignal.timeout(HTTP_TIMEOUT_MS) });
  if (!res.ok) throw new Error(`HTTP ${res.status} from ${url}`);
  return res.json();
}

function errorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export async function checkOllama(deps: DoctorDeps): Promise<CheckResult> {
  const base = ollamaBaseUrl(deps.env.OLLAMA_HOST);
  try {
    const body = (await getJson(deps, `${base}/api/version`)) as { version?: unknown };
    return { name: "Ollama", status: "pass", detail: `${String(body.version ?? "unknown version")} at ${base}` };
  } catch (error) {
    return {
      name: "Ollama",
      status: "fail",
      detail: `not reachable at ${base} (${errorText(error)})`,
      fix: "Open the Ollama app or run `ollama serve`; in Docker on Linux use `docker compose --profile ollama up -d`",
    };
  }
}

export async function checkModelPulled(deps: DoctorDeps, spec: string): Promise<CheckResult> {
  const name = `Model ${spec}`;
  let parsed: { vendor: string; model: string };
  try {
    parsed = parseModelSpec(spec);
  } catch (error) {
    return { name, status: "fail", detail: errorText(error), fix: `Set OMEGA_MODEL, for example ${DEFAULT_OMEGA_MODEL}` };
  }
  if (parsed.vendor !== "ollama") {
    return { name, status: "pass", detail: `hosted (${parsed.vendor}); its API key is checked by --live` };
  }
  const base = ollamaBaseUrl(deps.env.OLLAMA_HOST);
  try {
    const body = (await getJson(deps, `${base}/api/tags`)) as { models?: Array<{ name?: string }> };
    const names = (body.models ?? []).map((m) => m.name ?? "");
    return names.some((n) => sameOllamaModel(n, parsed.model))
      ? { name, status: "pass", detail: "pulled" }
      : { name, status: "fail", detail: "not pulled yet", fix: `ollama pull ${parsed.model}` };
  } catch (error) {
    return { name, status: "fail", detail: `could not list models (${errorText(error)})`, fix: "Start Ollama first" };
  }
}

export async function checkCommand(
  deps: DoctorDeps,
  label: string,
  command: string,
  args: readonly string[],
  ifMissing: { status: Status; fix: string },
): Promise<CheckResult> {
  try {
    const res = await deps.exec(command, args);
    if (res.code === 0) {
      const firstLine = (res.stdout || res.stderr).trim().split("\n")[0] ?? "";
      return { name: label, status: "pass", detail: firstLine || "installed" };
    }
    return { name: label, status: ifMissing.status, detail: `exited with code ${res.code}`, fix: ifMissing.fix };
  } catch (error) {
    return { name: label, status: ifMissing.status, detail: `not found (${errorText(error)})`, fix: ifMissing.fix };
  }
}

export async function checkDisk(deps: DoctorDeps, path: string): Promise<CheckResult> {
  const name = "Free disk";
  try {
    const gb = (await deps.freeDiskBytes(path)) / 1024 ** 3;
    const detail = `${gb.toFixed(1)} GB free`;
    return gb >= MIN_FREE_DISK_GB
      ? { name, status: "pass", detail }
      : { name, status: "warn", detail, fix: `Free up space: a night needs at least ${MIN_FREE_DISK_GB} GB` };
  } catch (error) {
    return { name, status: "warn", detail: `could not read (${errorText(error)})` };
  }
}

export async function checkLiveModel(deps: DoctorDeps, spec: string): Promise<CheckResult> {
  const name = "Omega to model, live";
  const started = deps.now();
  try {
    const reply = await deps.askModel(spec, "Reply with the single word READY.");
    const seconds = ((deps.now() - started) / 1000).toFixed(1);
    return /ready/i.test(reply)
      ? { name, status: "pass", detail: `${spec} answered in ${seconds} s` }
      : { name, status: "warn", detail: `${spec} answered "${reply.slice(0, 60)}" in ${seconds} s` };
  } catch (error) {
    return {
      name,
      status: "fail",
      detail: errorText(error).slice(0, 200),
      fix: "Run without --live to see which part is missing",
    };
  }
}

export async function runDoctor(deps: DoctorDeps, options: DoctorOptions = {}): Promise<CheckResult[]> {
  const model = deps.env.OMEGA_MODEL?.trim() || DEFAULT_OMEGA_MODEL;
  const results: CheckResult[] = [
    checkNode(deps.nodeVersion),
    checkNightSettings(deps.env, options.strict ?? false),
    await checkOllama(deps),
    await checkModelPulled(deps, model),
    await checkCommand(deps, "Tirion", "tirion", ["--version"], { status: "fail", fix: TIRION_INSTALL }),
    await checkCommand(deps, "git", "git", ["--version"], { status: "fail", fix: "Install git" }),
    await checkCommand(deps, "GitHub CLI", "gh", ["--version"], {
      status: "warn",
      fix: "brew install gh (the Docker image already has it)",
    }),
    await checkDisk(deps, "."),
  ];
  if (options.live) results.push(await checkLiveModel(deps, model));
  return results;
}

const ICON: Record<Status, string> = { pass: "✔", warn: "!", fail: "✘" };

export function formatResults(results: readonly CheckResult[]): string {
  const width = Math.max(...results.map((r) => r.name.length));
  const lines = results.map((r) => {
    const head = `${ICON[r.status]} ${r.name.padEnd(width)}  ${r.detail}`;
    return r.fix && r.status !== "pass" ? `${head}\n  ${" ".repeat(width)}  → ${r.fix}` : head;
  });
  const fails = results.filter((r) => r.status === "fail").length;
  const warns = results.filter((r) => r.status === "warn").length;
  const verdict = fails > 0 ? `${fails} to fix` : warns > 0 ? `ready, ${warns} warning(s)` : "all good";
  return `${lines.join("\n")}\n\n${verdict}`;
}

export function exitCodeFor(results: readonly CheckResult[]): number {
  return results.some((r) => r.status === "fail") ? 1 : 0;
}
