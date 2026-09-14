import "server-only"

import {
  looseCheckoutRequest,
  type CheckoutRequestRecord,
} from "@/lib/billing/dispatch"
import { defaultLocale, isLocale, type Locale } from "@/i18n/config"
import { createServerSupabase } from "@/lib/supabase/server"

/**
 * The read layer for Lucent's level-1 admin surface (spec §11). Every query
 * here runs under the signed-in admin's own session, so RLS decides what comes
 * back — this module never reaches for the service-role key.
 *
 * The commercial half of the organisation row (status, unit count, rate,
 * billing period) is deliberately NOT selectable straight off `organizations`:
 * 0006 grants authenticated only the branding columns there. A platform admin
 * reads the money columns through the `org_billing` / `org_product_billing`
 * views, which are gated on `app.is_platform_admin()` and expose exactly those
 * fields. Names come off `organizations` (granted), and the two are merged by
 * id. That split is the whole reason a bug on this surface leaks a count or a
 * status, never a tenant's records.
 */

export type SubscriptionStatus =
  | "trial"
  | "active"
  | "past_due"
  | "read_only"
  | "cancelled"

export type ProductKey =
  | "property"
  | "school"
  | "daycare"
  | "gym"
  | "dental"
  | "retail"
  | "furniture"
  | "training"

export type InvoiceStatus = "draft" | "sent" | "paid" | "overdue" | "void"

const num = (value: unknown): number => {
  if (value === null || value === undefined) return 0
  const n = Number(value)
  return Number.isFinite(n) ? n : 0
}

// ── metrics (§11 dashboard) — aggregates only, straight from the RPCs ────────

export type AdminMetrics = {
  mrrBaisa: number
  arrBaisa: number
  unitsUnderManagement: number
  orgsTotal: number
  orgsTrial: number
  orgsActive: number
  orgsPastDue: number
  orgsReadOnly: number
  orgsCancelled: number
  churnRatePct: number
}

export const getAdminMetrics = async (): Promise<AdminMetrics | null> => {
  const supabase = await createServerSupabase()
  const { data, error } = await supabase.rpc("admin_metrics_summary")
  if (error || !data) return null

  const row = (Array.isArray(data) ? data[0] : data) as
    | Record<string, unknown>
    | undefined
  if (!row) return null

  return {
    mrrBaisa: num(row.mrr_baisa),
    arrBaisa: num(row.arr_baisa),
    unitsUnderManagement: num(row.units_under_management),
    orgsTotal: num(row.orgs_total),
    orgsTrial: num(row.orgs_trial),
    orgsActive: num(row.orgs_active),
    orgsPastDue: num(row.orgs_past_due),
    orgsReadOnly: num(row.orgs_read_only),
    orgsCancelled: num(row.orgs_cancelled),
    churnRatePct: num(row.churn_rate_pct),
  }
}

export type UnitsGrowthPoint = { month: string; units: number }

export const getUnitsGrowth = async (
  months = 12
): Promise<UnitsGrowthPoint[]> => {
  const supabase = await createServerSupabase()
  const { data, error } = await supabase.rpc("admin_units_growth", {
    p_months: months,
  })
  if (error || !data) return []

  return (data as Record<string, unknown>[]).map((row) => ({
    month: String(row.bucket_month),
    units: num(row.units),
  }))
}

// ── organisations (§11 management) ───────────────────────────────────────────

export type OrgProduct = {
  product: ProductKey
  status: SubscriptionStatus
  billedQuantity: number
  unitRateBaisa: number
  billingCycle: "monthly" | "annual"
  activatedAt: string | null
  cancelledAt: string | null
}

export type AdminOrg = {
  id: string
  slug: string
  nameEn: string
  nameAr: string
  status: SubscriptionStatus
  billingCycle: "monthly" | "annual"
  billedUnits: number
  unitRateBaisa: number
  trialEndsAt: string | null
  currentPeriodStart: string | null
  currentPeriodEnd: string | null
  gracePeriodEndsAt: string | null
  createdAt: string | null
  /** The CLIENT's own language — what Lucent issues this office's invoices in
   *  (§11), and therefore what the invoice PDF's language row opens on. Read
   *  off the same organizations row the names come from; no extra query. */
  defaultLanguage: Locale
  products: OrgProduct[]
  /** 0041's standing cancellation intent, read defensively: false/null both on
   *  a database that predates the columns and on an org with no cancellation
   *  pending, which the surface deliberately cannot tell apart. */
  cancelAtPeriodEnd: boolean
  cancellationRequestedAt: string | null
}

type BillingRow = {
  id: string
  slug: string
  subscription_status: string
  billing_cycle: string
  billed_units: number | string
  unit_rate_baisa: number | string
  trial_ends_at: string | null
  current_period_start: string | null
  current_period_end: string | null
  grace_period_ends_at: string | null
}

