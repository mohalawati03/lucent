import { LUCENT_ACCENT, LUCENT_PRIMARY } from "@/lib/brand"
import { publicEnv } from "@/lib/env"
import { createAdminClient } from "@/lib/supabase/admin"

/**
 * Host to organisation resolution. Lives beside the Supabase clients rather
 * than in lib/org.ts because the proxy imports it, and the proxy must not pull
 * `next/headers` into the middleware bundle.
 */

export type OrgContext = {
  id: string
  slug: string
  nameEn: string
  nameAr: string
  logoUrl: string | null
  /** The wide horizontal lockup (0039's logo_wide_url, founder note 48): null
   *  until the office uploads one — and also null while the column itself is
   *  not deployed yet, which reads identically on purpose. The expanded rail's
   *  head is the only consumer, and on null it keeps mark-plus-name. */
  logoWideUrl: string | null
  primaryColor: string
  accentColor: string
  /** The white-label ground (0037's background_color, founder note 30): null
   *  until the office chooses one — and also null while the column itself is
   *  not deployed yet, which reads identically on purpose. The layout stamps
   *  the canvas tokens only when this is set, so absence costs nothing. */
  backgroundColor: string | null
  defaultLanguage: "en" | "ar"
  isReadOnly: boolean
  /** The office's public contact, so a portal user has an honest way to reach
   *  them before in-app messaging lands (§10, step 8). Public office details,
   *  not customer data: safe to carry in the branding blob. */
  phone: string | null
  email: string | null
}

/** Set by the proxy on every request; forged values are stripped there. */
export const ORG_CONTEXT_HEADER = "x-lucent-org"

/** The path the browser asked for, so a redirect to /login can come back to it. */
export const REQUEST_PATH_HEADER = "x-lucent-path"

/**
 * The cookie a write to the organisations row leaves behind, carrying the epoch
 * millisecond at which it happened. It is the invalidation channel between the
 * two runtimes, and it exists because there is no other one.
 *
 * The cache below lives in whichever runtime imported this module. The proxy
 * runs in the MIDDLEWARE runtime and its copy is the one that decides the
 * --org-* colours on every page; every save runs in the NODE runtime, a
 * different module instance with a different Map. So forgetOrg() clears a cache
 * the reader never consults, and before this cookie an owner who saved a new
 * brand colour watched the form morph correctly and then watched the very next
 * render pull the OLD palette back over it, for up to a full minute. They
 * concluded, reasonably, that saving had done nothing.
 *
 * The browser is the only party that talks to both runtimes, so it carries the
 * news. stampOrgRevision() in lib/org.ts sets this on the save response; the
 * proxy hands the value to resolveOrgByHost below, which treats any cached copy
 * older than the stamp as a miss. One forced read per instance per save, and the
 * sixty-second fast path is untouched for every other request.
 *
 * It holds no secret and grants nothing — the worst a forged value can ask for
 * is a fresher read of the same row the request was already going to be served —
 * so it is not signed and not httpOnly. What it CAN do, uninvited, is cost a
 * database read per request, and that is bounded in resolveOrgByHost.
 */
export const ORG_REVISION_COOKIE = "lucent_org_rev"

/**
 * Long enough to outlive the save's own redirect chain and the reader's next few
 * clicks on every instance that might still hold a stale copy; short enough that
 * a stamp cannot follow a session around for the rest of the day.
 */
export const ORG_REVISION_MAX_AGE_S = 300

/**
 * The reserved subdomain Lucent's own level-1 admin surface answers on (§11):
 * admin.lucentsuite.com in production, admin.lvh.me locally. It is in
 * RESERVED_SUBDOMAINS below, so it never resolves to a customer org, and the
 * proxy carves it onto ADMIN_PATH_PREFIX before any org lookup runs.
 */
export const ADMIN_SUBDOMAIN = "admin"

