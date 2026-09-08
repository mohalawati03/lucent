import "server-only"

/**
 * Best-effort in-memory rate limit, per serverless instance. Proportionate
 * for a marketing site when combined with the honeypots and DB constraints:
 * a cold start or a second instance forgets the counts, so this is a brake
 * on the casual replay loop, not a wall against a distributed bot — move to
 * shared storage (Upstash/Supabase) only when real abuse shows up.
 *
 * One shared module so the contact form and the PAYMENT action ride the same
 * pattern — the charge action creates real gateway objects and must never be
 * the one public POST without a brake.
 */
const hits = new Map<string, number[]>()

export function isRateLimited(
  key: string,
  { limit, windowMs }: { limit: number; windowMs: number }
): boolean {
  const now = Date.now()
  const recent = (hits.get(key) ?? []).filter((t) => now - t < windowMs)
  if (recent.length >= limit) {
    hits.set(key, recent)
    return true
  }
  recent.push(now)
  hits.set(key, recent)
  return false
}
