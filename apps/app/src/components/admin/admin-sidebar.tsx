import {
  BellIcon,
  Building2Icon,
  ContactIcon,
  HandshakeIcon,
  InboxIcon,
  LayoutDashboardIcon,
  MapPinnedIcon,
  ScanSearchIcon,
  UserMinusIcon,
} from "lucide-react"
import { getTranslations } from "next-intl/server"

import { RAIL_GLYPH } from "@/components/workspace/rail-metrics"
import { WorkspaceSidebar, type RailDestination } from "@/components/workspace/sidebar"

/**
 * THE PLATFORM DESK'S RAIL — which is the WORKSPACE'S rail, wearing the admin's
 * own list. Modelled line for line on portal/shell/portal-sidebar.tsx, and for
 * the same reason: a lookalike rail rebuilt beside the real one is exactly how
 * two shells stop matching, so this is a short call into the ONE rail file.
 *
 * What differs is data and permission, which is what should differ:
 *
 *   destinations  the admin surface's four sections, labelled from admin.nav —
 *                 the SAME keys the retired tab strip used, so no word changes
 *   orgName       the adminAuth brand string; there is no client org here
 *   logo          null both ways: the LucentMark flower stands at the rail's
 *                 head, which on Lucent's own desk is finally honest
 *   userName      the admin's email — the old header's email line, folded into
 *                 the user menu's name block at the rail's foot
 *   roleLabel     "Platform admin", never a staff role: an admin holds no
 *                 property role and none is synthesised
 *   showGuide     off: the tour walks staff header controls this shell mounts
 *                 none of
 *   profileHref   null: the platform desk has no profile route
 */
export const AdminSidebar = async ({
  brand,
  email,
}: {
  brand: string
  email: string
}) => {
  const [t, tChrome] = await Promise.all([
    getTranslations("admin.nav"),
    getTranslations("admin.chrome"),
  ])

  const destinations: RailDestination[] = [
    {
      kind: "link",
      href: "/admin",
      label: t("overview"),
      icon: <LayoutDashboardIcon className={RAIL_GLYPH} aria-hidden />,
      // "/admin" prefixes every route on this surface; without exact the
      // Overview circle would stay lit on all four pages.
      exact: true,
    },
    {
      kind: "link",
      href: "/admin/prospects",
      label: t("prospects"),
      // 0052: the sales pipeline — offices before they are clients, so it
      // stands just above the clients themselves
      icon: <ContactIcon className={RAIL_GLYPH} aria-hidden />,
    },
    {
      kind: "link",
      href: "/admin/map",
      label: t("map"),
      // 0067: the field survey of Oman's buildings — where prospects come from
      icon: <MapPinnedIcon className={RAIL_GLYPH} aria-hidden />,
    },
    {
      kind: "link",
      href: "/admin/organizations",
      label: t("organizations"),
      icon: <Building2Icon className={RAIL_GLYPH} aria-hidden />,
    },
    {
      kind: "link",
      href: "/admin/cancellations",
      label: t("cancellations"),
      icon: <UserMinusIcon className={RAIL_GLYPH} aria-hidden />,
    },
    {
      kind: "link",
      href: "/admin/review",
      label: t("review"),
      // 0066: the quiet account-review flags — questions, never accusations
      icon: <ScanSearchIcon className={RAIL_GLYPH} aria-hidden />,
    },
    {
      kind: "link",
      href: "/admin/subscribers",
      label: t("subscribers"),
      icon: <InboxIcon className={RAIL_GLYPH} aria-hidden />,
    },
    {
      kind: "link",
      href: "/admin/affiliates",
      label: t("affiliates"),
      icon: <HandshakeIcon className={RAIL_GLYPH} aria-hidden />,
    },
    {
      kind: "link",
      href: "/admin/notifications",
      label: t("notifications"),
      icon: <BellIcon className={RAIL_GLYPH} aria-hidden />,
    },
  ]

  return (
    <WorkspaceSidebar
      chrome={{
        orgName: brand,
        logoUrl: null,
        logoWideUrl: null,
        userName: email,
        avatarUrl: null,
      }}
      destinations={destinations}
      navLabel={tChrome("navLabel")}
      roleLabel={tChrome("roleLabel")}
      showGuide={false}
      profileHref={null}
    />
  )
}
