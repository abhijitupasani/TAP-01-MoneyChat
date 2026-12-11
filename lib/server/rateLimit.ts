import "server-only";

// Lightweight per-instance sliding-window limiter to curb accidental bursts/bots.
// Note: in multi-instance serverless, pair with upstream edge/WAF rate limiting if needed.
const buckets = new Map<string, number[]>();

export function checkRateLimit(key: string, maxRequests = 30, windowMs = 60_000): boolean {
  const now = Date.now();
  const hits = (buckets.get(key) ?? []).filter((ts) => now - ts < windowMs);
  if (hits.length >= maxRequests) {
    buckets.set(key, hits);
    return false;
  }
  hits.push(now);
  buckets.set(key, hits);
  return true;
}
