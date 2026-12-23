// The Reviewer's no-model check for `rename-call` fixes: only the reported lines may
// change, and only by turning a global parseInt/parseFloat into Number.*.
// Written by Claude after a trial where wrong fixes passed every test.
const GLOBAL_CALL = /(?<![\w$.])(parseInt|parseFloat)(?=\s*\()/g;
export const renameCalls = (line: string): string => line.replace(GLOBAL_CALL, "Number.$1");

/** Why the change is wrong, or null when it is exactly the allowed one. */
export function checkRename(before: string, after: string, lines: readonly number[]): string | null {
  const a = before.split("\n"), b = after.split("\n");
  if (before === after) return "the file did not change";
  if (a.length !== b.length) return "lines were added or removed";
  const changed = a.flatMap((text, i) => (text === b[i] ? [] : [i + 1]));
  const extra = changed.filter(n => !lines.includes(n));
  if (extra.length) return `line ${extra.join(", ")} changed, but only line ${lines.join(", ")} may`;
  const wrong = lines.filter(n => b[n - 1] !== renameCalls(a[n - 1] ?? ""));
  return wrong.length ? `line ${wrong.join(", ")} is not exactly the original with parseInt/parseFloat → Number.*` : null;
}

/** The reported lines with their neighbours, numbered, the reported ones marked. */
export function snippet(source: string, lines: readonly number[], around = 5): string {
  return source.split("\n").map((text, i) => ({ n: i + 1, text })).filter(l => lines.some(n => Math.abs(l.n - n) <= around))
    .map(l => `${lines.includes(l.n) ? ">" : " "} ${String(l.n).padStart(4)} | ${l.text}`).join("\n");
}

/** The last {...} object in a model's answer; anything unreadable is null, which callers treat as "no". */
export function lastJson(text: string): Record<string, unknown> | null {
  for (const m of [...text.matchAll(/\{[^{}]*\}/g)].reverse()) {
    try { return JSON.parse(m[0]) as Record<string, unknown>; } catch { /* try an earlier one */ }
  }
  return null;
}
