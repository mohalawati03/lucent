import type { Locale } from "@/i18n/config"
import { displayName } from "@/lib/format"
import { orgDisplayName, type OrgContext } from "@/lib/org"

import type { PortalIdentity, PortalKind } from "./identity"

/**
 * THE PORTAL'S CHROME — the WorkspaceChrome-equivalent, assembled from what a
 * portal request legitimately holds and nothing else.
 *
 * A NEW type rather than a widened `WorkspaceChrome`, deliberately. That type
 * carries `userId`, `avatarUrl`, `propertyRole` and `isReadOnly`, and every one
 * of the four is a staff fact:
 *
 *   userId        a portal person has no public.users row and no profile route
 *   avatarUrl     users.avatar_url is staff-only; tenants/owners have no face
 *   propertyRole  a role out of users.roles — synthesising one for a tenant is
 *                 precisely how a portal would start being handed staff
 *                 affordances, so it is absent rather than faked
 *   isReadOnly    the subscription flag that makes the OFFICE refuse writes;
 *                 the portals are read-only by design and must never wear the
 *                 workspace's "your subscription lapsed" banner
 *
 * What is left is exactly the honest set: the office's branding, which this
 * host already shows on its sign-in screen, and the portal person's own name,
 * which they gave the office themselves.
 *
 * The name follows the READER'S language the same way a building's or an
 * owner's does (lib/format displayName), so a landlord is never greeted
 * "Hello, عبدالله!" on an English screen or "مرحبا، Nasser!" on an Arabic one.
 */
export type PortalChrome = {
  orgName: string
  logoUrl: string | null
  /** The wide lockup for the expanded rail's head; null keeps the round mark. */
  logoWideUrl: string | null
  /**
   * Already in the reader's language. Null for a nameless row, and null for a
   * session that resolved to no portal identity at all — the greeting is
   * dropped rather than rendered as "Hello, !".
   */
  personName: string | null
  kind: PortalKind
}

export const portalChrome = (
  org: OrgContext,
  identity: PortalIdentity | null,
  kind: PortalKind,
  locale: Locale,
): PortalChrome => ({
  orgName: orgDisplayName(org, locale),
  logoUrl: org.logoUrl ?? null,
  logoWideUrl: org.logoWideUrl ?? null,
  personName: identity
    ? displayName(identity.nameEn, identity.nameAr, locale) || null
    : null,
  kind: identity?.kind ?? kind,
})
