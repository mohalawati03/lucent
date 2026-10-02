import { redirect } from "next/navigation"
import { cache } from "react"

import { getOrgContext, getRequestPath } from "@/lib/org"
import { safeReturnPath } from "@/lib/preferences"
import { createServerSupabase } from "@/lib/supabase/server"

export type ProductRole = "owner" | "manager" | "staff"

/**
 * Lucent is a single product: property and rental management. The role rows in
 * user_product_roles and the subscription rows in org_products still carry a
 * product key by schema (they only ever held this one), so the app keeps
 * filtering on it — but the concept is an INTERNAL constant now, never a
 * user-facing choice. Nothing in the interface may surface "products"; anything
 * that needs the key imports it from here.
 */
export const PRODUCT = "property" as const

export type SessionUser = {
  id: string
  email: string
  /**
   * The person's name in the LATIN script — what an English screen, a PDF
   * letterhead and an invoice carry. Required by the row; never null in
   * practice, typed nullable because the column was.
   */
  name: string | null
  /**
   * public.users.name_ar (0036), optional and additive: an ARABIC surface uses
   * it when it is there and falls back to `name` when it is not. Nothing here
   * decides between them — displayName() in lib/format does, so a person, a
   * building and an owner are all named by one rule.
   */
  nameAr: string | null
  /**
   * public.users.avatar_url — the person's own picture, self-writable under
   * users_self_update. Null until they set one; every surface that shows a
   * face falls back to initials rather than to a blank (Phase 6 #10).
   */
  avatarUrl: string | null
  language: "en" | "ar"
  orgId: string
  /** Keyed by product, e.g. { property: "owner" }. Empty for a portal user. */
  roles: Record<string, ProductRole>
  /**
   * Present only when a Lucent platform admin is acting as this user through a
   * live impersonation (§4, §11). The workspace renders an unmistakable banner
   * whenever it is set, and every write the admin attempts is still refused at
   * the database — impersonation is an audited READ-ONLY support view, never a
   * licence to edit a customer's records.
   */
  impersonation?: {
    sessionId: string
    adminUserId: string
    reason: string
    expiresAt: string
  }
}

/** Mirrors app.role_rank() in 0006_rls.sql. Owner outranks manager outranks staff. */
const ROLE_RANK: Record<ProductRole, number> = { owner: 3, manager: 2, staff: 1 }

type UserRow = {
  id: string
  name: string | null
  name_ar: string | null
  email: string | null
  language: string
  org_id: string
  is_active: boolean
  avatar_url: string | null
}

type RoleRow = { product: string; role: ProductRole }

/**
 * The signed-in staff user, or null. Portal users (landlords and tenants) have
 * no public.users row by design, they are reached through owners.portal_user_id
 * and tenants.portal_user_id, so this returns null for them and the portals
 * will need their own resolver when they are built.
 *
 * Cached per request: the locale resolver, the layout and the sidebar all ask,
 * and each call would otherwise be a token revalidation plus two queries.
 */
export const getSessionUser = cache(async (): Promise<SessionUser | null> => {
  const supabase = await createServerSupabase()

  // getUser() revalidates the token with Supabase. getSession() would trust
  // whatever is in the cookie, which the browser can edit.
  const {
    data: { user },
  } = await supabase.auth.getUser()
  if (!user) return null

  const [profile, roles] = await Promise.all([
    supabase
      .from("users")
      .select("id, name, name_ar, email, language, org_id, is_active, avatar_url")
      .eq("id", user.id)
      .maybeSingle(),
    supabase.from("user_product_roles").select("product, role").eq("user_id", user.id),
  ])

  const row = profile.data as UserRow | null

  // A caller with no active office identity of their own may still be a Lucent
  // platform admin acting as a user of THIS host's org through a live
  // impersonation. That path resolves the target user; everyone else (a signed
  // -out visitor, a portal user, a session for another office) is null here.
  if (!row || !row.is_active) {
    return resolveImpersonatedSession(supabase, user.id)
  }

  // §15: the organisation comes from the session and the resolved host, never
  // from the client. A valid session for another office is not a session here,
  // one browser can hold cookies for several workspaces at once.
  const org = await getOrgContext()
  if (org && org.id !== row.org_id) return null

  const roleRows = (roles.data ?? []) as RoleRow[]

  return {
    id: row.id,
    email: row.email ?? user.email ?? "",
    name: row.name,
    nameAr: row.name_ar,
    avatarUrl: row.avatar_url,
    language: row.language === "ar" ? "ar" : "en",
    orgId: row.org_id,
    roles: Object.fromEntries(roleRows.map((entry) => [entry.product, entry.role])),
  }
})

type SupabaseServer = Awaited<ReturnType<typeof createServerSupabase>>

