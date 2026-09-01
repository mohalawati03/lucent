/**
 * A best-effort fixed-window rate limiter for the PUBLIC /s/[token] surface
 * (§8.15: the one no-login route, so it must not become a free oracle for
 * hammering random 64-hex strings). Keyed by client IP, counted per window.
 *
 * Deliberately in-memory: the app has no shared cache or Redis in this step, so
 * the limit is per server instance and resets on redeploy. That is honest about
 * what it is — a brake on a single abusive client, not a distributed quota — and
 * it is enough here because the token is already ~244 bits unguessable, so this
 * only has to stop volume, not guessing. A real deployment behind several
 * instances would move this to a shared store.
 */

type Window = { count: number; resetAt: number }

const WINDOW_MS = 60_000
const MAX_PER_WINDOW = 60

const hits = new Map<string, Window>()

// Keep the map from growing without bound under a spray of distinct IPs: sweep
// expired windows opportunistically whenever it gets large.
const sweep = (now: number) => {
  if (hits.size < 5_000) return
  for (const [key, w] of hits) if (w.resetAt <= now) hits.delete(key)
}

/** True when this client is within its budget for the current window. */
export const allowShareRequest = (clientKey: string): boolean => {
  const now = Date.now()
  sweep(now)
  const existing = hits.get(clientKey)
  if (!existing || existing.resetAt <= now) {
    hits.set(clientKey, { count: 1, resetAt: now + WINDOW_MS })
    return true
  }
  existing.count += 1
  return existing.count <= MAX_PER_WINDOW
}

/** The client IP the proxy forwards, or a stable fallback so a missing header
 *  shares one bucket rather than escaping the limit entirely. Typed on just the
 *  `get` reader so it accepts both a `Headers` (the webhook route) and next/headers'
 *  read-only `ReadonlyHeaders` (a server action) without a cast. */
export const clientKeyFromHeaders = (headers: {
  get(name: string): string | null
}): string =>
  headers.get("x-real-ip") ??
  headers.get("x-forwarded-for")?.split(",")[0].trim() ??
  "unknown"
