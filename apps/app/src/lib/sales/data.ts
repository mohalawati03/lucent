import "server-only"

import type { createServerSupabase } from "@/lib/supabase/server"

/**
 * The read layer for a unit's sale side (step: unit sales, Phase 2). Every read
 * here DEGRADES to absence rather than an error, because migration 0044 ships
 * AFTER this code: the sale columns, tables and RPCs are simply not there yet on
 * the live database, and a unit page must render exactly as it always did until
 * the founder applies it. So the first probe — a single column on buildings —
 * decides whether the sale side exists at all, and any Postgres/PostgREST
 * "not deployed" code (a missing column 42703, a missing table 42P01/PGRST205,
 * a missing relationship) is caught and read as "sales are not available yet /
 * hidden", the same null-on-error convention components/admin/data.ts uses for
 * every column generation younger than the code that reads it.
 *
 * NOT ADDED TO THE PAGE'S EXISTING SELECTS ON PURPOSE: naming sale_enabled on
 * the buildings read that also fetches the unit's building name, or sold_at on
 * the units read that drives the whole page, would 42703 the WHOLE of those
 * reads on a pre-0044 database and blank the page. Each sale fact is its own
 * probe here, so a missing column fails only its own probe.
 */

type ServerSupabase = Awaited<ReturnType<typeof createServerSupabase>>

/** The "that is not deployed yet" family, across Postgres and PostgREST. */
const notDeployed = (code: string | null | undefined): boolean =>
  code === "42703" || // undefined_column
  code === "42P01" || // undefined_table
  code === "42883" || // undefined_function
  code === "PGRST202" || // rpc not found in schema cache
  code === "PGRST204" || // column not found in schema cache
  code === "PGRST205" // table not found in schema cache

export type SaleListing = {
  id: string
  saleNumber: string
  status: "for_sale" | "under_offer" | "sold" | "withdrawn"
  askingPriceBaisa: number
  soldPriceBaisa: number | null
  soldAt: string | null
  buyerOwnerId: string | null
  agentName: string | null
  agentPhone: string | null
  commissionPercent: number | null
  notes: string | null
}

export type SaleOffer = {
  id: string
  offerAmountBaisa: number
  offeredAt: string
  buyerName: string | null
  buyerPhone: string | null
  status: "pending" | "accepted" | "rejected" | "withdrawn"
}

export type SaleInstallment = {
  id: string
  seq: number
  dueDate: string
  amountBaisa: number
  amountPaidBaisa: number
  status: "due" | "partially_paid" | "paid" | "waived"
}

export type UnitSales = {
  /** The sale side exists on this database and this building allows selling. */
  enabled: boolean
  listing: SaleListing | null
  offers: SaleOffer[]
  installments: SaleInstallment[]
  /** units.sold_at, read defensively for the "Sold" marker beside the status. */
  soldAt: string | null
}

const num = (value: unknown): number => {
  if (value === null || value === undefined) return 0
  const n = Number(value)
  return Number.isFinite(n) ? n : 0
}

/**
 * Everything the unit page's sale tab needs, or a disabled result when the sale
 * side is not available (pre-0044) or this building does not allow selling. The
 * page shows the tab only when `enabled` is true, so both "not deployed" and
 * "not turned on for this building" collapse to the same quiet absence.
 */
export const loadUnitSales = async (
  supabase: ServerSupabase,
  unitId: string,
  buildingId: string
): Promise<UnitSales> => {
  const disabled: UnitSales = {
    enabled: false,
    listing: null,
    offers: [],
    installments: [],
    soldAt: null,
  }

  // The gate probe. A single column on the building: if it is missing (pre-0044)
  // the whole sale side is hidden; if it is false the office has not switched
  // selling on for this building.
  const gate = await supabase
    .from("buildings")
    .select("sale_enabled")
    .eq("id", buildingId)
    .maybeSingle()
  if (gate.error) {
    if (notDeployed(gate.error.code)) return disabled
    // A real failure (not "not deployed") is still not worth 500-ing a unit page
    // over the sale tab — treat it as hidden and move on.
    return disabled
  }
  if (gate.data?.sale_enabled !== true) return disabled
  return loadUnitSalesUngated(supabase, unitId, null)
}

