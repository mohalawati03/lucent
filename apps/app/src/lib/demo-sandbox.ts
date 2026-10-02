import "server-only"

import { createHash, randomBytes, randomUUID, timingSafeEqual } from "node:crypto"

import { cookies } from "next/headers"

import { LANGUAGE_COOKIE, THEME_COOKIE, isThemeChoice } from "@/lib/preferences"
import { createAdminClient } from "@/lib/supabase/admin"
import { demoTemplateSlug } from "@/lib/supabase/org-lookup"
import { createServerSupabase } from "@/lib/supabase/server"
import { serviceRoleKey } from "@/lib/env"

/**
 * THE PRIVATE DEMO (founder, 0046) — the server half.
 *
 * A visitor on demo.<root> picks who to be. The first pick copies the demo
 * office into a sandbox of their own (public.demo_clone_organization) and signs
 * them in as that role's persona inside it; later picks from the same tab walk
 * back into the SAME copy as a different person, so a lease the "manager"
 * signed is on the "tenant's" portal a click later. Nothing a visitor does can
 * reach the demo office itself (0046 freezes it) or another visitor's copy
 * (RLS isolates copies like any two offices).
 *
 * The tab is the unit of life. Its sessionStorage holds a ticket — the copy's
 * id and a secret whose hash the registry keeps — so re-entry after "switch
 * role" works and nothing else can walk in; closing the tab loses the ticket,
 * the page's farewell beacon marks the copy closing, and the reaper deletes it
 * (auth users, uploads, then the organisation) ten minutes later. A hard
 * expiry caps every copy whatever the browser does.
 */

export const DEMO_PERSONAS = ["owner", "manager", "staff", "landlord", "tenant"] as const
export type DemoPersona = (typeof DEMO_PERSONAS)[number]

export const isDemoPersona = (value: unknown): value is DemoPersona =>
  typeof value === "string" && (DEMO_PERSONAS as readonly string[]).includes(value)

/** Where each persona lands. */
export const PERSONA_HOME: Record<DemoPersona, string> = {
  owner: "/",
  manager: "/",
  staff: "/",
  landlord: "/owner",
  tenant: "/portal",
}

export type SandboxTicket = { id: string; secret: string }

/** Three hours: far longer than any demo visit, short enough that an
    abandoned copy never lingers past an afternoon. */
const SANDBOX_LIFETIME_MS = 3 * 60 * 60 * 1000

/** Live copies across all visitors. ~6,000 rows each; the cap is about
    keeping a bot from filling the database, not about capacity. */
const MAX_LIVE_SANDBOXES = 150

/** New copies per visitor address per hour. Switching roles is free. */
const MAX_PER_ADDRESS_PER_HOUR = 8

/** Every persona's auth account lives here. No mailbox exists behind it and
    nothing ever mails it — the channel refuses the domain outright. */
export const SANDBOX_EMAIL_DOMAIN = "demo.lucentsuite.com"

/** The retired read-only persona (lib/demo.ts) still has a users row in the
    template. It is not a person anyone should be in a demo, so it is not
    copied. */
const RETIRED_DEMO_EMAIL = "demo@lucent.om"

/** Every bucket the office's uploads live in; each key starts `${orgId}/`. */
const SANDBOX_BUCKETS = [
  "documents",
  "cheque-images",
  "maintenance-photos",
  "transfer-receipts",
  "org-logos",
  "user-avatars",
  // 0059: a visitor's own listing photos; the template's stay where they are
  "unit-photos",
] as const

const sha256 = (value: string) => createHash("sha256").update(value, "utf8").digest("hex")

/** A visitor's address, peppered so the stored value is useless on its own. */
export const hashAddress = (ip: string): string =>
  sha256(`${sha256(`demo-address:${serviceRoleKey()}`)}:${ip}`)

export type StartFailure = "unavailable" | "busy" | "rateLimited" | "server"

