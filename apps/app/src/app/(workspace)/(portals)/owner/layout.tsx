import { requirePortalOwner } from "@/lib/auth"

/**
 * The landlord portal's guard, and nothing else.
 *
 * The shared (portals) shell above now carries everything this layout used to
 * draw: the office mark and logo at the head of the rail (§6 white-label), the
 * language and theme circles, the footer — and, since the shell landed, the
 * NAVIGATION. The pill strip that lived here was the office's rail said twice,
 * forty pixels lower, so it is gone and its component with it
 * (components/portal/shell/nav.tsx is the single source of both portals'
 * destinations now).
 *
 * What is left is the seam that has to stay: requirePortalOwner() resolves the
 * session to an owners row of THIS office or sends them to sign in. Every child
 * page re-resolves the same cached context, so the guard here is the clean
 * redirect, not the security boundary — the owner_portal_* views and
 * owners_portal_select are (§9, 0006/0007). This portal is READ-ONLY: no write
 * control is mounted anywhere beneath it.
 *
 * No wrapper element either: the shell's PORTAL_MEASURE column already holds the
 * page's measure, and each page below sets its own band rhythm the way the
 * office's own pages do.
 */
export default async function OwnerPortalLayout({
  children,
}: {
  children: React.ReactNode
}) {
  await requirePortalOwner()

  return children
}