type NameRow = {
  id: string
  name_en: string
  name_ar: string
  default_language: string | null
  created_at: string | null
}

type ProductRow = {
  org_id: string
  product: string
  status: string
  billed_quantity: number | string
  unit_rate_baisa: number | string
  billing_cycle: string
  activated_at: string | null
  cancelled_at: string | null
}

const cycleOf = (value: string): "monthly" | "annual" =>
  value === "annual" ? "annual" : "monthly"

const toProduct = (row: ProductRow): OrgProduct => ({
  product: row.product as ProductKey,
  status: row.status as SubscriptionStatus,
  billedQuantity: num(row.billed_quantity),
  unitRateBaisa: num(row.unit_rate_baisa),
  billingCycle: cycleOf(row.billing_cycle),
  activatedAt: row.activated_at,
  cancelledAt: row.cancelled_at,
})

/**
 * Every organisation, merged from the billing view (the commercial columns),
 * the organisations row (names, created date) and the product-billing view
 * (each product row). Sorted newest first.
 */
export const listOrganizations = async (): Promise<AdminOrg[]> => {
  const supabase = await createServerSupabase()

  const [billing, names, products] = await Promise.all([
    supabase
      .from("org_billing")
      .select(
        "id, slug, subscription_status, billing_cycle, billed_units, unit_rate_baisa, trial_ends_at, current_period_start, current_period_end, grace_period_ends_at"
      ),
    supabase
      .from("organizations")
      .select("id, name_en, name_ar, default_language, created_at"),
    supabase
      .from("org_product_billing")
      .select(
        "org_id, product, status, billed_quantity, unit_rate_baisa, billing_cycle, activated_at, cancelled_at"
      ),
  ])

  const billingRows = (billing.data ?? []) as BillingRow[]
  const nameById = new Map(
    ((names.data ?? []) as NameRow[]).map((r) => [r.id, r])
  )
  const productsByOrg = new Map<string, OrgProduct[]>()
  for (const row of (products.data ?? []) as ProductRow[]) {
    const list = productsByOrg.get(row.org_id) ?? []
    list.push(toProduct(row))
    productsByOrg.set(row.org_id, list)
  }

  const orgs: AdminOrg[] = billingRows.map((row) => {
    const name = nameById.get(row.id)
    return {
      id: row.id,
      slug: row.slug,
      nameEn: name?.name_en ?? row.slug,
      nameAr: name?.name_ar ?? row.slug,
      status: row.subscription_status as SubscriptionStatus,
      billingCycle: cycleOf(row.billing_cycle),
      billedUnits: num(row.billed_units),
      unitRateBaisa: num(row.unit_rate_baisa),
      trialEndsAt: row.trial_ends_at,
      currentPeriodStart: row.current_period_start,
      currentPeriodEnd: row.current_period_end,
      gracePeriodEndsAt: row.grace_period_ends_at,
      createdAt: name?.created_at ?? null,
      defaultLanguage: isLocale(name?.default_language)
        ? name.default_language
        : defaultLocale,
      products: (productsByOrg.get(row.id) ?? []).sort((a, b) =>
        a.product.localeCompare(b.product)
      ),
      // The register does not show the cancellation intent; the detail page
      // reads it for real (defensively) in getOrganization below.
      cancelAtPeriodEnd: false,
      cancellationRequestedAt: null,
    }
  })

  orgs.sort((a, b) => (b.createdAt ?? "").localeCompare(a.createdAt ?? ""))
  return orgs
}

