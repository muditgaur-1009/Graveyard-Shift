// Reads policy.yaml (version 2) for the preview, and turns one allowed rule on or
// off for tonight by rewriting only the `disabled:` line under `allow:`. Every
// other line and comment is kept. Written by Claude; Triage (step 06) has its
// own loader and honours `allow.disabled`.

export interface PolicyRule {
  rule: string;
  onlyMessages: string[];
  why: string;
  fix: string;
}

export interface Policy {
  allow: PolicyRule[];
  report: PolicyRule[];
  disabled: string[];
  maxSeverity: string;
  issueTypes: string[];
  reportTypes: string[];
  neverTouch: string[];
}

const SEVERITY = ["INFO", "MINOR", "MAJOR", "CRITICAL", "BLOCKER"];

const strip = (v: string): string => v.replace(/\s+#.*$/, "").trim();
const unquote = (v: string): string => v.replace(/^["']|["']$/g, "");

/** `[a, "b", 'c']` → ["a", "b", "c"]; strings may hold commas inside quotes. */
export function inlineList(v: string): string[] {
  const body = strip(v).replace(/^\[|\]$/g, "");
  const out: string[] = [];
  for (const m of body.matchAll(/"([^"]*)"|'([^']*)'|([^,\s][^,]*)/g)) {
    const item = (m[1] ?? m[2] ?? m[3] ?? "").trim();
    if (item) out.push(item);
  }
  return out;
}

export function parsePolicy(text: string): Policy {
  const policy: Policy = { allow: [], report: [], disabled: [], maxSeverity: "MAJOR", issueTypes: [], reportTypes: [], neverTouch: [] };
  let section = "";
  let rule: PolicyRule | null = null;
  let field: "why" | "fix" | null = null;
  let fieldIndent = 0;

  for (const line of text.split("\n")) {
    if (/^\s*#/.test(line) || !line.trim()) continue;
    const indent = line.length - line.trimStart().length;
    const top = /^([a-z_]+):/.exec(line);
    if (top) {
      section = top[1]!;
      rule = null;
      field = null;
      continue;
    }
    const t = line.trim();
    if (field && rule && indent > fieldIndent && !/^[a-z_]+:/.test(t) && !t.startsWith("- ")) {
      rule[field] = (rule[field] + " " + t).trim();
      continue;
    }
    field = null;
    const item = /^- rule:\s*(\S+)/.exec(t);
    if (item && (section === "allow" || section === "report_only")) {
      rule = { rule: strip(item[1]!), onlyMessages: [], why: "", fix: "" };
      (section === "allow" ? policy.allow : policy.report).push(rule);
      continue;
    }
    const kv = /^([a-z_]+):\s*(.*)$/.exec(t);
    if (kv) {
      const [, key, rawValue] = kv as unknown as [string, string, string];
      const value = strip(rawValue);
      if (rule && indent >= 6 && (key === "why" || key === "fix")) {
        rule[key] = value === ">-" || value === ">" || value === "|" ? "" : unquote(value);
        field = key;
        fieldIndent = indent;
        continue;
      }
      if (rule && key === "only_messages") {
        rule.onlyMessages = inlineList(rawValue);
        continue;
      }
      if (section === "allow" && key === "max_severity") policy.maxSeverity = value;
      if (section === "allow" && key === "issue_types") policy.issueTypes = inlineList(rawValue);
      if (section === "allow" && key === "disabled") policy.disabled = inlineList(rawValue);
      if (section === "report_only" && key === "issue_types") policy.reportTypes = inlineList(rawValue);
      if (key === "rules") rule = null;
      continue;
    }
    if (section === "never_touch" && t.startsWith("- ")) policy.neverTouch.push(unquote(strip(t.slice(2))));
  }
  return policy;
}

/** A never_touch glob as a RegExp: `**` any folders, `*` within a name, `{a,b}` either. */
export function globToRegExp(glob: string): RegExp {
  let re = "";
  for (let i = 0; i < glob.length; i++) {
    const c = glob[i]!;
    if (c === "*" && glob[i + 1] === "*") {
      re += glob[i + 2] === "/" ? "(?:.*/)?" : ".*";
      i += glob[i + 2] === "/" ? 2 : 1;
    } else if (c === "*") re += "[^/]*";
    else if (c === "?") re += "[^/]";
    else if (c === "{") {
      const end = glob.indexOf("}", i);
      re += "(?:" + glob.slice(i + 1, end).split(",").map(s => s.replace(/[.+^$()|[\]\\]/g, "\\$&")).join("|") + ")";
      i = end;
    } else re += c.replace(/[.+^$()|[\]\\]/g, "\\$&");
  }
  return new RegExp(`^${re}$`);
}

export interface IssueLike {
  rule: string;
  severity: string;
  type: string;
  message: string;
  file: string;
}

export type Verdict =
  | { kind: "allow"; entry: PolicyRule }
  | { kind: "disabled"; entry: PolicyRule }
  | { kind: "report"; why: string; rule: string }
  | { kind: "out"; why: string };

const matches = (entry: PolicyRule, issue: IssueLike): boolean =>
  entry.rule === issue.rule && (entry.onlyMessages.length === 0 || entry.onlyMessages.some(m => issue.message.includes(m)));

/** The deterministic half of Triage (step 06), for the dry-run preview. */
export function judge(policy: Policy, issue: IssueLike): Verdict {
  if (policy.reportTypes.includes(issue.type)) return { kind: "report", rule: issue.rule, why: `${issue.type.toLowerCase().replace("_", " ")}: report only` };
  if (policy.neverTouch.some(g => globToRegExp(g).test(issue.file))) return { kind: "out", why: "on the never-touch list" };
  const report = policy.report.find(e => matches(e, issue));
  const allow = policy.allow.find(e => matches(e, issue));
  if (!allow) return report ? { kind: "report", rule: issue.rule, why: report.why } : { kind: "out", why: "rule not in the policy" };
  if (SEVERITY.indexOf(issue.severity) > SEVERITY.indexOf(policy.maxSeverity)) return { kind: "out", why: `severity above ${policy.maxSeverity}` };
  if (policy.issueTypes.length && !policy.issueTypes.includes(issue.type)) return { kind: "out", why: "issue type not allowed" };
  if (policy.disabled.includes(allow.rule)) return { kind: "disabled", entry: allow };
  return { kind: "allow", entry: allow };
}

/** Turn one allowed rule on or off by rewriting only the `disabled:` line under `allow:`. */
export function setRuleEnabled(text: string, rule: string, enabled: boolean): string {
  const policy = parsePolicy(text);
  if (!policy.allow.some(r => r.rule === rule)) throw new Error(`${rule} is not an allowed rule in policy.yaml`);
  const next = new Set(policy.disabled);
  if (enabled) next.delete(rule);
  else next.add(rule);
  const line = `  disabled: [${[...next].sort((a, b) => a.localeCompare(b)).join(", ")}] # turned off for tonight on the dashboard`;
  const lines = text.split("\n");
  let section = "";
  let at = -1;
  let allowAt = -1;
  lines.forEach((l, i) => {
    const top = /^([a-z_]+):/.exec(l);
    if (top) {
      section = top[1]!;
      if (section === "allow") allowAt = i;
    } else if (section === "allow" && /^\s{2}disabled:/.test(l)) at = i;
  });
  if (at >= 0) {
    if (next.size) lines[at] = line;
    else lines.splice(at, 1);
  } else if (next.size) {
    if (allowAt < 0) throw new Error("policy.yaml has no allow: section");
    lines.splice(allowAt + 1, 0, line);
  }
  return lines.join("\n");
}
