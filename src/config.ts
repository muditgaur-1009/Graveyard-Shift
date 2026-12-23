// Typed settings from the environment (names and defaults as in .env.example).
// Started by Tirion, finished by Claude.
export type Config = Readonly<{
  OLLAMA_HOST: string; OMEGA_MODEL: string; TIRION_TIMEOUT_SECONDS: number;
  TIRION_VORTEX_TOKEN: string; TIRION_VORTEX_CLOUD: string; TIRION_VORTEX_ORGANIZATION: string; TIRION_VORTEX_PROJECT: string;
  SONAR_HOST_URL: string; SONAR_TOKEN: string; SONAR_ORGANIZATION: string; SONAR_PROJECT_KEY: string;
  GITHUB_TOKEN: string; TARGET_REPO: string; TARGET_BASE_BRANCH: string;
  GIT_AUTHOR_NAME: string; GIT_AUTHOR_EMAIL: string;
  TZ: string; NIGHT_STOP_AT: string; NIGHT_BUDGET_USD: number; RUN_ID: string;
  OFFICIAL_RUN: boolean; DISCORD_WEBHOOK_URL: string; PLUG_TEST_STUB: boolean;
}>;

export function loadConfig(env: Readonly<Record<string, string | undefined>>, now: Date = new Date()): Config {
  const errors: string[] = [];
  const stub = env.PLUG_TEST_STUB === "1";
  const text = (key: string, fallback = ""): string => env[key]?.trim() || fallback;
  const required = (key: string): string => {
    const value = text(key);
    if (!value && !stub) errors.push(`${key} is required`);
    return value;
  };
  const checked = (key: string, fallback: string, ok: (v: string) => boolean): string => {
    const value = text(key, fallback);
    if (!ok(value)) errors.push(`${key}=${value} is invalid`);
    return value;
  };
  const tz = text("TZ", "Asia/Kolkata");
  const localDate = new Intl.DateTimeFormat("en-CA", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit" }).format(now);
  const config: Config = {
    OLLAMA_HOST: text("OLLAMA_HOST", "http://localhost:11434"),
    OMEGA_MODEL: text("OMEGA_MODEL", "ollama:gemma4:latest"),
    TIRION_TIMEOUT_SECONDS: Number(checked("TIRION_TIMEOUT_SECONDS", "900", v => /^[1-9]\d*$/.test(v))),
    TIRION_VORTEX_TOKEN: text("TIRION_VORTEX_TOKEN"),
    TIRION_VORTEX_CLOUD: text("TIRION_VORTEX_CLOUD", "eu"),
    TIRION_VORTEX_ORGANIZATION: text("TIRION_VORTEX_ORGANIZATION"),
    TIRION_VORTEX_PROJECT: text("TIRION_VORTEX_PROJECT"),
    SONAR_HOST_URL: text("SONAR_HOST_URL", "https://sonarcloud.io"),
    SONAR_TOKEN: required("SONAR_TOKEN"),
    SONAR_ORGANIZATION: required("SONAR_ORGANIZATION"),
    SONAR_PROJECT_KEY: required("SONAR_PROJECT_KEY"),
    GITHUB_TOKEN: required("GITHUB_TOKEN"),
    TARGET_REPO: checked("TARGET_REPO", "", v => v === "" || /^[A-Za-z0-9-]+\/[A-Za-z0-9._-]+$/.test(v)),
    TARGET_BASE_BRANCH: text("TARGET_BASE_BRANCH", "main"),
    GIT_AUTHOR_NAME: text("GIT_AUTHOR_NAME", "night-freight-bot"),
    GIT_AUTHOR_EMAIL: text("GIT_AUTHOR_EMAIL", "night-freight-bot@users.noreply.github.com"),
    TZ: tz,
    NIGHT_STOP_AT: checked("NIGHT_STOP_AT", "05:30", v => /^([01]\d|2[0-3]):[0-5]\d$/.test(v)),
    NIGHT_BUDGET_USD: Number(checked("NIGHT_BUDGET_USD", "12", v => Number(v) > 0)),
    RUN_ID: text("RUN_ID", `${localDate}-night`),
    OFFICIAL_RUN: env.OFFICIAL_RUN === "1",
    DISCORD_WEBHOOK_URL: text("DISCORD_WEBHOOK_URL"),
    PLUG_TEST_STUB: stub,
  };
  if (errors.length) throw new Error("Invalid configuration:\n" + errors.join("\n"));
  return Object.freeze(config);
}
