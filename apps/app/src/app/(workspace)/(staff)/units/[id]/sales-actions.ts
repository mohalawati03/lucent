"use server"

import { revalidatePath } from "next/cache"

import { hasProductRole, requireProductRole } from "@/lib/auth"
import { getOrgContext } from "@/lib/org"
import { omrToBaisa } from "@/lib/format"
import { generateInstallmentPlan } from "@/lib/sales/pricing"
import { createServerSupabase } from "@/lib/supabase/server"

/**
 * The office-side unit-sales acts (step: unit sales, Phase 2). Every one follows
 * saveNumbering's shape: membership first (so a stray caller lands somewhere
 * sensible), then the property role the act needs, then the writable-workspace
 * test — and then a session-scoped write or RPC that the database re-guards with
 * the same rules under RLS. The checks here exist to give refusals names the UI
 * can read; 0044's policies and definer bodies are the real boundary.
 *
 * GRACEFUL PRE-MIGRATION DEGRADATION: 0044 ships AFTER this code, so on the live
 * database the columns, tables and RPCs are simply absent. Any Postgres/PostgREST
 * "not deployed" code maps to the quiet `unavailable` outcome rather than an
 * error toast — nothing is wrong, the founder has not applied the migration —
 * exactly as settings/subscription/actions.ts does for its own younger RPCs.
 * Nothing here ever throws.
 *
 * PORTAL: none of this is reachable from the tenant or owner portal. These are
 * server actions imported only by the staff unit page; the owner-portal read of
 * a sold unit is a deliberate later follow-up.
 */

export type SalesActionResult =
  | { ok: true }
  | { ok: false; error: "forbidden" | "readOnly" | "unavailable" | "invalid" | "server" }

/** The "that is not deployed yet" family, across Postgres and PostgREST. */
const notDeployed = (error: { code?: string | null }): boolean =>
  error.code === "42703" ||
  error.code === "42P01" ||
  error.code === "42883" ||
  error.code === "PGRST202" ||
  error.code === "PGRST204" ||
  error.code === "PGRST205"

/**
 * The shared gate. `needManager` is true for the acts that change what the
 * office is holding — listing a unit, editing its commercial terms, saving a
 * plan, completing a sale — and false for the day-to-day data entry the RLS
 * grants let staff do (logging and accepting offers, recording a payment).
 */
const gate = async (
  needManager: boolean
): Promise<{
  user: Awaited<ReturnType<typeof requireProductRole>>
  refusal: SalesActionResult | null
}> => {
  const user = await requireProductRole("property", "staff")
  if (needManager && !hasProductRole(user, "property", "manager")) {
    return { user, refusal: { ok: false, error: "forbidden" } }
  }
  const org = await getOrgContext()
  if (org?.isReadOnly) return { user, refusal: { ok: false, error: "readOnly" } }
  return { user, refusal: null }
}

/** Empty text → null; a stored null reads cleaner than an empty string. */
const nullable = (value: FormDataEntryValue | null, max: number): string | null => {
  const trimmed = String(value ?? "").trim()
  return trimmed === "" ? null : trimmed.slice(0, max)
}

/** A commission percentage 0–100, or null when blank; invalid text → undefined. */
const parseCommission = (value: FormDataEntryValue | null): number | null | undefined => {
  const text = String(value ?? "").trim()
  if (text === "") return null
  const n = Number(text)
  if (!Number.isFinite(n) || n < 0 || n > 100) return undefined
  return n
}

// ── list a unit for sale (manager) ────────────────────────────────────────────

/**
 * Put a unit up for sale. Manager, because opening a listing is a commercial
 * decision, not data entry. The insert names only the columns 0044's client
 * INSERT grant allows; the sale number, status and every sold_* field are off
 * that grant and arrive from the numbering trigger and the RPCs.
 */
export async function listUnitForSale(
  unitId: string,
  _prev: SalesActionResult | null,
  formData: FormData
): Promise<SalesActionResult> {
  const { user, refusal } = await gate(true)
  if (refusal) return refusal

  const asking = omrToBaisa(formData.get("asking_price"))
  if (asking === null) return { ok: false, error: "invalid" }
  const commission = parseCommission(formData.get("commission_percent"))
  if (commission === undefined) return { ok: false, error: "invalid" }

  const supabase = await createServerSupabase()
  const { error } = await supabase.from("unit_sale_listings").insert({
    org_id: user.orgId,
    unit_id: unitId,
    asking_price_baisa: asking,
    agent_name: nullable(formData.get("agent_name"), 200),
    agent_phone: nullable(formData.get("agent_phone"), 40),
    commission_percent: commission,
    notes: nullable(formData.get("notes"), 4000),
  })

  if (error) {
    if (notDeployed(error)) return { ok: false, error: "unavailable" }
    console.error("[sales:list]", error.message)
    return { ok: false, error: "server" }
  }

  revalidatePath(`/units/${unitId}`)
  revalidatePath("/sales")
  return { ok: true }
}

// ── edit the listing's terms (manager) ────────────────────────────────────────