const loadUnitSalesUngated = async (
  supabase: ServerSupabase,
  unitId: string,
  listingId: string | null
): Promise<UnitSales> => {
  const disabled: UnitSales = {
    enabled: false,
    listing: null,
    offers: [],
    installments: [],
    soldAt: null,
  }

  // The building allows selling and the columns exist. The listing, its offers
  // and its plan are their own reads, each caught: a schema-cache lag on one of
  // the younger tables hides that piece rather than the tab.
  const soldMarker = await supabase
    .from("units")
    .select("sold_at")
    .eq("id", unitId)
    .maybeSingle()
  const soldAt =
    !soldMarker.error && typeof soldMarker.data?.sold_at === "string"
      ? (soldMarker.data.sold_at as string)
      : null

  const listingRes = await supabase
    .from("unit_sale_listings")
    .select(
      "id, sale_number, status, asking_price_baisa, sold_price_baisa, sold_at, buyer_owner_id, agent_name, agent_phone, commission_percent, notes"
    )
    .eq(listingId ? "id" : "unit_id", listingId ?? unitId)
    .is("deleted_at", null)
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle()

  if (listingRes.error) {
    if (notDeployed(listingRes.error.code)) return { ...disabled, enabled: true, soldAt }
    return { ...disabled, enabled: true, soldAt }
  }

  const row = listingRes.data as Record<string, unknown> | null
  if (!row) {
    return { enabled: true, listing: null, offers: [], installments: [], soldAt }
  }

  const listing: SaleListing = {
    id: String(row.id),
    saleNumber: String(row.sale_number ?? ""),
    status: (row.status as SaleListing["status"]) ?? "for_sale",
    askingPriceBaisa: num(row.asking_price_baisa),
    soldPriceBaisa: row.sold_price_baisa == null ? null : num(row.sold_price_baisa),
    soldAt: typeof row.sold_at === "string" ? row.sold_at : null,
    buyerOwnerId: typeof row.buyer_owner_id === "string" ? row.buyer_owner_id : null,
    agentName: typeof row.agent_name === "string" ? row.agent_name : null,
    agentPhone: typeof row.agent_phone === "string" ? row.agent_phone : null,
    commissionPercent:
      row.commission_percent == null ? null : num(row.commission_percent),
    notes: typeof row.notes === "string" ? row.notes : null,
  }

  const [offersRes, installmentsRes] = await Promise.all([
    supabase
      .from("unit_sale_offers")
      .select("id, offer_amount_baisa, offered_at, buyer_name, buyer_phone, status")
      .eq("listing_id", listing.id)
      .is("deleted_at", null)
      .order("offered_at", { ascending: false }),
    supabase
      .from("unit_sale_installments")
      .select("id, seq, due_date, amount_baisa, amount_paid_baisa, status")
      .eq("listing_id", listing.id)
      .is("deleted_at", null)
      .order("seq", { ascending: true }),
  ])

  const offers: SaleOffer[] =
    offersRes.error || !offersRes.data
      ? []
      : (offersRes.data as Record<string, unknown>[]).map((o) => ({
          id: String(o.id),
          offerAmountBaisa: num(o.offer_amount_baisa),
          offeredAt: String(o.offered_at ?? ""),
          buyerName: typeof o.buyer_name === "string" ? o.buyer_name : null,
          buyerPhone: typeof o.buyer_phone === "string" ? o.buyer_phone : null,
          status: (o.status as SaleOffer["status"]) ?? "pending",
        }))

  const installments: SaleInstallment[] =
    installmentsRes.error || !installmentsRes.data
      ? []
      : (installmentsRes.data as Record<string, unknown>[]).map((i) => ({
          id: String(i.id),
          seq: num(i.seq),
          dueDate: String(i.due_date ?? ""),
          amountBaisa: num(i.amount_baisa),
          amountPaidBaisa: num(i.amount_paid_baisa),
          status: (i.status as SaleInstallment["status"]) ?? "due",
        }))

  return { enabled: true, listing, offers, installments, soldAt }
}

/**
 * The same read for the listing's own page (0059): by listing id, with no
 * building gate — a property listed on its own, or a unit in a building whose
 * unit page does not sell, still has its offers and plan.
 */
export const loadListingSales = async (supabase: ServerSupabase, listingId: string): Promise<UnitSales> => {
  const { data } = await supabase.from("unit_sale_listings").select("unit_id").eq("id", listingId).maybeSingle()
  const unitId = (data as { unit_id: string } | null)?.unit_id
  if (!unitId) return { enabled: false, listing: null, offers: [], installments: [], soldAt: null }
  // The unit read past its building gate: the listing page is its own permission.
  return loadUnitSalesUngated(supabase, unitId, listingId)
}
