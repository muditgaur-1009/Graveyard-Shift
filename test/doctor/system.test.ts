import { test } from "node:test";
import assert from "node:assert/strict";
import { execCommand, freeDiskBytes, systemDeps } from "../../src/doctor/system.ts";
import { main } from "../../src/doctor/cli.ts";
import type { DoctorDeps } from "../../src/doctor/checks.ts";

test("execCommand returns output and exit codes", async () => {
  const ok = await execCommand(process.execPath, ["--version"]);
  assert.equal(ok.code, 0);
  assert.match(ok.stdout, /^v\d+/);
  const bad = await execCommand(process.execPath, ["-e", "process.exit(3)"]);
  assert.equal(bad.code, 3);
});

test("execCommand rejects when the command is missing", async () => {
  await assert.rejects(execCommand("graveyard-shift-no-such-command", []), /not on PATH/);
});

test("freeDiskBytes reads a positive number", async () => {
  assert.ok((await freeDiskBytes(".")) > 0);
});

test("systemDeps wires the real world", () => {
  const deps = systemDeps();
  assert.equal(deps.nodeVersion, process.version);
  assert.equal(typeof deps.fetch, "function");
  assert.equal(typeof deps.askModel, "function");
  assert.ok(deps.now() > 0);
});

test("main prints the table and returns the exit code", async () => {
  const deps: DoctorDeps = {
    env: { PLUG_TEST_STUB: "1" },
    nodeVersion: "v22.23.5",
    fetch: async () => {
      throw new Error("offline");
    },
    exec: async () => ({ code: 0, stdout: "x 1\n", stderr: "" }),
    freeDiskBytes: async () => 100 * 1024 ** 3,
    askModel: async () => "READY",
    now: () => 0,
  };
  const logged: string[] = [];
  const original = console.log;
  console.log = (line: string) => logged.push(line);
  try {
    assert.equal(await main([], deps), 1);
  } finally {
    console.log = original;
  }
  assert.match(logged.join("\n"), /Ollama/);
});
