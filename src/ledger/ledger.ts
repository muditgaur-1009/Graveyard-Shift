// One durable record of every work item (step 02). Written by Claude.
import { appendFileSync, mkdirSync, rmSync } from "node:fs";
import { join } from "node:path";
import { readJson, writeJsonAtomic } from "../state/atomic.ts";
import { canMove, isFinal } from "./types.ts";
import type { HistoryEntry, Item, NewItem, State } from "./types.ts";

export interface MoveOptions { note?: string; stepId?: string; patch?: Partial<Item> }
const SET_ONCE = ["baseSha", "branch", "pr", "gateWaitSince"] as const;
export const checkpointPath = (dir: string, id: string): string => join(dir, "checkpoints", `${encodeURIComponent(id)}.json`);

export function openLedger(dir: string, deps: { now: () => Date } = { now: () => new Date() }) {
  mkdirSync(dir, { recursive: true });
  const file = join(dir, "ledger.json");
  const items: Item[] = readJson<{ items: Item[] }>(file, { items: [] }).items;
  const save = () => writeJsonAtomic(file, { items });
  const get = (id: string) => items.find(i => i.id === id);
  const lastMove = (i: Item) => Date.parse(i.history.at(-1)?.ts ?? "") || 0;
  const inFlight = () => items.filter(i => !isFinal(i.state) && i.state !== "queued").sort((a, b) => lastMove(a) - lastMove(b));
  return {
    get,
    list: (filter?: (i: Item) => boolean) => (filter ? items.filter(filter) : [...items]),
    add(list: readonly NewItem[]): number {
      const fresh = list.filter((n, k) => !get(n.id) && list.findIndex(m => m.id === n.id) === k);
      for (const n of fresh) items.push({ ...n, state: "queued", attempts: 0, history: [], tirionSessions: [], costUsd: n.costUsd ?? 0 });
      if (fresh.length) save();
      return fresh.length;
    },
    move(id: string, to: State, opts: MoveOptions = {}): { replayed: boolean } {
      const item = get(id);
      if (!item) throw new Error(`no ledger item ${id}`);
      if (opts.stepId && opts.stepId === item.lastStepId) return { replayed: true };
      if (!canMove(item.state, to)) throw new Error(`illegal move for ${id}: ${item.state} → ${to}`);
      const entry: HistoryEntry = {
        ts: deps.now().toISOString(), from: item.state, to,
        ...(opts.note ? { note: opts.note } : {}), ...(opts.stepId ? { stepId: opts.stepId } : {}),
      };
      const patch = { ...opts.patch };
      for (const key of SET_ONCE) if (item[key] !== undefined) delete patch[key];
      Object.assign(item, patch);
      item.state = to;
      if (to === "fixing") item.attempts++;
      if (opts.stepId) item.lastStepId = opts.stepId;
      item.history.push(entry);
      save();
      appendFileSync(join(dir, "ledger-moves.jsonl"), JSON.stringify({ id, ...entry }) + "\n");
      return { replayed: false };
    },
    nextQueued: (lane?: Item["lane"]) => items.find(i => i.state === "queued" && (!lane || i.lane === lane)),
    counts(): Partial<Record<State, number>> {
      const out: Partial<Record<State, number>> = {};
      for (const i of items) out[i.state] = (out[i.state] ?? 0) + 1;
      return out;
    },
    spentUsd: () => items.reduce((a, i) => a + i.costUsd, 0),
    inFlight,
    recoverInFlight(): Item[] {
      for (const i of items) if (isFinal(i.state)) rmSync(checkpointPath(dir, i.id), { force: true });
      return inFlight();
    },
  };
}
export type Ledger = ReturnType<typeof openLedger>;