type TemplatePlan = {
  templateId: string
  /** template user id → persona label for their auth account */
  users: { id: string; label: string; name: string }[]
  personas: Partial<Record<DemoPersona, string>>
}

/**
 * Who the demo office's people are, and which of them each persona is. Read
 * fresh per copy under the service key: the template may be re-seeded
 * between visits and the picker must never offer a role nobody can hold.
 */
const loadTemplatePlan = async (): Promise<TemplatePlan | null> => {
  const admin = createAdminClient()
  const { data: template, error } = await admin
    .from("organizations")
    .select("*")
    .eq("slug", demoTemplateSlug())
    .maybeSingle()
  if (error || !template) {
    console.error("[demo:plan] template not found", error?.message)
    return null
  }
  const row = template as { id: string; is_demo?: boolean; demo_sandbox?: boolean }
  if (row.is_demo !== true || row.demo_sandbox === true) {
    console.error("[demo:plan] the template is not flagged is_demo (0043) — refusing to copy it")
    return null
  }

  const [users, roles, owners, shares, tenants, contracts] = await Promise.all([
    admin.from("users").select("id, email, name, is_active, created_at").eq("org_id", row.id),
    admin.from("user_product_roles").select("user_id, role").eq("org_id", row.id),
    admin
      .from("owners")
      .select("id, portal_user_id, name_en")
      .eq("org_id", row.id)
      .not("portal_user_id", "is", null)
      .is("deleted_at", null),
    admin.from("building_owners").select("owner_id").eq("org_id", row.id).is("ended_at", null),
    admin
      .from("tenants")
      .select("id, portal_user_id, created_at")
      .eq("org_id", row.id)
      .not("portal_user_id", "is", null)
      .is("deleted_at", null)
      .order("created_at"),
    admin
      .from("contracts")
      .select("tenant_id")
      .eq("org_id", row.id)
      .eq("status", "active")
      .is("deleted_at", null),
  ])

  const roleOf = new Map(
    ((roles.data ?? []) as { user_id: string; role: string }[]).map((r) => [r.user_id, r.role])
  )
  const office = ((users.data ?? []) as {
    id: string
    email: string | null
    name: string | null
    is_active: boolean
    created_at: string
  }[])
    .filter((u) => u.is_active && roleOf.has(u.id) && u.email?.toLowerCase() !== RETIRED_DEMO_EMAIL)
    .sort((a, b) => a.created_at.localeCompare(b.created_at))

  const personas: Partial<Record<DemoPersona, string>> = {}
  const planUsers: TemplatePlan["users"] = []
  let extra = 0
  for (const user of office) {
    const role = roleOf.get(user.id) as "owner" | "manager" | "staff"
    let label: string
    if (!personas[role]) {
      personas[role] = user.id
      label = role
    } else {
      extra += 1
      label = `${role}${extra + 1}`
    }
    planUsers.push({ id: user.id, label, name: user.name ?? label })
  }

  // The landlord with the most buildings makes the richest owner portal.
  const shareCount = new Map<string, number>()
  for (const s of (shares.data ?? []) as { owner_id: string }[]) {
    shareCount.set(s.owner_id, (shareCount.get(s.owner_id) ?? 0) + 1)
  }
  const landlord = ((owners.data ?? []) as { id: string; portal_user_id: string; name_en: string }[])
    .sort(
      (a, b) =>
        (shareCount.get(b.id) ?? 0) - (shareCount.get(a.id) ?? 0) || a.name_en.localeCompare(b.name_en)
    )[0]
  if (landlord) {
    personas.landlord = landlord.portal_user_id
    planUsers.push({ id: landlord.portal_user_id, label: "landlord", name: landlord.name_en })
  }

  // A tenant with a lease in force, so their portal has rent, receipts and a home.
  const leased = new Set(((contracts.data ?? []) as { tenant_id: string }[]).map((c) => c.tenant_id))
  const portalTenants = (tenants.data ?? []) as { id: string; portal_user_id: string }[]
  const tenant = portalTenants.find((t) => leased.has(t.id)) ?? portalTenants[0]
  if (tenant) {
    personas.tenant = tenant.portal_user_id
    planUsers.push({ id: tenant.portal_user_id, label: "tenant", name: "Tenant" })
  }

  return { templateId: row.id, users: planUsers, personas }
}