/**
 * Edit an open listing's asking price, agent and commission. Manager: the
 * commission is office-only and never leaves this side of the counter, and the
 * asking price is a commercial figure. RLS scopes the row to the org; the update
 * names only the columns on 0044's client UPDATE grant.
 */
export async function updateListingTerms(
  listingId: string,
  unitId: string,
  _prev: SalesActionResult | null,
  formData: FormData
): Promise<SalesActionResult> {
  const { refusal } = await gate(true)
  if (refusal) return refusal

  const asking = omrToBaisa(formData.get("asking_price"))
  if (asking === null) return { ok: false, error: "invalid" }
  const commission = parseCommission(formData.get("commission_percent"))
  if (commission === undefined) return { ok: false, error: "invalid" }

  const supabase = await createServerSupabase()
  const { error } = await supabase
    .from("unit_sale_listings")
    .update({
      asking_price_baisa: asking,
      agent_name: nullable(formData.get("agent_name"), 200),
      agent_phone: nullable(formData.get("agent_phone"), 40),
      commission_percent: commission,
      notes: nullable(formData.get("notes"), 4000),
    })
    .eq("id", listingId)
    .is("deleted_at", null)

  if (error) {
    if (notDeployed(error)) return { ok: false, error: "unavailable" }
    console.error("[sales:update-terms]", error.message)
    return { ok: false, error: "server" }
  }

  revalidatePath(`/units/${unitId}`)
  return { ok: true }
}

// ── log an offer (staff) ──────────────────────────────────────────────────────

/**
 * Record an offer against a listing. Staff data entry: 0044's client INSERT
 * grant on unit_sale_offers admits a property staff member, and the offer lands
 * pending. Accepting it — the fan-out — is a separate act below.
 */
export async function logOffer(
  listingId: string,
  unitId: string,
  _prev: SalesActionResult | null,
  formData: FormData
): Promise<SalesActionResult> {
  const { user, refusal } = await gate(false)
  if (refusal) return refusal

  const amount = omrToBaisa(formData.get("offer_amount"))
  if (amount === null || amount <= 0) return { ok: false, error: "invalid" }
  const offeredAt = String(formData.get("offered_at") ?? "").trim()
  if (!/^\d{4}-\d{2}-\d{2}$/.test(offeredAt)) return { ok: false, error: "invalid" }

  const supabase = await createServerSupabase()
  const { error } = await supabase.from("unit_sale_offers").insert({
    org_id: user.orgId,
    listing_id: listingId,
    offer_amount_baisa: amount,
    offered_at: offeredAt,
    buyer_name: nullable(formData.get("buyer_name"), 200),
    buyer_phone: nullable(formData.get("buyer_phone"), 40),
    notes: nullable(formData.get("notes"), 4000),
  })

  if (error) {
    if (notDeployed(error)) return { ok: false, error: "unavailable" }
    console.error("[sales:log-offer]", error.message)
    return { ok: false, error: "server" }
  }

  revalidatePath(`/units/${unitId}`)
  return { ok: true }
}

/**
 * Accept a pending offer. Runs through accept_sale_offer(): it marks this one
 * accepted, rejects its siblings and moves the listing to under_offer, all in
 * one transaction. Staff, matching the RPC's own can_write_product('property',
 * 'staff') guard.
 */
export async function acceptOffer(
  offerId: string,
  unitId: string
): Promise<SalesActionResult> {
  const { refusal } = await gate(false)
  if (refusal) return refusal

  const supabase = await createServerSupabase()
  const { error } = await supabase.rpc("accept_sale_offer", { p_offer_id: offerId })

  if (error) {
    if (notDeployed(error)) return { ok: false, error: "unavailable" }
    console.error("[sales:accept-offer]", error.message)
    return { ok: false, error: "server" }
  }

  revalidatePath(`/units/${unitId}`)
  return { ok: true }
}

// ── the instalment plan ───────────────────────────────────────────────────────

/**
 * Save (or replace) a listing's instalment plan. Manager. The split MATH is the
 * pure module's, recomputed HERE from the listing's asking price rather than
 * trusted from the client (§7 — money is never taken on the browser's word), so
 * the rows written are the rows the server produced; generate_sale_installments
 * then stores them verbatim and retires any earlier plan atomically.
 */
