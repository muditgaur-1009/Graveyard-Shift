// Cost reporting: parse Tirion's --format result-json output and format dollars.
// Written by Tirion.

/** Parse Tirion's result-json and return the estimated cost in USD, or 0 on any error. */
export function costUsd(resultJson: string): number {
  try {
    const parsed = JSON.parse(resultJson);
    if (typeof parsed !== "object" || parsed === null) return 0;
    
    const usage = parsed.usage as { session?: { estimated_usd_micros?: number } } | undefined;
    if (usage?.session === undefined) return 0;
    
    const value = usage.session.estimated_usd_micros;
    if (typeof value !== "number" || !Number.isFinite(value) || value < 0) return 0;
    
    return value / 1_000_000;
  } catch {
    return 0;
  }
}

/** Format USD as "$0.04" or "<$0.01" for amounts above 0 but under one cent. */
export function formatUsd(usd: number): string {
  if (usd < 0) return "$0.00";
  if (usd === 0) return "$0.00";
  
  const rounded = Number(usd.toFixed(2));
  if (rounded === 0) return "<$0.01";
  return `$${rounded.toFixed(2)}`;
}