/**
 * The act-as resolver. Runs only when the caller has no office identity of their
 * own, and returns a SessionUser ONLY when three things line up: a host with an
 * org, a live impersonation of THAT org owned by the caller, and a target user
 * to stand in for. Every read below is the caller's own session — the
 * impersonation_sessions self-select policy and the has_support_session() gate
 * the live row opens (0026) are what admit them — so this cannot be spoofed by
 * the client: no row, no context. The org still comes from the resolved host,
 * so an admin's session for org B does nothing on org A's host.
 */
const resolveImpersonatedSession = async (
  supabase: SupabaseServer,
  adminUserId: string
): Promise<SessionUser | null> => {
  const org = await getOrgContext()
  if (!org) return null

  const { data: session } = await supabase
    .from("impersonation_sessions")
    .select("id, target_org_id, target_user_id, reason, expires_at")
    .eq("target_org_id", org.id)
    .is("ended_at", null)
    .gt("expires_at", new Date().toISOString())
    .order("started_at", { ascending: false })
    .limit(1)
    .maybeSingle()

  if (!session) return null

  // Stand in for the named target user, or the org owner when none was named.
  let targetUserId = session.target_user_id as string | null
  if (!targetUserId) {
    const { data: owner } = await supabase
      .from("user_product_roles")
      .select("user_id")
      .eq("org_id", org.id)
      .eq("role", "owner")
      .limit(1)
      .maybeSingle()
    targetUserId = (owner?.user_id as string | undefined) ?? null
  }
  if (!targetUserId) return null

  const [target, targetRoles] = await Promise.all([
    supabase
      .from("users")
      .select("id, name, name_ar, email, language, org_id, is_active, avatar_url")
      .eq("id", targetUserId)
      .maybeSingle(),
    supabase.from("user_product_roles").select("product, role").eq("user_id", targetUserId),
  ])

  const targetRow = target.data as UserRow | null
  if (!targetRow || targetRow.org_id !== org.id) return null

  const roleRows = (targetRoles.data ?? []) as RoleRow[]

  return {
    id: targetRow.id,
    email: targetRow.email ?? "",
    name: targetRow.name,
    nameAr: targetRow.name_ar,
    avatarUrl: targetRow.avatar_url,
    language: targetRow.language === "ar" ? "ar" : "en",
    orgId: org.id,
    roles: Object.fromEntries(roleRows.map((entry) => [entry.product, entry.role])),
    impersonation: {
      sessionId: session.id,
      adminUserId,
      reason: session.reason,
      expiresAt: session.expires_at,
    },
  }
}

const redirectToLogin = async (): Promise<never> => {
  const path = safeReturnPath(await getRequestPath(), "")

  // safeReturnPath already rejected everything that could redirect off-site; an
  // empty return means it refused, and the person lands on a bare /login.
  if (path) redirect(`/login?next=${encodeURIComponent(path)}`)
  redirect("/login")
}

/**
 * The exit a portal guard takes when it cannot resolve the caller to an owner or
 * tenant of this host. That null hides two very different people:
 *
 *   - Nobody signed in (or a session for another host): send them to sign in.
 *
 *   - An OFFICE user of THIS host who wandered onto a portal URL (a manager
 *     clicking /owner). Sending them to /login loops forever: LoginPage
 *     sees their live session, redirects to `next`, the portal guard rejects them
 *     again, back to /login — ERR_TOO_MANY_REDIRECTS. They are not a portal user,
 *     but the office dashboard IS theirs, so send them there once. No data leaks
 *     either way (the portal views are RLS-scoped); this is purely the difference
 *     between a clean landing and a redirect storm.
 *
 * Shared by both portal guards so the owner and tenant sides behave identically.
 */
const redirectPortalOutsider = async (): Promise<never> => {
  const user = await getSessionUser()
  if (user) redirect("/")
  return redirectToLogin()
}

export const requireSessionUser = async (): Promise<SessionUser> => {
  const user = await getSessionUser()
  if (user) return user
  return redirectToLogin()
}

/**
 * The landlord and tenant portals are not staff surfaces: a portal user has no
 * public.users row, so getSessionUser() cannot see them and every guard built
 * on it would lock out the very people the portals are for. This proves only
 * that SOME Supabase session exists, which is enough that the URLs are not
 * world-readable, and what that session may actually read is already decided by
 * the portal policies in 0006_rls.sql.
 *
 * The real resolver, auth.uid() to owners.portal_user_id or
 * tenants.portal_user_id, with the entity it resolves to handed to the page,
 * is build step 8 and replaces this function.
 */
export const requirePortalSession = async (): Promise<void> => {
  const supabase = await createServerSupabase()

  // getUser() revalidates with Supabase; getSession() would trust the cookie.
  const {
    data: { user },
  } = await supabase.auth.getUser()
  if (!user) await redirectToLogin()
}

