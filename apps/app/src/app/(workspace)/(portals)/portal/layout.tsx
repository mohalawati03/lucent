import { requirePortalTenant } from "@/lib/auth"

/**
 * The tenant portal's guard, and nothing else.
 *
 * This layout used to add the section nav — a scrolling strip of pills — above
 * every tenant page. The shared (portals) shell now carries navigation in the
 * office's own rail (components/portal/shell/nav.tsx), so the strip would be a
 * second copy of the same seven destinations sitting under the first. It is
 * gone, and `components/portal/tenant/portal-nav.tsx` with it.
 *
 * What is left is the thing this file was always really for:
 * requirePortalTenant() resolves the session to a tenants row of THIS office or
 * sends them to sign in. Every child page re-resolves the same cached context,
 * so the guard here is the clean redirect, not the security boundary — RLS is.
 *
 * No wrapper element either. The shell's <main> already gives the page its
 * measure and its scroller, and each page owns the gap between its own bands
 * the way every staff page does.
 */
export default async function TenantPortalLayout({
  children,
}: {
  children: React.ReactNode
}) {
  await requirePortalTenant()

  return <>{children}</>
}
