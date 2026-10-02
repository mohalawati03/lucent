export type Row = Record<string, unknown>

/**
 * Insert order: every table follows the tables it references, so a seed run
 * never needs deferred foreign keys or a second update pass. Self-references
 * inside one table — a renewal pointing at the contract it replaced, a bounced
 * cheque pointing at its replacement — are ordered by orderByDependency().
 */
export const TABLE_ORDER = [
  "organizations",
  "org_settings",
  "org_products",
  "users",
  "user_product_roles",
  "owners",
  "tenants",
  "buildings",
  "building_owners",
  "units",
  // 0059-0062: the sales side, after the units and owners it names and
  // before the contracts (nothing there points back at it)
  "developers",
  "developer_buildings",
  "unit_sale_listings",
  "unit_sale_offers",
  "sale_commissions",
  "unit_owners",
  "unit_availability_log",
  "buyers",
  "buyer_activities",
  "contracts",
  "cheques",
  "rent_charges",
  "payments",
  "payment_allocations",
  "expenses",
  "utility_bills",
  "maintenance_requests",
  "documents",
  "notifications",
  "invitations",
  "unit_count_snapshots",
  "subscription_invoices",
  "subscription_invoice_lines",
  "audit_log",
] as const

export type TableName = (typeof TABLE_ORDER)[number]

export type RowBag = Record<TableName, Row[]>

export const emptyRowBag = (): RowBag =>
  Object.fromEntries(TABLE_ORDER.map((table) => [table, [] as Row[]])) as RowBag

/**
 * A staff or portal identity. Against PGlite these ids are inserted verbatim;
 * against a real project Supabase mints its own and the world is remapped, so
 * nothing may depend on the value beyond it being consistent within a run.
 */
export type AuthUser = {
  id: string
  email: string
  name: string
}

export type SeedWorld = {
  label: string
  /** Organisation slugs this world owns — a reset deletes exactly these. */
  slugs: string[]
  orgIds: string[]
  authUsers: AuthUser[]
  rows: RowBag
}

/**
 * building_owners carries a deferred constraint trigger requiring active
 * shares to sum to 100, so every row for a building must land in one
 * statement. PostgREST gives each insert its own transaction, which makes
 * chunking this table a guaranteed failure rather than a slow path.
 */
export const ATOMIC_TABLES: readonly TableName[] = ["building_owners", "unit_owners"]
