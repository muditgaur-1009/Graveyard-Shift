import { describe, test } from "node:test";
import assert from "node:assert/strict";
import {
  checkCommand,
  checkDisk,
  checkLiveModel,
  checkModelPulled,
  checkNightSettings,
  checkNode,
  checkOllama,
  exitCodeFor,
  formatResults,
  ollamaBaseUrl,
  parseModelSpec,
  runDoctor,
  sameOllamaModel,
  versionAtLeast,
  type CheckResult,
  type DoctorDeps,
} from "../../src/doctor/checks.ts";

const GOOD_ENV = {
  SONAR_TOKEN: "t",
  SONAR_ORGANIZATION: "o",
  SONAR_PROJECT_KEY: "p",
  GITHUB_TOKEN: "g",
  TARGET_REPO: "me/fork",
  OLLAMA_HOST: "localhost",
  OMEGA_MODEL: "ollama:gemma4:latest",
};

function jsonResponse(body: unknown, status = 200) {
  return { ok: status < 400, status, json: async () => body };
}

function fakeDeps(over: Partial<DoctorDeps> = {}): DoctorDeps {
  let clock = 0;
  return {
    env: GOOD_ENV,
    nodeVersion: "v22.23.5",
    fetch: async (url) => {
      if (url.endsWith("/api/version")) return jsonResponse({ version: "0.40.22" });
      if (url.endsWith("/api/tags")) return jsonResponse({ models: [{ name: "gemma4:latest" }] });
      return jsonResponse({}, 404);
    },
    exec: async (command) => ({ code: 0, stdout: `${command} 1.0.0\n`, stderr: "" }),
    freeDiskBytes: async () => 50 * 1024 ** 3,
    askModel: async () => "READY",
    now: () => (clock += 1500),
    ...over,
  };
}

describe("ollamaBaseUrl", () => {
  test("defaults to localhost:11434", () => {
    assert.equal(ollamaBaseUrl(undefined), "http://localhost:11434");
    assert.equal(ollamaBaseUrl("  "), "http://localhost:11434");
  });
  test("adds scheme and port like Ollama does", () => {
    assert.equal(ollamaBaseUrl("gpu-box"), "http://gpu-box:11434");
    assert.equal(ollamaBaseUrl("http://host.docker.internal:11434/"), "http://host.docker.internal:11434");
    assert.equal(ollamaBaseUrl("https://ollama.example.com:8443"), "https://ollama.example.com:8443");
  });
});

describe("parseModelSpec", () => {
  test("keeps the colon inside the model name", () => {
    assert.deepEqual(parseModelSpec("ollama:qwen3.6-coder:35b-a3b"), { vendor: "ollama", model: "qwen3.6-coder:35b-a3b" });
    assert.deepEqual(parseModelSpec("OpenAI:gpt"), { vendor: "openai", model: "gpt" });
  });
  test("rejects specs without a vendor or model", () => {
    assert.throws(() => parseModelSpec("gemma4"), /vendor:model/);
    assert.throws(() => parseModelSpec(":x"), /vendor:model/);
    assert.throws(() => parseModelSpec("ollama:"), /vendor:model/);
  });
});

describe("versionAtLeast and sameOllamaModel", () => {
  test("compares versions part by part", () => {
    assert.equal(versionAtLeast("v22.18.0", [22, 18, 0]), true);
    assert.equal(versionAtLeast("v22.23.5", [22, 18, 0]), true);
    assert.equal(versionAtLeast("v24.0.0", [22, 18, 0]), true);
    assert.equal(versionAtLeast("v22.17.9", [22, 18, 0]), false);
    assert.equal(versionAtLeast("v20.19.0", [22, 18, 0]), false);
  });
  test("treats a bare name as :latest", () => {
    assert.equal(sameOllamaModel("gemma4", "gemma4:latest"), true);
    assert.equal(sameOllamaModel("gemma4:latest", "gemma4:latest"), true);
    assert.equal(sameOllamaModel("gemma4:2b", "gemma4:latest"), false);
  });
});

