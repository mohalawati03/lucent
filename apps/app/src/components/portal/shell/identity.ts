import { cache } from "react"

import { getPortalDeveloper, getPortalOwner, getPortalTenant } from "@/lib/auth"
import { getRequestPath } from "@/lib/org"

/**
 * WHO IS ASKING, on a portal request — resolved ONCE for the shared shell.
 *
 * The staff shell can call requireSessionUser() and be done; a portal cannot.
 * A tenant and a landlord have no public.users row at all (they are reached
 * through tenants.portal_user_id / owners.portal_user_id), so "who is this and
 * which portal are they in" is two different questions with two different
 * resolvers, and the shell has to answer both before it can draw a rail.
 *
 * NOTHING HERE WIDENS ANYTHING. getPortalTenant() and getPortalOwner() are the
 * app's own guards, unchanged: each reads its own table filtered on
 * `portal_user_id = auth.uid()`, is cross-checked against the resolved host's
 * organisation (§15), sits behind the portal RLS policies, is cache()d for the
 * request, and returns null rather than throwing for a caller who is not one.
 * Asking both is therefore exactly as much as asking either — a person who is
 * not a landlord gets null from the landlord resolver, the same null the
 * landlord portal's own guard would give them — and the inner layouts'
 * requirePortalTenant()/requirePortalOwner() calls stay free off the cache.
 *
 * This function is NOT a guard and must never be used as one. It answers "what
 * shall the chrome say", nothing more; the redirects still live in the inner
 * layouts and the security boundary is still RLS.
 */

export type PortalKind = "tenant" | "owner" | "developer"

export type PortalIdentity = {
  kind: PortalKind
  /** tenants.id or owners.id — a record id, never an auth user id. */
  id: string
  nameEn: string
  nameAr: string | null
}

/** Where each portal's "home" lives, for the greeting and the rail's exact row. */
export const PORTAL_HOME: Record<PortalKind, string> = {
  tenant: "/portal",
  owner: "/owner",
  developer: "/developer",
}

/**
 * The URL's opinion, used ONLY to break a tie and to dress the shell when no
 * identity resolves at all. A person can legitimately be both a tenant and a
 * landlord of the same office, and in that case the rail they want is the one
 * for the door they walked through. The header is absent on the renders Next
 * serves inside a server action's 303 (see lib/org.ts), which is why this is a
 * hint with a fallback and never a decision on its own.
 */
const kindFromPath = (raw: string | null): PortalKind | null => {
  if (!raw) return null
  const path = raw.split("?")[0]
  if (path === "/owner" || path.startsWith("/owner/")) return "owner"
  if (path === "/portal" || path.startsWith("/portal/")) return "tenant"
  if (path === "/developer" || path.startsWith("/developer/")) return "developer"
  return null
}

export const resolvePortalIdentity = cache(async (): Promise<PortalIdentity | null> => {
  const hint = kindFromPath(await getRequestPath())

  // The common case costs ONE query: the door they walked through is asked
  // first, and both resolvers are cache()d, so the fallback below is free.
  if (hint === "tenant") {
    const tenant = await getPortalTenant()
    if (tenant) return { kind: "tenant", id: tenant.id, nameEn: tenant.nameEn, nameAr: tenant.nameAr }
  }
  if (hint === "owner") {
    const owner = await getPortalOwner()
    if (owner) return { kind: "owner", id: owner.id, nameEn: owner.nameEn, nameAr: owner.nameAr }
  }
  // 0062: a developer's login. Asked only at its own door: a developer is
  // never also a tenant or a landlord through this resolver.
  if (hint === "developer") {
    const developer = await getPortalDeveloper()
    if (developer) return { kind: "developer", id: developer.id, nameEn: developer.nameEn, nameAr: developer.nameAr }
  }

  const [tenant, owner] = await Promise.all([getPortalTenant(), getPortalOwner()])
  if (tenant) return { kind: "tenant", id: tenant.id, nameEn: tenant.nameEn, nameAr: tenant.nameAr }
  if (owner) return { kind: "owner", id: owner.id, nameEn: owner.nameEn, nameAr: owner.nameAr }
  return null
})

/**
 * What the shell should DRESS AS. Identity wins; with no identity — signed in
 * as somebody who is neither a tenant nor a landlord of this host — the URL
 * decides, so the half-second before the inner layout's guard redirects them
 * shows a coherent shell rather than a broken one.
 */
export const resolvePortalShell = cache(
  async (): Promise<{ identity: PortalIdentity | null; kind: PortalKind }> => {
    const identity = await resolvePortalIdentity()
    if (identity) return { identity, kind: identity.kind }
    return { identity: null, kind: kindFromPath(await getRequestPath()) ?? "tenant" }
  },
)