/**
 * Every admin page lives under this real path segment (app/admin/**). A Next
 * route group could not disambiguate admin.host/ from {slug}.host/ — both are
 * path `/` and would collide on the root page — so the admin surface has its own
 * prefix, and the proxy rewrites the reserved host onto it. A customer host
 * asking for this prefix is refused there, which is what keeps the surface
 * unreachable from any customer UI.
 */
export const ADMIN_PATH_PREFIX = "/admin"

/**
 * True only for the reserved admin host. Kept beside parseHost() because the
 * proxy needs both and must not pull next/headers into the middleware bundle.
 */
export const isAdminHost = (rawHost: string | null | undefined): boolean => {
  if (!rawHost) return false
  const host = rawHost.toLowerCase().split(":")[0].trim()
  if (!host) return false
  return host === `${ADMIN_SUBDOMAIN}.${publicEnv().rootDomain}`
}

/**
 * Never a workspace slug: `admin` is the platform surface (§11) and the rest
 * are infrastructure names an office must not be able to claim by signing up.
 * The database does not enforce this, so it is enforced on the way in.
 * Exported for the provisioning layer, which refuses these before ever asking
 * the database; 0041's subdomain_is_available() carries a hand-synced copy of
 * this list in SQL — CHANGE THEM TOGETHER.
 */
export const RESERVED_SUBDOMAINS = new Set([
  "admin",
  "api",
  "app",
  "assets",
  "auth",
  "cdn",
  "mail",
  "static",
  "status",
  "www",
])

type HostLookup = { by: "slug" | "domain"; value: string }

/**
 * Local development uses lvh.me, which resolves *.lvh.me to 127.0.0.1 with no
 * hosts-file editing: set NEXT_PUBLIC_ROOT_DOMAIN=lvh.me and open
 * http://demo.lvh.me:3001. In production the root domain is lucentsuite.com.
 */
const parseHost = (rawHost: string | null | undefined): HostLookup | null => {
  if (!rawHost) return null

  const host = rawHost.toLowerCase().split(":")[0].trim()
  if (!host) return null

  const root = publicEnv().rootDomain
  if (host === root) return null

  if (host.endsWith(`.${root}`)) {
    const label = host.slice(0, host.length - root.length - 1)
    if (!label || label.includes(".")) return null
    if (RESERVED_SUBDOMAINS.has(label)) return null
    return { by: "slug", value: label }
  }

  // Anything else is a candidate custom domain (§4), e.g. portal.clientname.om.
  return { by: "domain", value: host }
}

type CacheEntry = {
  value: OrgContext | null
  expiresAt: number
  /**
   * The newest revision stamp this copy is known to reflect: normally the moment
   * it was read from the database, and the stamp itself when that read was
   * forced by one (a copy fetched BECAUSE of a stamp reflects it by definition,
   * whichever way the two clocks disagree).
   */
  freshUpTo: number
  /** Forced-read budget, carried across refetches of the same key. */
  forced: number
  forcedWindowStart: number
}

/**
 * §13: this lookup runs on every single request and must not hit the database
 * each time. The cache is per process, so each serverless instance warms its own
 * copy. Sixty seconds is short enough that nobody notices and long enough that
 * the database never sees the steady-state traffic.
 *
 * A save no longer waits out this TTL: ORG_REVISION_COOKIE above is the
 * invalidation channel, and it reaches every instance the reader touches,
 * because it travels with the reader.
 */
const TTL_MS = 60_000

/** Unknown hosts are cached too, briefly, so a scan cannot become a query flood. */
const MISS_TTL_MS = 10_000

const MAX_ENTRIES = 500

/**
 * A revision stamp arrives on a cookie, so a client can invent one — and an
 * invented one that keeps advancing would turn every request into a database
 * read. It is capped per host: twenty forced reads a minute is far more saves
 * than an owner can make and far less than a flood. Past the cap the ordinary
 * TTL still applies, so the worst case is the behaviour we had before.
 */
const FORCE_WINDOW_MS = 60_000
const MAX_FORCED_PER_WINDOW = 20

/** Clock skew tolerated between the instance that stamped and this one. */
const REVISION_SKEW_MS = 5_000

const cache = new Map<string, CacheEntry>()

