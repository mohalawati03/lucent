/**
 * THE TWO MODULES (0071). An office's plan decides which side of the product
 * it SEES — "hide the other module entirely; don't show locked features" —
 * and Lucent's admin can arrange both (the FAQ's "we arrange both", and the
 * demo office, which shows everything).
 *
 *   sales   the listings register, buyers, commissions, developers and their
 *           portal, the public listings site
 *   rental  tenants, owners, contracts, payments, cheques, expenses,
 *           utilities, maintenance, the owner and tenant portals
 *
 * Buildings and units serve both: a selling office lists the same stock. This
 * file is dependency-free on purpose — the proxy imports it, and the proxy must
 * not pull a component's icons into the middleware bundle.
 */

export type OrgModule = "rental" | "sales"

export const ALL_MODULES: readonly OrgModule[] = ["rental", "sales"]

const RENTAL_SEGMENTS = new Set([
  "utilities",
  "maintenance",
  "owners",
  "tenants",
  "contracts",
  "payments",
  "cheques",
  "expenses",
  // the reports are the rental ledger's: rent roll, collections, cheques,
  // expenses, vacancy
  "reports",
  // the tenant's and the landlord's portals
  "portal",
  "owner",
])

const SALES_SEGMENTS = new Set([
  "sales",
  "buyers",
  "commissions",
  "developers",
  // the developer's portal and the office's public listings site
  "developer",
  "listings",
])

/** The module a path belongs to, by its first segment; null for what both share. */
export const moduleForPath = (path: string): OrgModule | null => {
  const segment = path.split("/")[1] ?? ""
  if (RENTAL_SEGMENTS.has(segment)) return "rental"
  if (SALES_SEGMENTS.has(segment)) return "sales"
  return null
}

/**
 * What an office sees: its plan's module, or both when Lucent arranged both.
 * Anything unreadable — a row from before 0071, a plan this build does not
 * know — shows everything rather than hiding an office's own work from it.
 */
export const modulesFor = (plan: unknown, bothModules: unknown): OrgModule[] =>
  bothModules === true || (plan !== "rental" && plan !== "sales") ? [...ALL_MODULES] : [plan]

export const hasModule = (modules: readonly OrgModule[] | undefined, wanted: OrgModule): boolean =>
  !modules || modules.includes(wanted)
