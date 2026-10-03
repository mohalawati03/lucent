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

/**
 * THE DEMO WORKSPACE'S SLUG — keep in sync with packages/db/src/seed/demo.ts
 * and 0043's stamp. 0043 excludes it from every SQL aggregate server-side, and
 * the founder then asked for it gone from the LISTING surfaces too: it is
 * furniture, not a client, so a "Demo" chip on a real row was the wrong answer.
 * listOrganizations now DROPS the demo row (the register, the cancellations
 * page and the subscribers list all read through it, so it leaves all three at
 * once) and its owner never surfaces as a contact. The one place it stays
 * reachable is a direct /admin/organizations/[id] link, which reads through
 * getOrganization and does NOT filter — a bookmarked demo record still opens.
 * Nothing here touches a COUNT: the aggregates already exclude it, so a UI-side
 * subtraction on top would double-exclude.
 */
export const DEMO_SLUG = "al-manara"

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

// ── revenue summary (0042 command center) ────────────────────────────────────

export type RevenueSummary = {
  collectedMonthBaisa: number
  dueMonthBaisa: number
  expectedMonthBaisa: number
  lockedInMonthBaisa: number
  atRiskMonthBaisa: number
  monthlyOrgs: number
  annualOrgs: number
  monthlyUnits: number
  annualUnits: number
  newOrgsMonth: number
  pendingCancellations: number
  cancelledMonth: number
}

/**
 * The founder's this-month money, in one RPC round trip
 * (admin_revenue_summary, 0042). The metric definitions live as comments on
 * the SQL function — the hints the overview page shows restate them in plain
 * words. `null` covers both "the migration is not applied yet" (42883) and any
 * other failure, and the overview simply leaves the band out, the same quiet
 * absence the metrics EmptyState convention uses.
 */
export const getRevenueSummary = async (): Promise<RevenueSummary | null> => {
  const supabase = await createServerSupabase()
  const { data, error } = await supabase.rpc("admin_revenue_summary")
  if (error || !data) return null

  const row = (Array.isArray(data) ? data[0] : data) as
    | Record<string, unknown>
    | undefined
  if (!row) return null

  return {
    collectedMonthBaisa: num(row.collected_month_baisa),
    dueMonthBaisa: num(row.due_month_baisa),
    expectedMonthBaisa: num(row.expected_month_baisa),
    lockedInMonthBaisa: num(row.locked_in_month_baisa),
    atRiskMonthBaisa: num(row.at_risk_month_baisa),
    monthlyOrgs: num(row.monthly_orgs),
    annualOrgs: num(row.annual_orgs),
    monthlyUnits: num(row.monthly_units),
    annualUnits: num(row.annual_units),
    newOrgsMonth: num(row.new_orgs_month),
    pendingCancellations: num(row.pending_cancellations),
    cancelledMonth: num(row.cancelled_month),
  }
}

// ── owner directory (0042) ───────────────────────────────────────────────────

export type OwnerContact = {
  orgId: string
  kind: "member" | "invited"
  name: string | null
  nameAr: string | null
  email: string | null
  phone: string | null
}

/**
 * What an org's owner resolves to on this side of the counter: a directory
 * row from admin_owner_directory (0042) — either the accepted owner member or
 * a still-open owner invitation. The view is WHERE-gated on
 * app.is_platform_admin(), read here under the admin's own session like
 * everything else. `null` means the view is not there yet (pre-0042) and the
 * surfaces fall back to the checkout request's contact, or to an em-dash.
 */
export const listOwnerDirectory = async (): Promise<OwnerContact[] | null> => {
  const supabase = await createServerSupabase()
  const { data, error } = await supabase
    .from("admin_owner_directory")
    .select("org_id, kind, name, name_ar, email, phone")

  if (error || !data) return null

  return (data as Record<string, unknown>[]).map((row) => ({
    orgId: String(row.org_id),
    kind: row.kind === "invited" ? "invited" : "member",
    name: typeof row.name === "string" ? row.name : null,
    nameAr: typeof row.name_ar === "string" ? row.name_ar : null,
    email: typeof row.email === "string" ? row.email : null,
    phone: typeof row.phone === "string" ? row.phone : null,
  }))
}

/**
 * The one owner contact a surface shows for an org, with where it came from:
 * a real member beats a pending invitation beats the checkout request the org
 * was provisioned from. Kept as its own type so the fallback source is legible
 * to the page (an invited owner has not accepted yet; a checkout contact may
 * be the person who filled the form, not the eventual owner).
 */