/**
 * Read a revision stamp off the cookie value, or null for anything that cannot
 * be one. A stamp from the future would invalidate every read from now until it
 * arrives, and a stamp older than the cookie's own life can no longer be about
 * anything still cached, so both are simply ignored.
 */
export const parseOrgRevision = (raw: string | null | undefined): number | null => {
  if (!raw) return null
  const value = Number(raw)
  if (!Number.isFinite(value)) return null

  const now = Date.now()
  if (value > now + REVISION_SKEW_MS) return null
  if (value < now - ORG_REVISION_MAX_AGE_S * 1000) return null
  return value
}

/** Spend one forced read from this key's budget; false when it is exhausted. */
const spendForcedRead = (entry: CacheEntry, now: number): boolean => {
  if (now - entry.forcedWindowStart >= FORCE_WINDOW_MS) {
    entry.forcedWindowStart = now
    entry.forced = 0
  }
  if (entry.forced >= MAX_FORCED_PER_WINDOW) return false
  entry.forced += 1
  return true
}

/**
 * The whole row, not a column list — deliberately, and for exactly one reason:
 * this read runs under the ADMIN client (no column grants to trip) and it must
 * keep working on a database where 0037 has not landed yet. Naming
 * background_color in a select list turns "the column is not deployed" into a
 * 400 on every request of every workspace, which is a much worse failure than
 * reading a few extra columns into server memory. toContext below copies ONLY
 * the fields OrgContext names, so nothing commercial from the wide row ever
 * reaches the header, the browser, or a log.
 */
type OrgRow = {
  id: string
  slug: string
  name_en: string
  name_ar: string
  logo_url: string | null
  /** Absent from the row entirely until 0039 is applied; optional so reading
   *  it stays honest on both database shapes. */
  logo_wide_url?: string | null
  primary_color: string | null
  accent_color: string | null
  /** Absent from the row entirely until 0037 is applied; optional so reading
   *  it stays honest on both database shapes. */
  background_color?: string | null
  default_language: string
  subscription_status: string
  phone: string | null
  email: string | null
}

type SubscriptionStatus = "trial" | "active" | "past_due" | "read_only" | "cancelled"

/**
 * The raw status stays out of OrgContext: this object is base64'd into a header
 * on every single request, so it carries only what a page actually reads. The
 * billing surface (§11) queries the organisations row directly when it lands.
 */
const toContext = (row: OrgRow): OrgContext => {
  const status = row.subscription_status as SubscriptionStatus

  return {
    id: row.id,
    slug: row.slug,
    nameEn: row.name_en,
    nameAr: row.name_ar,
    logoUrl: row.logo_url,
    // ?? null folds "column not deployed" and "no lockup uploaded" into one
    // honest answer: the square mark and the office's name stand.
    logoWideUrl: row.logo_wide_url ?? null,
    primaryColor: row.primary_color ?? LUCENT_PRIMARY,
    accentColor: row.accent_color ?? LUCENT_ACCENT,
    // ?? null folds "column not deployed" and "not chosen" into one honest
    // answer: the default ground stands.
    backgroundColor: row.background_color ?? null,
    defaultLanguage: row.default_language === "ar" ? "ar" : "en",
    // Matches app.org_is_writable() in 0006_rls.sql: a cancelled organisation
    // keeps full read access so the §11 export stays available, but nothing in
    // the UI may offer to write.
    isReadOnly: status === "read_only" || status === "cancelled",
    phone: row.phone,
    email: row.email,
  }
}

const fetchOrg = async (
  lookup: HostLookup
): Promise<{ org: OrgContext | null; cacheable: boolean }> => {
  const supabase = createAdminClient()
  // select("*"): see the note above OrgRow — it is what keeps this resolver
  // indifferent to whether 0037 has been applied yet.
  const query = supabase.from("organizations").select("*").limit(1)

  const { data, error } = await (lookup.by === "slug"
    ? query.eq("slug", lookup.value)
    : query.eq("custom_domain", lookup.value)
  ).maybeSingle()

  if (error) {
    // A transport blip must not be remembered as "this workspace does not exist".
    console.error("[org:resolve]", lookup.by, lookup.value, error.message)
    return { org: null, cacheable: false }
  }

  return { org: data ? toContext(data as OrgRow) : null, cacheable: true }
}