/**
 * The signed-in TENANT, resolved from the session and nothing the client sends.
 * A tenant has no public.users row (getSessionUser returns null for them); they
 * are reached through tenants.portal_user_id = auth.uid(). This is the real
 * resolver the requirePortalSession stub promised: auth.uid() to the tenants
 * row, cross-checked against the host's organisation.
 *
 * Isolation is proven twice over. The select filters on portal_user_id, but even
 * an unfiltered read would return only this tenant: tenants_portal_select (0006)
 * admits a tenants row solely when its id is in app.tenant_ids_for_current_user(),
 * which is `portal_user_id = auth.uid()`. There is no id from the URL or the body
 * anywhere on this path, so a tenant can never name another tenant. The org then
 * comes from the resolved host, never the session (§15): one browser can hold a
 * portal identity in several offices at once, and only the office whose host was
 * dialled is the one being visited, so a tenant of another office reaching this
 * host is refused rather than shown a foreign home.
 *
 * Cached per request: the layout guard, the section pages and the context
 * loader all ask, and each call is otherwise a token revalidation plus a query.
 */
export type PortalTenant = {
  id: string
  orgId: string
  nameEn: string
  nameAr: string | null
}

type TenantRow = {
  id: string
  org_id: string
  name_en: string
  name_ar: string | null
}

export const getPortalTenant = cache(async (): Promise<PortalTenant | null> => {
  const supabase = await createServerSupabase()

  // getUser() revalidates the token with Supabase; getSession() would trust the
  // cookie the browser can edit.
  const {
    data: { user },
  } = await supabase.auth.getUser()
  if (!user) return null

  const { data } = await supabase
    .from("tenants")
    .select("id, org_id, name_en, name_ar")
    .eq("portal_user_id", user.id)
    .is("deleted_at", null)

  const rows = (data ?? []) as TenantRow[]
  if (rows.length === 0) return null

  // §15: the organisation is the resolved host, never the session. A portal
  // identity in another office is not an identity here.
  const org = await getOrgContext()
  const row = org ? rows.find((r) => r.org_id === org.id) : rows[0]
  if (!row) return null
  if (org && row.org_id !== org.id) return null

  return { id: row.id, orgId: row.org_id, nameEn: row.name_en, nameAr: row.name_ar }
})

/** The tenant portal's guard: resolve the tenant, or send an office user to their
 *  dashboard and a stranger to sign in (never into a redirect loop). */
export const requirePortalTenant = async (): Promise<PortalTenant> => {
  const tenant = await getPortalTenant()
  if (tenant) return tenant
  return redirectPortalOutsider()
}

/**
 * The signed-in LANDLORD, resolved from the session and nothing the client sends.
 * The owner-side mirror of getPortalTenant(): a landlord has no public.users row
 * (getSessionUser returns null for them); they are reached through
 * owners.portal_user_id = auth.uid(). This is the real resolver behind the
 * requirePortalSession stub, for the owner portal (§9).
 *
 * Isolation is proven twice over, exactly as for the tenant. The select filters
 * on portal_user_id, but even an unfiltered read would return only this owner:
 * owners_portal_select (0006) admits an owners row solely when its id is in
 * app.owner_ids_for_current_user(), which is `portal_user_id = auth.uid()`. No id
 * from the URL or the body appears anywhere on this path, so an owner can never
 * name another owner. The organisation then comes from the resolved host, never
 * the session (§15): one browser can hold a portal identity in several offices at
 * once, and a landlord of another office reaching this host is refused rather
 * than shown a foreign portfolio.
 *
 * management_fee_percent rides along on the identity because the owner statement
 * (§8.9) applies it to collected rent; carrying it here means the statement and
 * the portfolio agree on one number rather than each re-reading owners.
 *
 * Cached per request: the layout guard, the portfolio page and the context
 * loader all ask, and each call is otherwise a token revalidation plus a query.
 */
export type PortalOwner = {
  id: string
  orgId: string
  nameEn: string
  nameAr: string | null
  managementFeePercent: number
}

type OwnerRow = {
  id: string
  org_id: string
  name_en: string
  name_ar: string | null
  management_fee_percent: number | string | null
}

