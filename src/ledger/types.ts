// The ledger's item, states and move table (step 02). Written by Claude.
// queued → triaged → fixing → fixed → reviewing → approved → pr_open → gate_wait → merged
// triaged → rejected; reviewing → fixing; gate_wait → fixing; any non-final → needs_you
export type State = "queued" | "triaged" | "fixing" | "fixed" | "reviewing" | "approved" | "pr_open" | "gate_wait" | "merged" | "rejected" | "needs_you";
export const FINAL_STATES: readonly State[] = ["merged", "rejected", "needs_you"];
const NEXT: Readonly<Record<State, readonly State[]>> = {
  queued: ["triaged"], triaged: ["fixing", "rejected"], fixing: ["fixed"], fixed: ["reviewing"],
  reviewing: ["approved", "fixing"], approved: ["pr_open"], pr_open: ["gate_wait"], gate_wait: ["merged", "fixing"],
  merged: [], rejected: [], needs_you: [],
};
export const isFinal = (s: State): boolean => FINAL_STATES.includes(s);
export const canMove = (from: State, to: State): boolean => NEXT[from].includes(to) || (to === "needs_you" && !isFinal(from));

export interface NewItem {
  id: string; sonarKey: string; lane: "fix" | "coverage"; rule?: string | undefined; file: string; line?: number | undefined;
  /** Neighbouring reported lines fixed together; `line` is the first. */
  lines?: number[];
  severity?: string | undefined; message: string; effort?: string | undefined; costUsd?: number;
}
export interface HistoryEntry { ts: string; from: State; to: State; note?: string; stepId?: string }
export interface Item extends NewItem {
  state: State; attempts: number; history: HistoryEntry[]; tirionSessions: string[]; costUsd: number;
  pr?: number; branch?: string; baseSha?: string; gateWaitSince?: string; lastStepId?: string; reason?: string;
}