export type OwnerContactInfo = {
  source: "member" | "invited" | "checkout"
  name: string | null
  nameAr: string | null
  email: string | null
  phone: string | null
}

const directoryContact = (
  rows: OwnerContact[] | undefined
): OwnerContactInfo | null => {
  if (!rows || rows.length === 0) return null
  const best = rows.find((row) => row.kind === "member") ?? rows[0]
  return {
    source: best.kind,
    name: best.name,
    nameAr: best.nameAr,
    email: best.email,
    phone: best.phone,
  }
}

const checkoutContact = (
  request: CheckoutRequestRecord | undefined
): OwnerContactInfo | null => {
  if (!request) return null
  if (!request.name && !request.email && !request.phone) return null
  return {
    source: "checkout",
    name: request.name || null,
    nameAr: null,
    email: request.email,
    phone: request.phone,
  }
}

// ── cancellation intents (0041/0042) ─────────────────────────────────────────

export type CancellationIntent = {
  id: string
  cancelAtPeriodEnd: boolean
  cancellationRequestedAt: string | null
  cancellationReason: string | null
}

/**
 * Every org's standing cancellation intent off org_billing, read in its own
 * query so the three column generations degrade one at a time: the intent
 * columns arrive with 0041 and the reason column with 0042. Asking for all
 * three on a post-0041/pre-0042 database 400s the whole select (42703), so
 * that failure retries without the reason — pending flags still show, reasons
 * read as not-yet-recorded. Only when even the retry fails (pre-0041) does
 * this return `null`, which the cancellations page turns into its unavailable
 * note.
 */
export const listCancellationIntents = async (): Promise<
  CancellationIntent[] | null
> => {
  const supabase = await createServerSupabase()

  const toIntent = (row: Record<string, unknown>): CancellationIntent => ({
    id: String(row.id),
    cancelAtPeriodEnd: row.cancel_at_period_end === true,
    cancellationRequestedAt:
      typeof row.cancellation_requested_at === "string"
        ? row.cancellation_requested_at
        : null,
    cancellationReason:
      typeof row.cancellation_reason === "string" &&
      row.cancellation_reason.trim() !== ""
        ? row.cancellation_reason
        : null,
  })

  const full = await supabase
    .from("org_billing")
    .select("id, cancel_at_period_end, cancellation_requested_at, cancellation_reason")
  if (!full.error && full.data) {
    return (full.data as Record<string, unknown>[]).map(toIntent)
  }

  const partial = await supabase
    .from("org_billing")
    .select("id, cancel_at_period_end, cancellation_requested_at")
  if (partial.error || !partial.data) return null
  return (partial.data as Record<string, unknown>[]).map(toIntent)
}

export type CancellationReasonCode =
  | "price"
  | "features"
  | "switching"
  | "closing"
  | "service"
  | "other"

export type ParsedCancellationReason = {
  code: CancellationReasonCode
  text: string | null
}

/**
 * The frozen storage convention for a cancellation reason: the workspace
 * cancel dialog writes '<code> — <free text>' or a bare '<code>'. Anything
 * that does not match — a legacy free-text value, a code this build does not
 * know — is honestly 'other' with the whole string kept as the text, so no
 * word a customer wrote is ever dropped on the floor.
 */