describe("checkNode", () => {
  test("passes on 22.18+ and fails below", () => {
    assert.equal(checkNode("v22.23.5").status, "pass");
    const old = checkNode("v20.11.0");
    assert.equal(old.status, "fail");
    assert.match(old.fix ?? "", /Node 22/);
  });
});

describe("checkNightSettings", () => {
  test("passes when everything is set", () => {
    assert.equal(checkNightSettings(GOOD_ENV, true).status, "pass");
  });
  test("names what is missing; warns, or fails when strict", () => {
    const loose = checkNightSettings({ SONAR_TOKEN: "t", GITHUB_TOKEN: " " }, false);
    assert.equal(loose.status, "warn");
    assert.match(loose.detail, /SONAR_ORGANIZATION/);
    assert.match(loose.detail, /GITHUB_TOKEN/);
    assert.doesNotMatch(loose.detail, /SONAR_TOKEN/);
    assert.equal(checkNightSettings({}, true).status, "fail");
  });
  test("stub mode needs no real settings", () => {
    assert.equal(checkNightSettings({ PLUG_TEST_STUB: "1" }, true).status, "pass");
  });
});

describe("checkOllama", () => {
  test("reports the version and address", async () => {
    const r = await checkOllama(fakeDeps());
    assert.equal(r.status, "pass");
    assert.match(r.detail, /0\.40\.22 at http:\/\/localhost:11434/);
  });
  test("fails with a fix when unreachable", async () => {
    const r = await checkOllama(
      fakeDeps({
        fetch: async () => {
          throw new Error("ECONNREFUSED");
        },
      }),
    );
    assert.equal(r.status, "fail");
    assert.match(r.detail, /ECONNREFUSED/);
    assert.match(r.fix ?? "", /ollama serve/);
  });
  test("fails on an HTTP error", async () => {
    const r = await checkOllama(fakeDeps({ fetch: async () => jsonResponse({}, 500) }));
    assert.equal(r.status, "fail");
    assert.match(r.detail, /HTTP 500/);
  });
  test("says unknown version when the body has none", async () => {
    const r = await checkOllama(fakeDeps({ fetch: async () => jsonResponse({}) }));
    assert.match(r.detail, /unknown version/);
  });
});

describe("checkModelPulled", () => {
  test("passes when the model is pulled", async () => {
    assert.equal((await checkModelPulled(fakeDeps(), "ollama:gemma4:latest")).status, "pass");
    assert.equal((await checkModelPulled(fakeDeps(), "ollama:gemma4")).status, "pass");
  });
  test("tells you the pull command when missing", async () => {
    const r = await checkModelPulled(fakeDeps(), "ollama:qwen3.6-coder:35b-a3b");
    assert.equal(r.status, "fail");
    assert.equal(r.fix, "ollama pull qwen3.6-coder:35b-a3b");
  });
  test("handles a tags body without models", async () => {
    const r = await checkModelPulled(fakeDeps({ fetch: async () => jsonResponse({}) }), "ollama:gemma4");
    assert.equal(r.status, "fail");
  });
  test("skips hosted models", async () => {
    const r = await checkModelPulled(fakeDeps(), "openai:some-model");
    assert.equal(r.status, "pass");
    assert.match(r.detail, /hosted/);
  });
  test("fails on a bad spec", async () => {
    assert.equal((await checkModelPulled(fakeDeps(), "gemma4")).status, "fail");
  });
  test("fails when Ollama cannot list models", async () => {
    const r = await checkModelPulled(
      fakeDeps({
        fetch: async () => {
          throw "boom";
        },
      }),
      "ollama:gemma4",
    );
    assert.equal(r.status, "fail");
    assert.match(r.detail, /boom/);
  });
});