export async function saveInstallmentPlan(
  listingId: string,
  unitId: string,
  _prev: SalesActionResult | null,
  formData: FormData
): Promise<SalesActionResult> {
  const { refusal } = await gate(true)
  if (refusal) return refusal

  const downPayment = omrToBaisa(formData.get("down_payment")) ?? 0
  const months = Number(String(formData.get("months") ?? "").trim())
  if (!Number.isInteger(months) || months <= 0 || months > 600) {
    return { ok: false, error: "invalid" }
  }
  const startDate = String(formData.get("start_date") ?? "").trim()

  const supabase = await createServerSupabase()

  // The financed base is the listing's asking price, read server-side. A missing
  // table here is the pre-0044 path.
  const listingRes = await supabase
    .from("unit_sale_listings")
    .select("asking_price_baisa")
    .eq("id", listingId)
    .is("deleted_at", null)
    .maybeSingle()
  if (listingRes.error) {
    if (notDeployed(listingRes.error)) return { ok: false, error: "unavailable" }
    console.error("[sales:plan-read]", listingRes.error.message)
    return { ok: false, error: "server" }
  }
  if (!listingRes.data) return { ok: false, error: "invalid" }

  const salePriceBaisa = Number(listingRes.data.asking_price_baisa)
  const start = /^\d{4}-\d{2}-\d{2}$/.test(startDate)
    ? startDate
    : new Date().toISOString().slice(0, 10)

  let rows: { seq: number; due_date: string; amount_baisa: number }[]
  try {
    const plan = generateInstallmentPlan({
      salePriceBaisa,
      downPaymentBaisa: downPayment,
      months,
      startDate: start,
    })
    rows = plan.rows.map((r) => ({
      seq: r.seq,
      due_date: r.dueDate,
      amount_baisa: r.amountBaisa,
    }))
  } catch {
    // The pure module throws on a plan that cannot be minted (a down payment at
    // or above the price, a financed amount below one baisa per instalment).
    return { ok: false, error: "invalid" }
  }

  const { error } = await supabase.rpc("generate_sale_installments", {
    p_listing_id: listingId,
    p_installments: rows,
  })

  if (error) {
    if (notDeployed(error)) return { ok: false, error: "unavailable" }
    console.error("[sales:plan-save]", error.message)
    return { ok: false, error: "server" }
  }

  revalidatePath(`/units/${unitId}`)
  return { ok: true }
}

/**
 * Record a payment against one instalment. Staff data entry, like recording a
 * rent payment. record_sale_installment_payment() moves the row to
 * partially_paid or paid and refuses a payment that would overpay it.
 */
export async function recordInstallmentPayment(
  installmentId: string,
  unitId: string,
  _prev: SalesActionResult | null,
  formData: FormData
): Promise<SalesActionResult> {
  const { refusal } = await gate(false)
  if (refusal) return refusal

  const amount = omrToBaisa(formData.get("amount"))
  if (amount === null || amount <= 0) return { ok: false, error: "invalid" }

  const supabase = await createServerSupabase()
  const { error } = await supabase.rpc("record_sale_installment_payment", {
    p_installment_id: installmentId,
    p_amount_baisa: amount,
  })

  if (error) {
    if (notDeployed(error)) return { ok: false, error: "unavailable" }
    // 23514 (check_violation) is the RPC's own refusal of an overpayment.
    if (error.code === "23514") return { ok: false, error: "invalid" }
    console.error("[sales:record-payment]", error.message)
    return { ok: false, error: "server" }
  }

  revalidatePath(`/units/${unitId}`)
  return { ok: true }
}

// ── complete the sale (manager) ───────────────────────────────────────────────

/**
 * Complete a sale. Manager, because it is the transaction that changes what the
 * office is holding. complete_unit_sale() marks the listing sold with its price
 * and buyer and FLAGS the unit sold (sold_at / sold_price / sale_listing_id) with
 * NO cascade — the unit's lease carries on, which the dialog says before this is
 * called. The buyer, when named, must be one of the office's own owners; an
 * empty select means "buyer not recorded". 0064: a rental unit's "keep managing
 * it?" answer rides along — it decides whether the unit later archives itself.
 */
export async function completeUnitSale(
  listingId: string,
  unitId: string,
  _prev: SalesActionResult | null,
  formData: FormData
): Promise<SalesActionResult> {
  const { refusal } = await gate(true)
  if (refusal) return refusal

  const soldPrice = omrToBaisa(formData.get("sold_price"))
  if (soldPrice === null) return { ok: false, error: "invalid" }
  const buyerRaw = String(formData.get("buyer_owner_id") ?? "").trim()
  const buyerOwnerId = buyerRaw === "" ? null : buyerRaw
  // 0059: the agent who closed; blank leaves it to the listing's own agent.
  const closerRaw = String(formData.get("closing_agent_id") ?? "").trim()
  // 0064: a rental unit's answer to "do you keep managing it for the new
  // owner?" — asked only when the dialog asked it, and then required.
  const keepRaw = String(formData.get("keep_managing") ?? "").trim()
  if (formData.get("ask_keep_managing") === "1" && keepRaw !== "yes" && keepRaw !== "no") {
    return { ok: false, error: "invalid" }
  }
  const keepManaging = keepRaw === "yes" ? true : keepRaw === "no" ? false : null

  const supabase = await createServerSupabase()
  const { error } = await supabase.rpc("complete_unit_sale", {
    p_listing_id: listingId,
    p_sold_price_baisa: soldPrice,
    p_buyer_owner_id: buyerOwnerId,
    p_closing_agent_id: closerRaw === "" ? null : closerRaw,
    p_continue_managing: keepManaging,
  })

  if (error) {
    if (notDeployed(error)) return { ok: false, error: "unavailable" }
    if (error.code === "23514") return { ok: false, error: "invalid" }
    console.error("[sales:complete]", error.message)
    return { ok: false, error: "server" }
  }

  revalidatePath(`/units/${unitId}`)
  revalidatePath(`/sales/${listingId}`)
  revalidatePath("/commissions")
  return { ok: true }
}