export const getPortalOwner = cache(async (): Promise<PortalOwner | null> => {
  const supabase = await createServerSupabase()

  // getUser() revalidates the token with Supabase; getSession() would trust the
  // cookie the browser can edit.
  const {
    data: { user },
  } = await supabase.auth.getUser()
  if (!user) return null

  const { data } = await supabase
    .from("owners")
    .select("id, org_id, name_en, name_ar, management_fee_percent")
    .eq("portal_user_id", user.id)
    .is("deleted_at", null)

  const rows = (data ?? []) as OwnerRow[]
  if (rows.length === 0) return null

  // §15: the organisation is the resolved host, never the session. A portal
  // identity in another office is not an identity here.
  const org = await getOrgContext()
  const row = org ? rows.find((r) => r.org_id === org.id) : rows[0]
  if (!row) return null
  if (org && row.org_id !== org.id) return null

  const fee = Number(row.management_fee_percent)
  return {
    id: row.id,
    orgId: row.org_id,
    nameEn: row.name_en,
    nameAr: row.name_ar,
    managementFeePercent: Number.isFinite(fee) ? fee : 0,
  }
})

/** The owner portal's guard: resolve the landlord, or send an office user to their
 *  dashboard and a stranger to sign in (never into a redirect loop). */
export const requirePortalOwner = async (): Promise<PortalOwner> => {
  const owner = await getPortalOwner()
  if (owner) return owner
  return redirectPortalOutsider()
}

export const hasProductRole = (
  user: SessionUser,
  product: string,
  min: ProductRole
): boolean => {
  const role = user.roles[product]
  return role !== undefined && ROLE_RANK[role] >= ROLE_RANK[min]
}

/**
 * Defence in depth on top of RLS, not a replacement for it: a page that forgot
 * this check still cannot read another organisation's rows. What it buys is a
 * clean redirect instead of an empty screen, and a single place to reason about
 * who may open which module.
 *
 * The signed-in-but-not-entitled case lands on the workspace home — the
 * dashboard at / — and ?denied= marks the bounce so the home can say why
 * rather than redirecting silently. Two distinct denials get two distinct
 * notices: a user who holds a role but a lower one (staff opening a manager
 * surface) is told the AREA is limited, via &reason=level, while a user who
 * holds no role at all sees the home's own no-access state (the home never
 * calls this guard, so the bounce cannot loop). forbidden() would be the right
 * primitive but it still needs experimental.authInterrupts in Next 16.
 */
export const requireProductRole = async (
  product: string,
  min: ProductRole
): Promise<SessionUser> => {
  const user = await requireSessionUser()
  if (!hasProductRole(user, product, min)) {
    // A neutral marker, not the product key: the home only checks presence,
    // and the internal 'property' constant must never surface in the URL bar.
    const holdsProduct = hasProductRole(user, product, "staff")
    redirect(`/?denied=1${holdsProduct ? "&reason=level" : ""}`)
  }
  return user
}

/**
 * The signed-in DEVELOPER (0062): a login a property manager invited for one of
 * the office's developers. A developer holds no row access to any table — not
 * even their own membership row — so the resolver asks the one door built for
 * it, public.developer_portal_home(), which answers from auth.uid() alone and
 * refuses anybody who is not a developer's login. As with the other portals,
 * the organisation is the resolved host, never the session (§15): the same
 * person may log in for developers of several offices.
 */
export type PortalDeveloper = {
  id: string
  orgId: string
  nameEn: string
  nameAr: string | null
  showPrices: boolean
  buildings: {
    id: string
    nameEn: string
    nameAr: string | null
    area: string | null
    units: number
    available: number
    reserved: number
    sold: number
  }[]
}

export const getPortalDeveloper = cache(async (): Promise<PortalDeveloper | null> => {
  const supabase = await createServerSupabase()
  const {
    data: { user },
  } = await supabase.auth.getUser()
  if (!user) return null

  const { data, error } = await supabase.rpc("developer_portal_home")
  if (error || !data) return null
  const home = data as {
    developers: { id: string; org_id: string; name_en: string; name_ar: string | null; show_prices: boolean }[]
    buildings: {
      id: string
      org_id: string
      name_en: string
      name_ar: string | null
      area: string | null
      units: number
      available: number
      reserved: number
      sold: number
    }[]
  }
  const org = await getOrgContext()
  if (!org) return null
  const developer = home.developers.find((d) => d.org_id === org.id)
  if (!developer) return null
  return {
    id: developer.id,
    orgId: developer.org_id,
    nameEn: developer.name_en,
    nameAr: developer.name_ar,
    showPrices: home.developers.some((d) => d.org_id === org.id && d.show_prices),
    buildings: home.buildings
      .filter((b) => b.org_id === org.id)
      .map((b) => ({
        id: b.id,
        nameEn: b.name_en,
        nameAr: b.name_ar,
        area: b.area,
        units: Number(b.units),
        available: Number(b.available),
        reserved: Number(b.reserved),
        sold: Number(b.sold),
      })),
  }
})

/** The developer portal's guard: resolve the developer, or send the caller away. */
export const requirePortalDeveloper = async (): Promise<PortalDeveloper> => {
  const developer = await getPortalDeveloper()
  if (developer) return developer
  return redirectPortalOutsider()
}
