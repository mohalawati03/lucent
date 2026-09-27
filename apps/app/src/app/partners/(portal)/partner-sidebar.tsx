import {
  LayoutDashboardIcon,
  UserRoundIcon,
  UsersRoundIcon,
  WalletIcon,
} from "lucide-react"
import { getTranslations } from "next-intl/server"

import { RAIL_GLYPH } from "@/components/workspace/rail-metrics"
import { WorkspaceSidebar, type RailDestination } from "@/components/workspace/sidebar"

import { partnerSignOut } from "../actions"

/**
 * THE PARTNER'S RAIL — the WORKSPACE'S rail, wearing the partner's own list,
 * modelled on admin-sidebar.tsx and the portals' sidebar for the same reason:
 * a lookalike rail rebuilt beside the real one is how two shells stop
 * matching, so this is a short call into the ONE rail file.
 *
 *   destinations  the partner's three pages, then their details after the
 *                 same deliberate breath the office's Settings row takes
 *   orgName       "Lucent Partners"; there is no office on this host
 *   logo          null both ways: the Lucent flower heads the rail
 *   userName      the partner's name, in the user menu's name block
 *   roleLabel     "Lucent partner" — a partner holds no property role
 *   showGuide     off: the tour walks staff header controls this shell lacks
 *   profileHref   the partner's details page, from the user menu as well
 *   signOut       the partner's own: this browser only, back to /partners/login
 */
export const PartnerSidebar = async ({ name }: { name: string }) => {
  const t = await getTranslations("partners")

  const destinations: RailDestination[] = [
    {
      kind: "link",
      href: "/partners",
      label: t("nav.dashboard"),
      icon: <LayoutDashboardIcon className={RAIL_GLYPH} aria-hidden />,
      // "/partners" prefixes every page here; without exact it would stay lit.
      exact: true,
    },
    {
      kind: "link",
      href: "/partners/referrals",
      label: t("nav.referrals"),
      icon: <UsersRoundIcon className={RAIL_GLYPH} aria-hidden />,
    },
    {
      kind: "link",
      href: "/partners/payouts",
      label: t("nav.payouts"),
      icon: <WalletIcon className={RAIL_GLYPH} aria-hidden />,
    },
    {
      kind: "link",
      href: "/partners/profile",
      label: t("nav.profile"),
      icon: <UserRoundIcon className={RAIL_GLYPH} aria-hidden />,
      spacedAbove: true,
    },
  ]

  return (
    <WorkspaceSidebar
      chrome={{
        orgName: t("brand"),
        logoUrl: null,
        logoWideUrl: null,
        userName: name,
        avatarUrl: null,
      }}
      destinations={destinations}
      navLabel={t("nav.label")}
      roleLabel={t("nav.role")}
      showGuide={false}
      profileHref="/partners/profile"
      signOutAction={partnerSignOut}
    />
  )
}