let personaCache: { at: number; value: DemoPersona[] } | null = null

/** Personas the template can actually offer (a role with nobody in it is
    hidden). Cached for a minute: the picker renders often, the template
    changes only when Lucent re-seeds it. */
export const availablePersonas = async (): Promise<DemoPersona[]> => {
  if (personaCache && Date.now() - personaCache.at < 60_000) return personaCache.value
  const plan = await loadTemplatePlan()
  const value = plan ? DEMO_PERSONAS.filter((persona) => plan.personas[persona]) : []
  if (value.length > 0) personaCache = { at: Date.now(), value }
  return value
}

const deleteAuthUsers = async (ids: string[]) => {
  const admin = createAdminClient()
  await Promise.all(
    ids.map(async (id) => {
      const { error } = await admin.auth.admin.deleteUser(id)
      // Already gone is the answer a retried teardown expects.
      if (error && !/not.?found/i.test(error.message)) {
        console.error("[demo:teardown] auth user", id, error.message)
      }
    })
  )
}

/**
 * Copy the demo office into a new sandbox. Returns the ticket the tab keeps,
 * or why not. Never throws: every failure is one of four honest answers the
 * picker can say out loud.
 */
export const createSandbox = async (
  ip: string
): Promise<{ ok: true; ticket: SandboxTicket } | { ok: false; code: StartFailure }> => {
  const admin = createAdminClient()
  const ipHash = hashAddress(ip)

  // Tidy first: a visitor arriving is the cheapest moment to reap a few.
  await reapSandboxes(5).catch((caught) => console.error("[demo:reap:opportunistic]", caught))

  // GET with a count, never HEAD: a HEAD request carries no body, so on a
  // database without 0046 it comes back with neither rows nor an error, and
  // the visitor would get as far as minting accounts before anything noticed.
  const [live, mine] = await Promise.all([
    admin.from("demo_sandboxes").select("sandbox_org_id", { count: "exact" }).limit(1),
    admin
      .from("demo_sandboxes")
      .select("sandbox_org_id", { count: "exact" })
      .eq("ip_hash", ipHash)
      .gte("created_at", new Date(Date.now() - 60 * 60 * 1000).toISOString())
      .limit(1),
  ])
  if (live.error) {
    // 42P01 / PGRST205: 0046 is not applied yet — the demo is simply not open.
    console.error("[demo:create] registry unavailable", live.error.code, live.error.message)
    return { ok: false, code: "unavailable" }
  }
  if ((live.count ?? 0) >= MAX_LIVE_SANDBOXES) return { ok: false, code: "busy" }
  if ((mine.count ?? 0) >= MAX_PER_ADDRESS_PER_HOUR) return { ok: false, code: "rateLimited" }

  const plan = await loadTemplatePlan()
  if (!plan || plan.users.length === 0) return { ok: false, code: "unavailable" }

  const orgId = randomUUID()
  const short = orgId.replace(/-/g, "").slice(0, 16)
  const secret = randomBytes(32).toString("base64url")

  // One auth account per person in the copy, each carrying the copy's id in
  // app_metadata — the claim the proxy resolves the demo host from. Created
  // confirmed and passwordless: they are only ever entered by a minted link.
  const minted: { templateId: string; authId: string }[] = []
  try {
    // allSettled, not all: when one account fails the others may still be in
    // flight, and every one that lands must be known to the cleanup below.
    const settled = await Promise.allSettled(
      plan.users.map(async (user) => {
        const { data, error } = await admin.auth.admin.createUser({
          email: `${user.label}.${short}@${SANDBOX_EMAIL_DOMAIN}`,
          email_confirm: true,
          app_metadata: { demo_sandbox: orgId, demo_persona: user.label },
          user_metadata: { name: user.name },
        })
        if (error || !data.user) throw new Error(error?.message ?? "no user returned")
        return { templateId: user.id, authId: data.user.id }
      })
    )
    for (const outcome of settled) {
      if (outcome.status === "fulfilled") minted.push(outcome.value)
    }
    const failed = settled.find((outcome) => outcome.status === "rejected")
    if (failed) throw (failed as PromiseRejectedResult).reason

    const userMap = Object.fromEntries(minted.map((r) => [r.templateId, r.authId]))
    const personas = Object.fromEntries(
      Object.entries(plan.personas).map(([persona, templateId]) => [persona, userMap[templateId!]])
    )

    const { error } = await admin.rpc("demo_clone_organization", {
      p_template: plan.templateId,
      p_org: orgId,
      p_slug: `demo-${short}`,
      p_users: userMap,
      p_personas: personas,
      p_expires_at: new Date(Date.now() + SANDBOX_LIFETIME_MS).toISOString(),
      p_entry_secret_hash: sha256(secret),
      p_ip_hash: ipHash,
    })
    if (error) throw new Error(`${error.code ?? ""} ${error.message}`)
  } catch (caught) {
    console.error("[demo:create]", caught instanceof Error ? caught.message : caught)
    await deleteAuthUsers(minted.map((m) => m.authId))
    return { ok: false, code: "server" }
  }

  return { ok: true, ticket: { id: orgId, secret } }
}

