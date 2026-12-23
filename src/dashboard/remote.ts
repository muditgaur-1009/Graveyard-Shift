// Read-only clients for GitHub and SonarQube Cloud. Every request is a GET, and
// the tokens stay on the server: they are sent in headers only and never appear
// in an error message. Written by Claude.

export interface HttpResponse {
  ok: boolean;
  status: number;
  json(): Promise<unknown>;
}

export type Fetch = (url: string, init: { headers: Record<string, string>; signal?: AbortSignal }) => Promise<HttpResponse>;

export class RemoteError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

async function getJson(fetch: Fetch, url: string, headers: Record<string, string>, what: string): Promise<unknown> {
  let res: HttpResponse;
  try {
    res = await fetch(url, { headers, signal: AbortSignal.timeout(15_000) });
  } catch {
    throw new RemoteError(`${what} did not answer`, 0);
  }
  if (!res.ok) throw new RemoteError(`${what} answered ${res.status}`, res.status);
  return res.json();
}

// ---------- GitHub ----------

export interface RepoInfo {
  fullName: string;
  fork: boolean;
  parent: string | null;
  defaultBranch: string;
  push: boolean;
}

export async function githubRepo(fetch: Fetch, token: string | undefined, owner: string, repo: string): Promise<RepoInfo> {
  const headers: Record<string, string> = { Accept: "application/vnd.github+json", "X-GitHub-Api-Version": "2022-11-28", "User-Agent": "night-freight-dashboard" };
  if (token) headers.Authorization = `Bearer ${token}`;
  const body = (await getJson(fetch, `https://api.github.com/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}`, headers, "GitHub")) as {
    full_name?: string; fork?: boolean; parent?: { full_name?: string }; default_branch?: string; permissions?: { push?: boolean };
  };
  return {
    fullName: body.full_name ?? `${owner}/${repo}`,
    fork: body.fork === true,
    parent: body.parent?.full_name ?? null,
    defaultBranch: body.default_branch ?? "main",
    push: body.permissions?.push === true,
  };
}

// ---------- SonarQube Cloud ----------

export interface SonarIssue {
  key: string;
  rule: string;
  severity: string;
  type: string;
  component: string;
  line?: number;
  message: string;
  effort?: string;
}

export class Sonar {
  private readonly fetch: Fetch;
  private readonly host: string;
  private readonly headers: Record<string, string>;

  constructor(fetch: Fetch, host: string | undefined, token: string | undefined) {
    this.fetch = fetch;
    this.host = (host || "https://sonarcloud.io").replace(/\/+$/, "");
    this.headers = { Accept: "application/json" };
    if (token) this.headers.Authorization = `Bearer ${token}`;
  }

  private get(path: string, params: Record<string, string | number>): Promise<unknown> {
    const qs = new URLSearchParams(Object.entries(params).map(([k, v]): [string, string] => [k, String(v)])).toString();
    return getJson(this.fetch, `${this.host}/api/${path}?${qs}`, this.headers, "SonarQube");
  }

  async projectExists(key: string): Promise<boolean> {
    try {
      await this.get("components/show", { component: key });
      return true;
    } catch (error) {
      if (error instanceof RemoteError && error.status === 404) return false;
      throw error;
    }
  }

  /** Every open issue on the project's main branch (up to 10 000). */
  async openIssues(key: string): Promise<SonarIssue[]> {
    const out: SonarIssue[] = [];
    for (let p = 1; p <= 20; p++) {
      const body = (await this.get("issues/search", { componentKeys: key, resolved: "false", ps: 500, p })) as {
        total?: number; issues?: SonarIssue[];
      };
      out.push(...(body.issues ?? []));
      if (out.length >= (body.total ?? 0) || !(body.issues ?? []).length) break;
    }
    return out;
  }

  async ruleName(rule: string, organization: string | undefined): Promise<string> {
    try {
      const params: Record<string, string> = { key: rule };
      if (organization) params.organization = organization;
      const body = (await this.get("rules/show", params)) as { rule?: { name?: string } };
      return body.rule?.name ?? rule;
    } catch {
      return rule;
    }
  }

  async measures(key: string): Promise<Record<string, number>> {
    const body = (await this.get("measures/component", {
      component: key,
      metricKeys: "violations,code_smells,bugs,coverage,duplicated_lines_density,sqale_index",
    })) as { component?: { measures?: { metric: string; value?: string }[] } };
    const out: Record<string, number> = {};
    for (const m of body.component?.measures ?? []) {
      const v = Number(m.value);
      if (m.value !== undefined && Number.isFinite(v)) out[m.metric] = v;
    }
    return out;
  }

  async gate(key: string): Promise<string> {
    const body = (await this.get("qualitygates/project_status", { projectKey: key })) as { projectStatus?: { status?: string } };
    return body.projectStatus?.status ?? "NONE";
  }
}
