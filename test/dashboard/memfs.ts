// An in-memory file system for the dashboard's tests.
import type { FsDeps } from "../../src/dashboard/data.ts";

export function memFs(files: Record<string, string> = {}): FsDeps & { files: Map<string, string>; writes: string[] } {
  const map = new Map(Object.entries(files));
  const writes: string[] = [];
  const dirs = () => {
    const out = new Set<string>();
    for (const p of map.keys()) {
      const parts = p.split("/");
      for (let i = 1; i < parts.length; i++) out.add(parts.slice(0, i).join("/"));
    }
    return out;
  };
  return {
    files: map,
    writes,
    readFile: async p => {
      const v = map.get(p);
      if (v === undefined) throw Object.assign(new Error(`ENOENT ${p}`), { code: "ENOENT" });
      return v;
    },
    writeFile: async (p, t) => {
      writes.push(p);
      map.set(p, t);
    },
    rename: async (a, b) => {
      const v = map.get(a);
      if (v === undefined) throw new Error(`ENOENT ${a}`);
      map.delete(a);
      map.set(b, v);
    },
    readdir: async p => {
      const names = new Set<string>();
      for (const k of map.keys()) if (k.startsWith(p + "/")) names.add(k.slice(p.length + 1).split("/")[0]!);
      if (!names.size && !dirs().has(p)) throw new Error(`ENOENT ${p}`);
      return [...names];
    },
    stat: async p => {
      if (map.has(p)) return { size: map.get(p)!.length, mtimeMs: 1, isDirectory: false };
      if (dirs().has(p)) return { size: 0, mtimeMs: p.length, isDirectory: true };
      throw new Error(`ENOENT ${p}`);
    },
    mkdir: async () => {},
  };
}
