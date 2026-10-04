import {
  ArrowDownUpIcon,
  BanknoteIcon,
  Building2Icon,
  ChartColumnIcon,
  CreditCardIcon,
  DoorOpenIcon,
  FileTextIcon,
  HandCoinsIcon,
  HandshakeIcon,
  HardHatIcon,
  LandmarkIcon,
  LayoutDashboardIcon,
  ReceiptIcon,
  SettingsIcon,
  TagIcon,
  UserSearchIcon,
  UsersIcon,
  WrenchIcon,
  ZapIcon,
} from "lucide-react"

import type { ProductRole } from "@/lib/auth"
import { hasModule, moduleForPath, type OrgModule } from "@/lib/modules"

/** The shape every nav glyph has. Same spelling as status-chip's icon type. */
type IconType = typeof Building2Icon

export type NavItem = {
  /** Message key under the `property` namespace. */
  key: string
  href: string
  /** The rail is icon+label (§5), so an item without a glyph is not an item. */
  Icon: IconType
  /** Absent means every role holding a workspace role sees it. */
  roles?: ProductRole[]
  /** Index items whose href prefixes every sibling highlight only on their own
   *  route (NavLink `exact`), so Overview does not stay lit on every page. */
  exact?: boolean
}

/** The module an item belongs to (0071): the same table the proxy enforces. */
const moduleOf = (item: NavItem): OrgModule | null => moduleForPath(item.href)

/**
 * THE RAIL'S STRUCTURE (§5).
 *
 * Fourteen destinations in one undifferentiated column was the "busy" the brief
 * names. They are the same fourteen routes, in five CLUSTERS a reader can aim
 * at without reading every label: where you land, the property itself, the
 * people attached to it, the money, and the office's own machinery. Nothing is
 * added and nothing is renamed — this is grouping, not new surface.
 *
 * The clusters are separated by THE LEDGER RULE and carry no headings: a
 * heading per group would put five more strings in the quietest column in the
 * product, and the hairline already says "different kind of thing". Only routes
 * that exist appear here; anything gated to managers and owners carries
 * `roles`, since staff hold data entry only and see no financial reports (§2).
 */
export const propertyNavGroups: NavItem[][] = [
  [
    // The workspace root IS the dashboard; exact keeps Overview from staying lit
    // on every page, since "/" prefixes every route in the app.
    { key: "overview", href: "/", exact: true, Icon: LayoutDashboardIcon },
  ],
  [
    { key: "nav.buildings", href: "/buildings", Icon: Building2Icon },
    { key: "nav.units", href: "/units", Icon: DoorOpenIcon },
    // Staff+: utility bills are unit-scoped data entry (§8.7). The cross-unit list
    // is a place to find unpaid bills; per-bill amounts show, but no money TOTAL
    // is exposed on this staff surface (§2).
    { key: "nav.utilities", href: "/utilities", Icon: ZapIcon },
    // Staff+: managing a maintenance request (assign, status, cost, billable) is
    // data entry (§2). This is also the dashboard queue's "maintenance open"
    // forward link. A single request's cost is not a financial total.
    { key: "nav.maintenance", href: "/maintenance", Icon: WrenchIcon },
  ],
  [
    { key: "nav.owners", href: "/owners", Icon: LandmarkIcon },
    { key: "nav.tenants", href: "/tenants", Icon: UsersIcon },
    { key: "nav.contracts", href: "/contracts", Icon: FileTextIcon },
  ],
  [
    // Staff+: recording a payment is data entry and staff retain SELECT on
    // payments (§2); the money TOTALS on the list are gated to managers inside
    // the page, not on the nav.
    { key: "nav.payments", href: "/payments", Icon: BanknoteIcon },
    // Manager+ only: after 0011 staff hold no SELECT on cheques, so the whole
    // management surface is manager+ (§2), and the nav mirrors that. Both roles
    // are listed because navFor matches by exact role, not by rank.
    {
      key: "nav.cheques",
      href: "/cheques",
      roles: ["manager", "owner"],
      Icon: CreditCardIcon,
    },
    // Manager+ only: an expense is a charge against a landlord's money and the
    // input to the owner statement (§8.6), so 0006 gates expenses at manager+ for
    // both read and write; the nav mirrors that, like cheques.
    {
      key: "nav.expenses",
      href: "/expenses",
      roles: ["manager", "owner"],
      Icon: ReceiptIcon,
    },
  ],
  [
    // The sales side (the website's /sales page). Every agent works the register
    // and the buyers, and sees their own commission lines (0059's policies do the
    // narrowing); which developers see which buildings is a manager's decision.
    { key: "nav.sales", href: "/sales", Icon: TagIcon },
    { key: "nav.buyers", href: "/buyers", Icon: UserSearchIcon },
    { key: "nav.commissions", href: "/commissions", Icon: HandCoinsIcon },
    {
      key: "nav.developers",
      href: "/developers",
      roles: ["manager", "owner"],
      Icon: HardHatIcon,
    },
  ],
  [
    // Manager+ only: the financial reports suite (§8.9). Reports are financial, so
    // staff see none of them (§2); both roles are listed because navFor matches by
    // exact role, not rank, and the route guards with requireProductRole again.
    {
      key: "nav.reports",
      href: "/reports",
      roles: ["manager", "owner"],
      Icon: ChartColumnIcon,
    },
    { key: "nav.importExport", href: "/import", Icon: ArrowDownUpIcon },
    // Team and account settings (§8.12): manager+ reaches Team; the org-profile
    // and numbering tabs inside are owner-only and guard themselves. Both roles
    // are listed because navFor matches by exact role, not by rank.
    {
      key: "nav.settings",
      href: "/settings",
      roles: ["manager", "owner"],
      Icon: SettingsIcon,
    },
  ],
]