export const parseCancellationReason = (
  raw: string | null | undefined
): ParsedCancellationReason | null => {
  if (typeof raw !== "string" || raw.trim() === "") return null
  const match =
    /^(price|features|switching|closing|service|other)( — ([\s\S]*))?$/.exec(raw)
  if (!match) return { code: "other", text: raw }
  const text = match[3]?.trim()
  return {
    code: match[1] as CancellationReasonCode,
    text: text ? text : null,
  }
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
  /** The stored '<code> — <text>' reason (0042); null before the column
   *  exists, when no reason was given, or when the intent read failed. */
  cancellationReason: string | null
  /** Who Lucent calls about this org: the owner directory row (0042), falling
   *  back to the checkout request the org was provisioned from. Null when
   *  neither source knows anyone. */
  ownerContact: OwnerContactInfo | null
  /** The seeded showcase workspace (DEMO_SLUG above). listOrganizations drops
   *  these rows before they reach any list, so a listed org is always false
   *  here; getOrganization still stamps it truthfully for a direct-URL open.
   *  The field stays the data layer's own filter key, never a rendered chip. */
  isDemo: boolean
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
 * the organisations row (names, created date), the product-billing view (each
 * product row), the owner directory (0042, with the checkout request as the
 * fallback contact) and the standing cancellation intents (0041/0042). Every
 * one of the newer sources degrades to absence on an older database — the
 * merged row simply carries nulls there. Sorted newest first.
 *
 * A caller that has already fetched the intents (the cancellations page reads
 * them first as its availability signal) passes them in — an explicit
 * `intents` key, even a null one, skips the internal fetch so the two reads
 * can never diverge. Omitting the option keeps the self-contained behaviour.
 */
export const listOrganizations = async (opts?: {
  intents?: CancellationIntent[] | null
}): Promise<AdminOrg[]> => {
  const supabase = await createServerSupabase()

  const [billing, names, products, directory, intents, requests] =
    await Promise.all([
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
      listOwnerDirectory(),
      opts && "intents" in opts
        ? Promise.resolve(opts.intents ?? null)
        : listCancellationIntents(),
      listCheckoutRequests(),
    ])

  const billingRows = (billing.data ?? []) as BillingRow[]
  // The demo workspace's id(s), identified by slug exactly as the display code
  // did (DEMO_SLUG). Held as a set so both the contact merge below and the
  // final row list drop it in one place — the founder wants it out of every
  // listing surface, kept only for a direct-URL open (getOrganization).
  const demoOrgIds = new Set(
    billingRows.filter((row) => row.slug === DEMO_SLUG).map((row) => row.id)
  )
  const nameById = new Map(
    ((names.data ?? []) as NameRow[]).map((r) => [r.id, r])
  )
  const productsByOrg = new Map<string, OrgProduct[]>()
  for (const row of (products.data ?? []) as ProductRow[]) {
    const list = productsByOrg.get(row.org_id) ?? []
    list.push(toProduct(row))
    productsByOrg.set(row.org_id, list)
  }

  const contactsByOrg = new Map<string, OwnerContact[]>()
  for (const row of directory ?? []) {
    // The demo org's owner is furniture too — never offer it as a contact.
    if (demoOrgIds.has(row.orgId)) continue
    const list = contactsByOrg.get(row.orgId) ?? []
    list.push(row)
    contactsByOrg.set(row.orgId, list)
  }

  const intentById = new Map(
    (intents ?? []).map((intent) => [intent.id, intent])
  )

  // The checkout request an org grew out of, for the contact fallback. The
  // provisioned_org_id link arrives with 0041; on an older database requests
  // is null and the map stays empty — an honest "nobody on record".
  const requestByOrg = new Map<string, CheckoutRequestRecord>()
  for (const request of requests ?? []) {
    if (request.provisionedOrgId && !requestByOrg.has(request.provisionedOrgId)) {
      requestByOrg.set(request.provisionedOrgId, request)
    }
  }

  const orgs: AdminOrg[] = billingRows
    .filter((row) => !demoOrgIds.has(row.id))
    .map((row) => {
    const name = nameById.get(row.id)
    const intent = intentById.get(row.id)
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
      cancelAtPeriodEnd: intent?.cancelAtPeriodEnd === true,
      cancellationRequestedAt: intent?.cancellationRequestedAt ?? null,
      cancellationReason: intent?.cancellationReason ?? null,
      ownerContact:
        directoryContact(contactsByOrg.get(row.id)) ??
        checkoutContact(requestByOrg.get(row.id)),
      isDemo: row.slug === DEMO_SLUG,
    }
  })

  orgs.sort((a, b) => (b.createdAt ?? "").localeCompare(a.createdAt ?? ""))
  return orgs
}

