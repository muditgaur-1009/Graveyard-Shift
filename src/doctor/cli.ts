// npm run doctor [-- --live] [-- --strict]
import { exitCodeFor, formatResults, runDoctor } from "./checks.ts";
import { systemDeps } from "./system.ts";

export async function main(argv: readonly string[], deps = systemDeps()): Promise<number> {
  const results = await runDoctor(deps, { live: argv.includes("--live"), strict: argv.includes("--strict") });
  console.log(formatResults(results));
  return exitCodeFor(results);
}

if (process.argv[1] && import.meta.filename === process.argv[1]) {
  process.exitCode = await main(process.argv.slice(2));
}