type RegistryRow = {
  sandbox_org_id: string
  personas: Record<string, string> | null
  entry_secret_hash: string
  expires_at: string
  auth_user_ids: string[] | null
}

const readRegistry = async (sandboxId: string): Promise<RegistryRow | null> => {
  if (!/^[0-9a-f-]{36}$/i.test(sandboxId)) return null
  const admin = createAdminClient()
  const { data, error } = await admin
    .from("demo_sandboxes")
    .select("sandbox_org_id, personas, entry_secret_hash, expires_at, auth_user_ids")
    .eq("sandbox_org_id", sandboxId)
    .maybeSingle()
  if (error) {
    console.error("[demo:registry]", error.message)
    return null
  }
  return (data as RegistryRow | null) ?? null
}

/**
 * Whether a tab's ticket opens its copy: the copy exists, has not expired, and
 * the secret hashes to what the registry keeps. Constant-time compare.
 */
export const ticketOpens = async (ticket: SandboxTicket): Promise<boolean> => {
  if (typeof ticket?.secret !== "string" || ticket.secret.length < 16) return false
  const row = await readRegistry(ticket.id)
  if (!row || new Date(row.expires_at).getTime() <= Date.now()) return false
  const presented = Buffer.from(sha256(ticket.secret), "hex")
  const stored = Buffer.from(row.entry_secret_hash, "hex")
  return presented.length === stored.length && timingSafeEqual(presented, stored)
}

/**
 * Sign this browser in as a persona inside a copy. The link is MINTED, never
 * mailed (admin.generateLink dispatches nothing), and verified on the spot,
 * which writes the session cookies onto this action's response. The persona's
 * language and theme are then set to what the visitor is looking at, so an
 * English reader walking in as an Arabic-speaking owner stays in English.
 */
