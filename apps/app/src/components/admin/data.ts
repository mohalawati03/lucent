import "server-only"

import {
  looseCheckoutRequest,
  type CheckoutRequestRecord,
} from "@/lib/billing/dispatch"
import { defaultLocale, isLocale, type Locale } from "@/i18n/config"
import { isPlan, type Plan } from "@/lib/billing/pricing"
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
    orgsTotal: num(row.orgs_total),
    orgsTrial: num(row.orgs_trial),
    orgsActive: num(row.orgs_active),
    orgsPastDue: num(row.orgs_past_due),
    orgsReadOnly: num(row.orgs_read_only),
    orgsCancelled: num(row.orgs_cancelled),
    churnRatePct: num(row.churn_rate_pct),
  }
}

// ── the founder's business figures (0071) ─────────────────────────────────────

export type BusinessSummary = {
  clients: { sales: number; rental: number; total: number }
  mrrBaisa: number
  arrBaisa: number
  mrrByPlan: { sales: number; rental: number }
  newMonth: number
  churnedMonth: number
  netMonth: number
  goalBaisa: number
  goalPct: number
  needed: { sales: number; rental: number; mixed: number }
  trials: {
    running: number
    endingSoon: number
    withoutCall: number
    converted: number
    finished: number
    conversionPct: number | null
  }
}

/**
 * Clients by plan, MRR and ARR, new and churned this month, MRR against the
 * 800 OMR goal and the clients still needed to reach it, and the trials —
 * one admin_business_summary() round trip (0071). Null before 0071 or on any
 * failure, and the pages leave the figures out quietly.
 */
export const getBusinessSummary = async (): Promise<BusinessSummary | null> => {
  const supabase = await createServerSupabase()
  const { data, error } = await supabase.rpc("admin_business_summary")
  if (error || !data) return null
  const row = data as Record<string, unknown>
  const obj = (value: unknown) => (value && typeof value === "object" ? (value as Record<string, unknown>) : {})
  const clients = obj(row.clients)
  const byPlan = obj(row.mrr_by_plan)
  const needed = obj(row.needed)
  const trials = obj(row.trials)
  return {
    clients: { sales: num(clients.sales), rental: num(clients.rental), total: num(clients.total) },
    mrrBaisa: num(row.mrr_baisa),
    arrBaisa: num(row.arr_baisa),
    mrrByPlan: { sales: num(byPlan.sales), rental: num(byPlan.rental) },
    newMonth: num(row.new_month),
    churnedMonth: num(row.churned_month),
    netMonth: num(row.net_month),
    goalBaisa: num(row.goal_baisa),
    goalPct: num(row.goal_pct),
    needed: { sales: num(needed.sales), rental: num(needed.rental), mixed: num(needed.mixed) },
    trials: {
      running: num(trials.running),
      endingSoon: num(trials.ending_soon),
      withoutCall: num(trials.without_call),
      converted: num(trials.converted),
      finished: num(trials.finished),
      conversionPct: trials.conversion_pct === null || trials.conversion_pct === undefined ? null : num(trials.conversion_pct),
    },
  }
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
  /** 0071: the plan, its list price for one period, and what it bills now. */
  plan: Plan
  bothModules: boolean
  priceBaisa: number
  customPriceBaisa: number | null
  /** Lucent's own note on a negotiated price — the admin's alone. */
  discountReason: string | null
  /** An office's per-unit price, held until its date (§7). */
  legacyPriceBaisa: number | null
  legacyPriceUntil: string | null
  currentPriceBaisa: number
  renewalPriceBaisa: number
  billingCycle: "monthly" | "annual"
  activatedAt: string | null
  cancelledAt: string | null
  trialStartedAt: string | null
  /** The founder's decision call with a trial office (§3). */
  decisionCallOn: string | null
  convertedAt: string | null
}

export type AdminOrg = {
  id: string
  slug: string
  nameEn: string
  nameAr: string
  status: SubscriptionStatus
  billingCycle: "monthly" | "annual"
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
  plan: string | null
  both_modules: boolean | null
  price_baisa: number | string | null
  custom_price_baisa: number | string | null
  discount_reason: string | null
  legacy_price_baisa: number | string | null
  legacy_price_until: string | null
  current_price_baisa: number | string | null
  renewal_price_baisa: number | string | null
  billing_cycle: string
  activated_at: string | null
  cancelled_at: string | null
  trial_started_at: string | null
  decision_call_on: string | null
  converted_at: string | null
}

// One literal, not a concatenation: the client parses a literal select's columns
// into its row type, and a widened string reads as a parse error.
const PRODUCT_SELECT =
  "org_id, product, status, plan, both_modules, price_baisa, custom_price_baisa, discount_reason, legacy_price_baisa, legacy_price_until, current_price_baisa, renewal_price_baisa, billing_cycle, activated_at, cancelled_at, trial_started_at, decision_call_on, converted_at"

