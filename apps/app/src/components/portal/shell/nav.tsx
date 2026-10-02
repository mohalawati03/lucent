import {
  BanknoteIcon,
  Grid3x3Icon,
  FileTextIcon,
  LayoutDashboardIcon,
  PhoneIcon,
  ReceiptIcon,
  WrenchIcon,
  ZapIcon,
} from "lucide-react"

import { RAIL_GLYPH } from "@/components/workspace/rail-metrics"
import type { RailDestination } from "@/components/workspace/sidebar"

import type { PortalKind } from "./identity"

/**
 * THE TWO PORTALS' DESTINATION LISTS — the only thing about the shared shell
 * that differs between a tenant and a landlord.
 *
 * One table, two rows, and every other file in this folder is kind-agnostic:
 * that is the whole answer to "the two portals drifted apart". Adding a portal
 * surface is a line here and a message key, not a second nav component.
 *
 * The glyphs come out of the STAFF rail's own vocabulary (components/workspace/
 * nav.ts) rather than a second icon set — Receipt is rent, Banknote is money,
 * Zap is utilities, Wrench is maintenance, FileText is documents,
 * LayoutDashboard is the landing — so a tenant who has ever seen the office's
 * screen is reading the same alphabet. Phone is new only because the office's
 * own rail has no "contact us" section to borrow from; it is the glyph the
 * contact page already carries.
 *
 * `exact` on the two landings is mandatory and not a nicety: "/portal" is a
 * prefix of "/portal/rent" and "/owner" of "/owner/documents", so without it
 * the first row would stay lit on every page — the same trap "/" has in the
 * staff rail.
 */

type IconType = typeof FileTextIcon

type PortalNavItem = {
  /** A key under `portal.tenant` / `portal.owner` — see messages/{en,ar}.json. */
  key: string
  href: string
  Icon: IconType
  exact?: boolean
}

const PORTAL_NAV: Record<PortalKind, readonly PortalNavItem[]> = {
  tenant: [
    { key: "nav.overview", href: "/portal", Icon: LayoutDashboardIcon, exact: true },
    { key: "nav.rent", href: "/portal/rent", Icon: ReceiptIcon },
    { key: "nav.payments", href: "/portal/payments", Icon: BanknoteIcon },
    { key: "nav.bills", href: "/portal/bills", Icon: ZapIcon },
    { key: "nav.documents", href: "/portal/documents", Icon: FileTextIcon },
    { key: "nav.maintenance", href: "/portal/maintenance", Icon: WrenchIcon },
    { key: "nav.contact", href: "/portal/contact", Icon: PhoneIcon },
  ],
  owner: [
    { key: "nav.portfolio", href: "/owner", Icon: LayoutDashboardIcon, exact: true },
    { key: "nav.documents", href: "/owner/documents", Icon: FileTextIcon },
    { key: "nav.contact", href: "/owner/contact", Icon: PhoneIcon },
  ],
  // 0062: the availability grid, and nothing else — a developer sees
  // availability, not the office.
  developer: [{ key: "nav.availability", href: "/developer", Icon: Grid3x3Icon }],
}

/** What `getTranslations("portal.tenant" | "portal.owner")` hands back. */
export type PortalTranslate = (key: string) => string

/**
 * The rail's rows. Flat lists — seven and three — so no cluster is owed: the
 * staff rail groups fourteen destinations because fourteen is a wall, and three
 * behind a menu would be a menu hiding a menu.
 */
export const portalDestinations = (
  kind: PortalKind,
  t: PortalTranslate,
): RailDestination[] =>
  PORTAL_NAV[kind].map((item) => ({
    kind: "link" as const,
    href: item.href,
    label: t(item.key),
    exact: item.exact,
    icon: <item.Icon className={RAIL_GLYPH} aria-hidden />,
  }))

/**
 * The header's "where you are" list, built from the SAME table as the rail so
 * the two can never name different sections.
 *
 * One entry the rail does not carry rides along in each portal, because a
 * person lands there and the header should not fall back to the office's name
 * when they do: the tenant's pay screen (reached from Rent, never a nav row),
 * and — for the landlord — a NON-exact "/owner", which is what lights
 * "Portfolio" over a single building's drill-down while leaving the rail's own
 * exact row honestly dark.
 */
export const portalTitleRoutes = (
  kind: PortalKind,
  t: PortalTranslate,
): { href: string; label: string; exact?: boolean }[] => [
  ...PORTAL_NAV[kind].map((item) => ({
    href: item.href,
    label: t(item.key),
    exact: item.exact,
  })),
  ...(kind === "tenant"
    ? [{ href: "/portal/pay", label: t("pay.title") }]
    : kind === "owner"
      ? [{ href: "/owner", label: t("nav.portfolio") }]
      : []),
]