export const getOrganization = async (
  id: string
): Promise<AdminOrg | null> => {
  const supabase = await createServerSupabase()

  const [billing, name, products, cancellation] = await Promise.all([
    supabase
      .from("org_billing")
      .select(
        "id, slug, subscription_status, billing_cycle, billed_units, unit_rate_baisa, trial_ends_at, current_period_start, current_period_end, grace_period_ends_at"
      )
      .eq("id", id)
      .maybeSingle(),
    supabase
      .from("organizations")
      .select("id, name_en, name_ar, default_language, created_at")
      .eq("id", id)
      .maybeSingle(),
    supabase
      .from("org_product_billing")
      .select(
        "org_id, product, status, billed_quantity, unit_rate_baisa, billing_cycle, activated_at, cancelled_at"
      )
      .eq("org_id", id),
    // Its own query, not columns on the main org_billing read: the view gains
    // these two with 0041, and naming them in the shared select would 400 the
    // whole page on an older database. Here a 42703 fails only this probe, and
    // the error branch reads as "no cancellation pending" — the same honest
    // answer an untouched org gives.
    supabase
      .from("org_billing")
      .select("cancel_at_period_end, cancellation_requested_at")
      .eq("id", id)
      .maybeSingle(),
  ])

  const row = billing.data as BillingRow | null
  if (!row) return null
  const nameRow = name.data as NameRow | null
  // Held as its own value so the guard narrows a plain reference.
  const clientLanguage = nameRow?.default_language

  const cancelRow = (cancellation.error ? null : cancellation.data) as {
    cancel_at_period_end?: boolean | null
    cancellation_requested_at?: string | null
  } | null

  return {
    id: row.id,
    slug: row.slug,
    nameEn: nameRow?.name_en ?? row.slug,
    nameAr: nameRow?.name_ar ?? row.slug,
    status: row.subscription_status as SubscriptionStatus,
    billingCycle: cycleOf(row.billing_cycle),
    billedUnits: num(row.billed_units),
    unitRateBaisa: num(row.unit_rate_baisa),
    trialEndsAt: row.trial_ends_at,
    currentPeriodStart: row.current_period_start,
    currentPeriodEnd: row.current_period_end,
    gracePeriodEndsAt: row.grace_period_ends_at,
    createdAt: nameRow?.created_at ?? null,
    defaultLanguage: isLocale(clientLanguage) ? clientLanguage : defaultLocale,
    products: ((products.data ?? []) as ProductRow[])
      .map(toProduct)
      .sort((a, b) => a.product.localeCompare(b.product)),
    cancelAtPeriodEnd: cancelRow?.cancel_at_period_end === true,
    cancellationRequestedAt: cancelRow?.cancellation_requested_at ?? null,
  }
}

// ── subscription invoices (§11 per-org billing view) ─────────────────────────

export type AdminInvoice = {
  id: string
  invoiceNumber: string | null
  periodStart: string | null
  periodEnd: string | null
  subtotalBaisa: number
  totalBaisa: number
  status: InvoiceStatus
  issuedAt: string | null
  dueAt: string | null
  paidAt: string | null
  pdfUrl: string | null
}

type InvoiceRow = {
  id: string
  invoice_number: string | null
  period_start: string | null
  period_end: string | null
  subtotal_baisa: number | string
  total_baisa: number | string
  status: string
  issued_at: string | null
  due_at: string | null
  paid_at: string | null
  pdf_url: string | null
}

export const listOrgInvoices = async (
  orgId: string
): Promise<AdminInvoice[]> => {
  const supabase = await createServerSupabase()
  const { data, error } = await supabase
    .from("subscription_invoices")
    .select(
      "id, invoice_number, period_start, period_end, subtotal_baisa, total_baisa, status, issued_at, due_at, paid_at, pdf_url"
    )
    .eq("org_id", orgId)
    .order("issued_at", { ascending: false, nullsFirst: false })
    .order("period_start", { ascending: false })

  if (error || !data) return []

  return (data as InvoiceRow[]).map((row) => ({
    id: row.id,
    invoiceNumber: row.invoice_number,
    periodStart: row.period_start,
    periodEnd: row.period_end,
    subtotalBaisa: num(row.subtotal_baisa),
    totalBaisa: num(row.total_baisa),
    status: row.status as InvoiceStatus,
    issuedAt: row.issued_at,
    dueAt: row.due_at,
    paidAt: row.paid_at,
    pdfUrl: row.pdf_url,
  }))
}

// ── checkout requests (the Subscribers page, defensive on 0038) ──────────────

export type { CheckoutRequestRecord } from "@/lib/billing/dispatch"

/**
 * The website's checkout requests, newest first, read under the admin's own
 * session like everything else here (the admin SELECT policy arrives with
 * 0041). `null` — as distinct from an empty list — means the table itself
 * could not be read: the migration has not been applied to this database yet,
 * and the page shows a quiet note instead of a table. Rows go through the same
 * loose mapper the founder-notification sweep uses (lib/billing/dispatch) —
 * which now also carries 0041's lifecycle fields (requestedSlug,
 * provisionedOrgId, processedAt), null on an older schema — so the page and
 * the mail can never disagree about a request. Sorted here rather than in SQL
 * so a differently named timestamp column degrades to unsorted rows, not to a
 * failed page.
 */
export const listCheckoutRequests = async (): Promise<
  CheckoutRequestRecord[] | null
> => {
  const supabase = await createServerSupabase()
  const { data, error } = await supabase
    .from("checkout_requests")
    .select("*")
    .limit(500)

  if (error) return null

  return ((data ?? []) as Record<string, unknown>[])
    .map(looseCheckoutRequest)
    .sort((a, b) => (b.createdAt ?? "").localeCompare(a.createdAt ?? ""))
}