/** Flat, in rail order: what the top bar's page title matches a path against. */
export const propertyNav: NavItem[] = propertyNavGroups.flat()

/**
 * The items one role may reach, in an office that sees `modules` (0071): the
 * other module is hidden entirely, never shown locked. No list means "both",
 * so a caller that predates the plans keeps the whole rail.
 */
export const navFor = (items: NavItem[], role: ProductRole | null, modules?: readonly OrgModule[]) =>
  role === null
    ? []
    : items.filter((item) => {
        if (item.roles && !item.roles.includes(role)) return false
        const side = moduleOf(item)
        return side === null || hasModule(modules, side)
      })

/**
 * The rail's groups for one role, with any group the role empties dropped —
 * otherwise a staff member gets a hairline with nothing under it where the
 * financial cluster would have been.
 */
export const navGroupsFor = (role: ProductRole | null, modules?: readonly OrgModule[]): NavItem[][] =>
  propertyNavGroups
    .map((group) => navFor(group, role, modules))
    .filter((group) => group.length > 0)

/*
 * THE RAIL'S SECOND READING (founder, this session): fourteen tabs were still
 * too many even clustered, so the rail now shows FIVE — Overview, then four
 * groups, then Settings — and each group opens its sections in a small menu
 * beside the rail. Nothing is removed: the same fourteen routes stand behind
 * the five, role-gated exactly as before. The mobile drawer and everything
 * else that wants the flat list keeps navGroupsFor above.
 */
export type RailEntry =
  | { kind: "link"; item: NavItem }
  | { kind: "cluster"; key: string; Icon: IconType; items: NavItem[] }

const itemByHref = new Map(propertyNavGroups.flat().map((item) => [item.href, item]))

/* SIX entries besides Overview... no — six INCLUDING Overview (founder, this
   session): Overview, three groups, Maintenance on its own, and Reports &
   data. Maintenance left the grab-bag because it is the one section the
   office opens every day, and a daily door should not hide behind a menu. */
const CLUSTER_PLAN: { key: string; Icon: IconType; hrefs: string[] }[] = [
  { key: "nav.groupProperties", Icon: Building2Icon, hrefs: ["/buildings", "/units", "/utilities"] },
  { key: "nav.groupPeople", Icon: UsersIcon, hrefs: ["/owners", "/tenants"] },
  { key: "nav.groupMoney", Icon: BanknoteIcon, hrefs: ["/contracts", "/payments", "/cheques", "/expenses"] },
  // The sales module: listings, the customers looking to buy, commissions and
  // the developers whose buildings the office sells.
  { key: "nav.groupSales", Icon: HandshakeIcon, hrefs: ["/sales", "/buyers", "/commissions", "/developers"] },
]
const SOLO_AFTER_CLUSTERS = ["/maintenance"]
const DATA_CLUSTER = { key: "nav.groupData", Icon: ChartColumnIcon, hrefs: ["/reports", "/import"] }

export const railEntriesFor = (role: ProductRole | null, modules?: readonly OrgModule[]): RailEntry[] => {
  const overview = itemByHref.get("/")
  const settings = itemByHref.get("/settings")
  const entries: RailEntry[] = []
  if (overview) entries.push({ kind: "link", item: overview })
  for (const plan of CLUSTER_PLAN) {
    const items = navFor(
      plan.hrefs.map((href) => itemByHref.get(href)).filter((x): x is NavItem => Boolean(x)),
      role,
      modules
    )
    if (items.length) entries.push({ kind: "cluster", key: plan.key, Icon: plan.Icon, items })
  }
  for (const href of SOLO_AFTER_CLUSTERS) {
    const solo = itemByHref.get(href)
    if (solo && navFor([solo], role, modules).length) entries.push({ kind: "link", item: solo })
  }
  {
    const items = navFor(
      DATA_CLUSTER.hrefs.map((href) => itemByHref.get(href)).filter((x): x is NavItem => Boolean(x)),
      role,
      modules
    )
    if (items.length)
      entries.push({ kind: "cluster", key: DATA_CLUSTER.key, Icon: DATA_CLUSTER.Icon, items })
  }
  if (settings && navFor([settings], role).length) entries.push({ kind: "link", item: settings })
  return entries
}
