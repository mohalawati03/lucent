/**
 * The list entities the workspace exports (§8.10), kept apart from the xlsx
 * builder so a page or a client button can name them without pulling SheetJS
 * into its module graph, the workbook is built only when an export action runs.
 */
export type ExportEntity =
  | "buildings"
  | "units"
  | "owners"
  | "tenants"
  | "shares"
  | "utility_bills"
  | "contracts"
  | "payments"
  | "cheques"
  | "expenses"
  | "maintenance"

/**
 * The current state of a list view, so its export carries the same rows in the
 * same order the office is looking at (§8.10): the units filters change which
 * rows appear, and sort/dir order every list. Computed sorts (a building's
 * occupancy, an owner's building count) have no column to order by and fall back
 * to name, exactly as an unfiltered export always has. `type` and `responsible`
 * are the utility bills list's two extra dimensions; the other entities simply
 * never receive them. The financial registers added the same way each carry
 * their own list's dimensions — a payment's method and received window, an
 * expense's category and billable slice, a cheque's bank and due window, a
 * request's priority — and, like `type`/`responsible`, every field is simply
 * ignored by the entities that never receive it.
 */
export type ExportView = {
  building?: string
  status?: string
  type?: string
  responsible?: string
  method?: string
  category?: string
  priority?: string
  bank?: string
  /** A date window on the column each list is ordered by (received/due/spent). */
  from?: string
  to?: string
  /** The expenses list's owner-billable slice, "1" or "0" exactly as its URL. */
  billable?: string
  sort?: string
  dir?: "asc" | "desc"
}

export const EXPORT_ENTITIES: ExportEntity[] = [
  "buildings",
  "units",
  "owners",
  "tenants",
  "shares",
  "utility_bills",
  "contracts",
  "payments",
  "cheques",
  "expenses",
  "maintenance",
]