const cycleOf = (value: string): "monthly" | "annual" =>
  value === "annual" ? "annual" : "monthly"

const maybeNum = (value: unknown): number | null => (value === null || value === undefined ? null : num(value))

const toProduct = (row: ProductRow): OrgProduct => ({
  product: row.product as ProductKey,
  status: row.status as SubscriptionStatus,
  plan: isPlan(row.plan) ? row.plan : "rental",
  bothModules: row.both_modules === true,
  priceBaisa: num(row.price_baisa),
  customPriceBaisa: maybeNum(row.custom_price_baisa),
  discountReason: row.discount_reason,
  legacyPriceBaisa: maybeNum(row.legacy_price_baisa),
  legacyPriceUntil: row.legacy_price_until,
  currentPriceBaisa: num(row.current_price_baisa ?? row.price_baisa),
  renewalPriceBaisa: num(row.renewal_price_baisa ?? row.current_price_baisa ?? row.price_baisa),
  billingCycle: cycleOf(row.billing_cycle),
  activatedAt: row.activated_at,
  cancelledAt: row.cancelled_at,
  trialStartedAt: row.trial_started_at,
  decisionCallOn: row.decision_call_on,
  convertedAt: row.converted_at,
})

/** The office's one subscription row (product 'property'), when it has one. */
export const subscriptionOf = (org: Pick<AdminOrg, "products">): OrgProduct | null =>
  org.products.find((p) => p.product === "property") ?? null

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
          "id, slug, subscription_status, billing_cycle, trial_ends_at, current_period_start, current_period_end, grace_period_ends_at"
        ),
      supabase
        .from("organizations")
        .select("id, name_en, name_ar, default_language, created_at"),
      supabase
        .from("org_product_billing")
        .select(PRODUCT_SELECT),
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
        "id, slug, subscription_status, billing_cycle, trial_ends_at, current_period_start, current_period_end, grace_period_ends_at"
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
      .select(PRODUCT_SELECT)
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

// ── the free weeks (0071) ─────────────────────────────────────────────────────

const DAY_MS = 86_400_000

/** A moment's calendar day in Muscat (UTC+4 all year), for counting days as the office lives them. */
const muscatDay = (ms: number): number => Math.floor((ms + 4 * 3_600_000) / DAY_MS)

export type Trial = {
  orgId: string
  slug: string
  nameEn: string
  nameAr: string
  plan: Plan
  cycle: "monthly" | "annual"
  startedAt: string | null
  endsAt: string | null
  /** Day N of the free week by the Muscat calendar — the signup day is day 1. */
  day: number | null
  /**
   * Whole Muscat days left after today: 2 on day 5, 0 on day 7 (the last day),
   * negative once the week has run out. Counted back from the END, as the
   * reminders are (0071's sweep), so an extended week reminds before its new end.
   */
  daysLeft: number | null
  /** The founder's reminder this week is at: day 5, day 7, or past them. */
  stage: "running" | "day5" | "day7" | "ended"
  decisionCallOn: string | null
}

/**
 * Every office in its free week, or whose free week ran out without a payment
 * (read-only, no paid period yet): the founder's calls to make. Derived from
 * the organisation register so it carries names, plans and contacts with no
 * extra round trip. Soonest end first.
 */
export const trialsOf = (orgs: AdminOrg[], now = Date.now()): Trial[] =>
  orgs
    .filter((org) => org.status === "trial" || (org.status === "read_only" && !org.currentPeriodEnd))
    .map((org) => {
      const sub = subscriptionOf(org)
      const ends = org.trialEndsAt ? new Date(org.trialEndsAt).getTime() : null
      const started = sub?.trialStartedAt ? new Date(sub.trialStartedAt).getTime() : null
      const daysLeft = ends === null ? null : muscatDay(ends) - muscatDay(now) - 1
      const ended = org.status === "read_only" || (ends !== null && ends <= now)
      return {
        orgId: org.id,
        slug: org.slug,
        nameEn: org.nameEn,
        nameAr: org.nameAr,
        plan: sub?.plan ?? "rental",
        cycle: sub?.billingCycle ?? org.billingCycle,
        startedAt: sub?.trialStartedAt ?? null,
        endsAt: org.trialEndsAt,
        day: started === null ? null : muscatDay(now) - muscatDay(started) + 1,
        daysLeft,
        stage: ended
          ? "ended"
          : daysLeft !== null && daysLeft <= 0
            ? "day7"
            : daysLeft !== null && daysLeft <= 2
              ? "day5"
              : "running",
        decisionCallOn: sub?.decisionCallOn ?? null,
      } satisfies Trial
    })
    .sort((a, z) => (a.endsAt ?? "").localeCompare(z.endsAt ?? ""))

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