/**
 * Forget what we know about ONE organisation, so the very next request re-reads
 * it from the database.
 *
 * The TTL above is right for the steady state and wrong for the one moment it
 * is most visible: an owner saves a new brand colour, the form morphs the live
 * page correctly — and then they click through to the dashboard and it is still
 * painted in the old colours, for up to a minute, because the layout resolved
 * the org from this cache. The founder's ask was "saving must re-theme THE
 * WHOLE APP", and a minute of the old palette is not that.
 *
 * Called from the settings actions that write organizations (branding, profile,
 * currency), and honest about what it can reach: the NODE-runtime copy, the one
 * getOrgContext() falls back to when a server action ends in redirect(). It
 * cannot reach the proxy's copy at all — different runtime, different module
 * instance, different Map — which is why it is only half the answer and
 * stampOrgRevision() is the other half.
 *
 * Scans rather than deletes by key because the map is keyed by host (slug or
 * custom domain) and one office can be reachable by both.
 */
export const forgetOrg = (orgId: string): void => {
  for (const [key, entry] of cache) {
    if (entry.value?.id === orgId) cache.delete(key)
  }
}

/**
 * `revision`, when given, is the stamp from ORG_REVISION_COOKIE: "an
 * organisation row was written at this moment, do not serve me anything older".
 * Callers that have no cookie to read pass nothing and get the plain TTL.
 */
export const resolveOrgByHost = async (
  rawHost: string | null | undefined,
  revision?: number | null
): Promise<OrgContext | null> => {
  const lookup = parseHost(rawHost)
  if (!lookup) return null

  const key = `${lookup.by}:${lookup.value}`
  const now = Date.now()
  const hit = cache.get(key)

  if (hit && hit.expiresAt > now) {
    // The steady state, and the overwhelming majority of requests: no save has
    // been announced, or this copy already reflects the one that has.
    if (revision === null || revision === undefined || revision <= hit.freshUpTo) {
      return hit.value
    }
    // A newer save was announced. Refetch — unless this host has already spent
    // its forced-read budget, in which case the TTL is still a correct answer.
    if (!spendForcedRead(hit, now)) return hit.value
  }

  const { org, cacheable } = await fetchOrg(lookup)

  if (cacheable) {
    // Bounded so a scan across random subdomains cannot grow the map without
    // limit. Dropping everything is cheaper than tracking per-entry recency.
    if (cache.size >= MAX_ENTRIES) cache.clear()
    const fetchedAt = Date.now()
    cache.set(key, {
      value: org,
      expiresAt: fetchedAt + (org ? TTL_MS : MISS_TTL_MS),
      freshUpTo: Math.max(fetchedAt, revision ?? 0),
      // Carried, not reset: a budget that its own effect refilled would not be
      // a budget.
      forced: hit?.forced ?? 0,
      forcedWindowStart: hit?.forcedWindowStart ?? fetchedAt,
    })
  }

  return org
}

/**
 * Header values are ISO-8859-1 only and name_ar is Arabic, so the context
 * travels base64-encoded. btoa/atob and TextEncoder exist in both the edge
 * runtime the proxy uses and the Node runtime server components use.
 */
export const encodeOrgContext = (org: OrgContext): string => {
  const bytes = new TextEncoder().encode(JSON.stringify(org))
  let binary = ""
  for (const byte of bytes) binary += String.fromCharCode(byte)
  return btoa(binary)
}

export const decodeOrgContext = (encoded: string | null | undefined): OrgContext | null => {
  if (!encoded) return null

  try {
    const bytes = Uint8Array.from(atob(encoded), (character) => character.charCodeAt(0))
    return JSON.parse(new TextDecoder().decode(bytes)) as OrgContext
  } catch {
    return null
  }
}