describe("checkCommand", () => {
  const ifMissing = { status: "fail" as const, fix: "install it" };
  test("shows the first line of output", async () => {
    const r = await checkCommand(fakeDeps(), "Tirion", "tirion", ["--version"], ifMissing);
    assert.deepEqual(r, { name: "Tirion", status: "pass", detail: "tirion 1.0.0" });
  });
  test("falls back to stderr, then to 'installed'", async () => {
    const viaStderr = await checkCommand(
      fakeDeps({ exec: async () => ({ code: 0, stdout: "", stderr: "v9\n" }) }),
      "x",
      "x",
      [],
      ifMissing,
    );
    assert.equal(viaStderr.detail, "v9");
    const silent = await checkCommand(fakeDeps({ exec: async () => ({ code: 0, stdout: "", stderr: "" }) }), "x", "x", [], ifMissing);
    assert.equal(silent.detail, "installed");
  });
  test("uses the missing status on a non-zero exit or when absent", async () => {
    const bad = await checkCommand(fakeDeps({ exec: async () => ({ code: 2, stdout: "", stderr: "" }) }), "x", "x", [], ifMissing);
    assert.equal(bad.status, "fail");
    assert.match(bad.detail, /code 2/);
    const absent = await checkCommand(
      fakeDeps({
        exec: async () => {
          throw new Error("gh is not on PATH");
        },
      }),
      "GitHub CLI",
      "gh",
      [],
      { status: "warn", fix: "brew install gh" },
    );
    assert.equal(absent.status, "warn");
    assert.match(absent.detail, /not on PATH/);
  });
});

describe("checkDisk", () => {
  test("passes with room and warns when low", async () => {
    assert.equal((await checkDisk(fakeDeps(), ".")).status, "pass");
    const low = await checkDisk(fakeDeps({ freeDiskBytes: async () => 2 * 1024 ** 3 }), ".");
    assert.equal(low.status, "warn");
    assert.match(low.detail, /2\.0 GB/);
  });
  test("warns when it cannot read the disk", async () => {
    const r = await checkDisk(
      fakeDeps({
        freeDiskBytes: async () => {
          throw new Error("EPERM");
        },
      }),
      ".",
    );
    assert.equal(r.status, "warn");
  });
});

describe("checkLiveModel", () => {
  test("passes on READY and times the answer", async () => {
    const r = await checkLiveModel(fakeDeps(), "ollama:gemma4:latest");
    assert.equal(r.status, "pass");
    assert.match(r.detail, /1\.5 s/);
  });
  test("warns on an unexpected answer and fails on an error", async () => {
    assert.equal((await checkLiveModel(fakeDeps({ askModel: async () => "hello" }), "m:x")).status, "warn");
    const failed = await checkLiveModel(
      fakeDeps({
        askModel: async () => {
          throw new Error("model not found");
        },
      }),
      "m:x",
    );
    assert.equal(failed.status, "fail");
    assert.match(failed.detail, /model not found/);
  });
});

describe("runDoctor", () => {
  test("runs every check, and the live check only when asked", async () => {
    const plain = await runDoctor(fakeDeps());
    assert.equal(plain.length, 8);
    assert.ok(plain.every((r) => r.status === "pass"), JSON.stringify(plain));
    const live = await runDoctor(fakeDeps(), { live: true });
    assert.equal(live.length, 9);
    assert.equal(live.at(-1)?.name, "Omega to model, live");
  });
  test("defaults the model and honours strict", async () => {
    const results = await runDoctor(fakeDeps({ env: {} }), { strict: true });
    assert.ok(results.some((r) => r.name === "Model ollama:gemma4:latest"));
    assert.equal(exitCodeFor(results), 1);
  });
});

describe("formatResults and exitCodeFor", () => {
  const pass: CheckResult = { name: "A", status: "pass", detail: "ok", fix: "hidden" };
  const warn: CheckResult = { name: "Longer", status: "warn", detail: "meh", fix: "do x" };
  const fail: CheckResult = { name: "C", status: "fail", detail: "bad", fix: "do y" };

  test("shows fixes only for problems and ends with a verdict", () => {
    const text = formatResults([pass, warn, fail]);
    assert.doesNotMatch(text, /hidden/);
    assert.match(text, /→ do x/);
    assert.match(text, /→ do y/);
    assert.match(text, /1 to fix$/);
    assert.match(formatResults([pass, warn]), /ready, 1 warning\(s\)$/);
    assert.match(formatResults([pass]), /all good$/);
  });
  test("exits 1 only on a failure", () => {
    assert.equal(exitCodeFor([pass, warn]), 0);
    assert.equal(exitCodeFor([pass, fail]), 1);
  });
});