export const enterAsPersona = async (sandboxId: string, persona: DemoPersona): Promise<boolean> => {
  const row = await readRegistry(sandboxId)
  const userId = row?.personas?.[persona]
  if (!row || !userId) return false

  const admin = createAdminClient()
  const { data: found, error: findError } = await admin.auth.admin.getUserById(userId)
  const email = found?.user?.email
  if (findError || !email) {
    console.error("[demo:enter] persona account missing", persona, findError?.message)
    return false
  }

  const { data: link, error: linkError } = await admin.auth.admin.generateLink({
    type: "magiclink",
    email,
  })
  const tokenHash = link?.properties?.hashed_token
  if (linkError || !tokenHash) {
    console.error("[demo:enter] could not mint a link", linkError?.message)
    return false
  }

  const supabase = await createServerSupabase()
  // Leave whichever persona this browser was before; the copy stays.
  await supabase.auth.signOut({ scope: "local" }).catch(() => undefined)
  const { error: verifyError } = await supabase.auth.verifyOtp({
    type: "magiclink",
    token_hash: tokenHash,
  })
  if (verifyError) {
    console.error("[demo:enter] could not verify the minted link", verifyError.message)
    return false
  }

  // Office personas have a users row whose preferences outrank the cookie;
  // align it with what the visitor is reading now. Portal personas read the
  // cookie directly and have no row to align.
  const jar = await cookies()
  const language = jar.get(LANGUAGE_COOKIE)?.value
  const theme = jar.get(THEME_COOKIE)?.value
  const patch: Record<string, string> = { last_seen_at: new Date().toISOString() }
  if (language === "en" || language === "ar") patch.language = language
  if (isThemeChoice(theme)) patch.theme = theme
  await admin.from("users").update(patch).eq("id", userId)

  return true
}

/** The tab's heartbeat — 'alive' on every page, 'closing' from the farewell beacon. */
export const touchSandbox = async (sandboxId: string, state: "alive" | "closing"): Promise<void> => {
  const admin = createAdminClient()
  const { error } = await admin.rpc("demo_touch_sandbox", { p_org: sandboxId, p_state: state })
  if (error) console.error("[demo:touch]", state, error.message)
}

/** Every object under the copy's prefix, in every bucket, walked recursively. */
const listUploads = async (bucket: string, prefix: string, depth = 0): Promise<string[]> => {
  if (depth > 4) return []
  const admin = createAdminClient()
  const { data, error } = await admin.storage.from(bucket).list(prefix, { limit: 1000 })
  if (error || !data) return []
  const keys: string[] = []
  for (const entry of data) {
    const path = `${prefix}/${entry.name}`
    // A folder has no id in Supabase's listing.
    if (entry.id === null || entry.id === undefined) {
      keys.push(...(await listUploads(bucket, path, depth + 1)))
    } else {
      keys.push(path)
    }
  }
  return keys
}

const removeUploads = async (sandboxId: string) => {
  const admin = createAdminClient()
  for (const bucket of SANDBOX_BUCKETS) {
    const keys = await listUploads(bucket, sandboxId)
    if (keys.length === 0) continue
    const { error } = await admin.storage.from(bucket).remove(keys)
    if (error) console.error("[demo:teardown] uploads", bucket, error.message)
  }
}

/**
 * End one copy now: its uploads, then its auth accounts, then the
 * organisation (which cascades to every row it owns, the registry row with
 * it). Ordered so a failure half-way leaves the registry row for the next
 * sweep to finish, never an orphan nobody can find.
 */
export const endSandbox = async (sandboxId: string): Promise<void> => {
  const row = await readRegistry(sandboxId)
  if (!row) return
  await removeUploads(sandboxId)
  await deleteAuthUsers(row.auth_user_ids ?? [])
  const admin = createAdminClient()
  const { error } = await admin.rpc("demo_delete_sandbox", { p_org: sandboxId })
  if (error) console.error("[demo:teardown] organisation", sandboxId, error.message)
}

/** The reaper: every copy past its hours, or whose tab said goodbye ten minutes ago. */
export const reapSandboxes = async (limit = 25): Promise<number> => {
  const admin = createAdminClient()
  const { data, error } = await admin.rpc("demo_expired_sandboxes", { p_limit: limit })
  if (error) {
    // Pre-0046 the function is not there; nothing to reap.
    if (error.code !== "42883" && error.code !== "PGRST202") {
      console.error("[demo:reap]", error.message)
    }
    return 0
  }
  const rows = (data ?? []) as { sandbox_org_id: string }[]
  for (const row of rows) {
    await endSandbox(row.sandbox_org_id)
  }
  return rows.length
}