export const getOrganization = async (
  id: string
): Promise<AdminOrg | null> => {
  const supabase = await createServerSupabase()

  const [billing, name, products, cancellation, reason, directory, request] =
    await Promise.all([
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
    // The reason column is another generation younger (0042), so it gets its
    // own probe again: on a post-0041/pre-0042 database this one fails alone
    // and reads as "no reason recorded" while the intent above still shows.
    supabase
      .from("org_billing")
      .select("cancellation_reason")
      .eq("id", id)
      .maybeSingle(),
    // The owner directory (0042) for THIS org. A failure reads as an empty
    // directory and the contact falls through to the checkout request.
    supabase
      .from("admin_owner_directory")
      .select("org_id, kind, name, name_ar, email, phone")
      .eq("org_id", id),
    // The checkout request this org was provisioned from (the
    // provisioned_org_id column arrives with 0041) — the contact of last
    // resort. Pre-0041 the filter column is missing and the probe fails alone.
    supabase
      .from("checkout_requests")
      .select("*")
      .eq("provisioned_org_id", id)
      .limit(1),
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

  const reasonRow = (reason.error ? null : reason.data) as {
    cancellation_reason?: string | null
  } | null
  const cancellationReason =
    typeof reasonRow?.cancellation_reason === "string" &&
    reasonRow.cancellation_reason.trim() !== ""
      ? reasonRow.cancellation_reason
      : null

  const directoryRows: OwnerContact[] = (
    directory.error ? [] : ((directory.data ?? []) as Record<string, unknown>[])
  ).map((row) => ({
    orgId: String(row.org_id),
    kind: row.kind === "invited" ? "invited" : "member",
    name: typeof row.name === "string" ? row.name : null,
    nameAr: typeof row.name_ar === "string" ? row.name_ar : null,
    email: typeof row.email === "string" ? row.email : null,
    phone: typeof row.phone === "string" ? row.phone : null,
  }))

  const requestRow = request.error
    ? undefined
    : ((request.data ?? []) as Record<string, unknown>[]).map(
        looseCheckoutRequest
      )[0]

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
    cancellationReason,
    ownerContact:
      directoryContact(directoryRows.length ? directoryRows : undefined) ??
      checkoutContact(requestRow),
    isDemo: row.slug === DEMO_SLUG,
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

// ── the meter, per client (0064) ─────────────────────────────────────────────

/**
 * One client's meter as public.admin_subscription_meters() reads it: the count
 * this month bills (basis) beside today's live count, the rate it got and
 * where from (the private bracket, or an agreed rate), the month, and the
 * monthly equivalent the MRR sums (an annual term's ten paid months spread
 * over twelve). Demo offices never appear.
 */
export type SubscriptionMeter = {
  orgId: string
  slug: string
  nameEn: string
  nameAr: string
  status: SubscriptionStatus
  cycle: "monthly" | "annual"
  basisActive: number
  liveActive: number
  rateBaisa: number
  rateSource: "bracket" | "custom"
  monthBaisa: number
  mrrBaisa: number
}

type MeterRow = {
  org_id: string
  slug: string
  name_en: string
  name_ar: string
  status: string
  cycle: string
  basis_active: number | string | null
  live_active: number | string | null
  rate_baisa: number | string | null
  rate_source: string | null
  month_baisa: number | string | null
  mrr_baisa: number | string | null
}

/**
 * Every client's meter, keyed by org. `null` — distinct from an empty map —
 * when the RPC is not on this database yet (pre-0064): the callers then fall
 * back to pricing the billed count at list terms.
 */
export const listSubscriptionMeters = async (): Promise<Map<string, SubscriptionMeter> | null> => {
  const supabase = await createServerSupabase()
  const { data, error } = await supabase.rpc("admin_subscription_meters")
  if (error) return null
  const meters = new Map<string, SubscriptionMeter>()
  for (const row of (data ?? []) as MeterRow[]) {
    meters.set(row.org_id, {
      orgId: row.org_id,
      slug: row.slug,
      nameEn: row.name_en,
      nameAr: row.name_ar,
      status: row.status as SubscriptionStatus,
      cycle: cycleOf(row.cycle),
      basisActive: num(row.basis_active),
      liveActive: num(row.live_active),
      rateBaisa: num(row.rate_baisa),
      rateSource: row.rate_source === "custom" ? "custom" : "bracket",
      monthBaisa: num(row.month_baisa),
      mrrBaisa: num(row.mrr_baisa),
    })
  }
  return meters
}

/** The agreed-rate terms on a client's subscription record (0064). */
export type SubscriptionTerms = {
  customRateBaisa: number | null
  discountReason: string | null
  customRateUntil: string | null
  floorBaisa: number
  capBaisa: number
}

/** One client's terms, read through the admin-gated org_product_billing view. */
export const getSubscriptionTerms = async (orgId: string): Promise<SubscriptionTerms | null> => {
  const supabase = await createServerSupabase()
  const { data, error } = await supabase
    .from("org_product_billing")
    .select("custom_rate_baisa, discount_reason, custom_rate_until, floor_baisa, cap_baisa")
    .eq("org_id", orgId)
    .eq("product", "property")
    .maybeSingle()
  if (error || !data) return null
  const row = data as {
    custom_rate_baisa: number | string | null
    discount_reason: string | null
    custom_rate_until: string | null
    floor_baisa: number | string | null
    cap_baisa: number | string | null
  }
  return {
    customRateBaisa: row.custom_rate_baisa === null ? null : num(row.custom_rate_baisa),
    discountReason: row.discount_reason,
    customRateUntil: row.custom_rate_until,
    floorBaisa: num(row.floor_baisa),
    capBaisa: num(row.cap_baisa),
  }
}

// ── the ramp-up offer (0066) ─────────────────────────────────────────────────

export type RampUp = {
  orgId: string
  slug: string
  nameEn: string
  nameAr: string
  cycle: "monthly" | "annual"
  months: number
  startedAt: string
  fullPriceFrom: string
  reason: string
  state: "upcoming" | "active" | "ended"
  /** What the ramp defers this month (active only). */
  savingBaisa: number | null
  /** Ended only: still subscribed, with a paid full-price invoice since. */
  retained: boolean | null
}

type RampUpRow = {
  org_id: string
  slug: string
  name_en: string
  name_ar: string
  cycle: string
  months: number | string
  started_at: string
  full_price_from: string
  reason: string | null
  state: string
  saving_baisa: number | string | null
  retained: boolean | null
}

/** Every ramp-up ever granted; null when the RPC is not on this database. */
export const listRampUps = async (): Promise<RampUp[] | null> => {
  const supabase = await createServerSupabase()
  const { data, error } = await supabase.rpc("admin_ramp_ups")
  if (error) return null
  return ((data ?? []) as RampUpRow[]).map((row) => ({
    orgId: row.org_id,
    slug: row.slug,
    nameEn: row.name_en,
    nameAr: row.name_ar,
    cycle: cycleOf(row.cycle),
    months: num(row.months),
    startedAt: row.started_at,
    fullPriceFrom: row.full_price_from,
    reason: row.reason ?? "",
    state: row.state === "ended" ? "ended" : row.state === "upcoming" ? "upcoming" : "active",
    savingBaisa: row.saving_baisa === null ? null : num(row.saving_baisa),
    retained: row.retained,
  }))
}

// ── the quiet review flags (0066) ────────────────────────────────────────────

export const ACCOUNT_FLAGS = [
  "archive_ratio",
  "bulk_archive",
  "archived_activity",
  "dormant_heavy_use",
  "floor_with_scale",
  "relisting",
] as const
export type AccountFlagKey = (typeof ACCOUNT_FLAGS)[number]

export type AccountFlag = {
  orgId: string
  slug: string
  nameEn: string
  nameAr: string
  flag: AccountFlagKey
  metric: number
  detail: Record<string, number>
}

type AccountFlagRow = {
  org_id: string
  slug: string
  name_en: string
  name_ar: string
  flag: string
  metric: number | string
  detail: Record<string, number | string> | null
}

/** Raised, unreviewed flags; null when the RPC is not on this database. */
export const listAccountFlags = async (): Promise<AccountFlag[] | null> => {
  const supabase = await createServerSupabase()
  const { data, error } = await supabase.rpc("admin_account_flags")
  if (error) return null
  return ((data ?? []) as AccountFlagRow[])
    .filter((row) => (ACCOUNT_FLAGS as readonly string[]).includes(row.flag))
    .map((row) => ({
      orgId: row.org_id,
      slug: row.slug,
      nameEn: row.name_en,
      nameAr: row.name_ar,
      flag: row.flag as AccountFlagKey,
      metric: num(row.metric),
      detail: Object.fromEntries(Object.entries(row.detail ?? {}).map(([k, v]) => [k, num(v)])),
    }))
}

export type MapSummary = { pinned: number; review: number; research: number; toCall: number; overdue: number }

/**
 * The field map's counts for the overview's needs-attention strip (0067):
 * captures waiting for review and buildings waiting for a number. Null before
 * 0067 is applied, which keeps both pills away.
 */
export const getMapSummary = async (): Promise<MapSummary | null> => {
  const supabase = await createServerSupabase()
  const { data, error } = await supabase.rpc("map_summary")
  if (error || !data) return null
  const row = data as Record<string, unknown>
  return {
    pinned: num(row.pinned),
    review: num(row.review),
    research: num(row.research),
    toCall: num(row.to_call),
    overdue: num(row.overdue),
  }
}
