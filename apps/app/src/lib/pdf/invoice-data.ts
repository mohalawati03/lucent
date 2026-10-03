import type { SupabaseClient } from "@supabase/supabase-js"

import { resolveBrandTheme } from "@/components/theme/contrast"
import type { Locale } from "@/i18n/config"
import { isLocale } from "@/i18n/config"
import { LUCENT_ACCENT, LUCENT_PRIMARY } from "@/lib/brand"

/**
 * Everything the Lucent subscription invoice PDF prints (§11, §8.15). Unlike the
 * receipt — which wears the OFFICE's letterhead — this document is Lucent's own
 * bill TO the office, so it wears the LUCENT brand (lib/brand.ts) and never reads
 * the org's primary_color. It is rendered in the CLIENT's language (the org's
 * default_language), because §11 issues it to the customer, not to whoever at
 * Lucent is looking at it.
 *
 * Every query runs through the caller's session client, so RLS decides
 * visibility: the org OWNER sees their own invoices (subscription_invoices'
 * owner-select policy), a PLATFORM ADMIN sees any (the platform-select policy).
 * The row never reaches past that boundary. Money is bigint baisa throughout and
 * is only ever formatted at the presentation layer (§7).
 */

export type InvoicePdfLine = {
  product: string
  quantity: number
  unitRateBaisa: number
  periodStart: string
  periodEnd: string
  amountBaisa: number
  description: string | null
  /**
   * 0064: the line's working, so the invoice explains itself — what kind of
   * line, the active and archived counts and when they were counted, where
   * the rate came from, the month before the minimum and the maximum, and
   * whether either decided it. Null on lines written before 0064.
   */
  kind: "subscription" | "restored" | "midterm"
  activeUnits: number | null
  archivedUnits: number | null
  countedAt: string | null
  rateSource: "bracket" | "custom" | null
  monthlySubtotalBaisa: number | null
  floorBaisa: number | null
  capBaisa: number | null
  floorApplied: boolean
  capApplied: boolean
  paidMonths: number | null
  /** 0066: a ramp-up month — what was billed against what full price would have been. */
  rampActive: boolean
  earningUnits: number | null
  totalActiveUnits: number | null
  rampSavingBaisa: number | null
}

export type InvoicePdfData = {
  invoiceNumber: string
  status: string
  periodStart: string
  periodEnd: string
  issuedAt: string | null
  dueAt: string | null
  subtotalBaisa: number
  discountBaisa: number
  taxBaisa: number
  totalBaisa: number
  lines: InvoicePdfLine[]
  billedTo: {
    nameEn: string
    nameAr: string
    crNumber: string | null
    vatNumber: string | null
    address: string | null
  }
}

export type InvoicePdfBranding = {
  /** Lucent brand fill for the rule, the header band and the totals row. */
  primaryColor: string
  /** Readable ink on the Lucent fill, measured to WCAG (never assumed white). */
  primaryForeground: string
  /** The Lucent brand as legible text on the white invoice (the number badge). */
  ink: string
  accentColor: string
}

type InvoiceRow = {
  invoice_number: string
  period_start: string
  period_end: string
  subtotal_baisa: number | string
  discount_baisa: number | string
  tax_baisa: number | string
  total_baisa: number | string
  status: string
  issued_at: string | null
  due_at: string | null
  organizations: {
    name_en: string
    name_ar: string
    cr_number: string | null
    vat_number: string | null
    address: string | null
    default_language: string | null
  } | null
}

type LineRow = {
  product: string
  quantity: number | string
  unit_rate_baisa: number | string
  period_start: string
  period_end: string
  amount_baisa: number | string
  description: string | null
  line_kind: string | null
  active_units: number | string | null
  archived_units: number | string | null
  counted_at: string | null
  rate_source: string | null
  monthly_subtotal_baisa: number | string | null
  floor_baisa: number | string | null
  cap_baisa: number | string | null
  floor_applied: boolean | null
  cap_applied: boolean | null
  paid_months: number | string | null
  ramp_up_active: boolean | null
  earning_units: number | string | null
  total_active_units: number | string | null
  ramp_up_saving_baisa: number | string | null
}

/** A nullable integer column, kept null when absent rather than read as 0. */
const maybe = (v: number | string | null | undefined): number | null =>
  v === null || v === undefined ? null : num(v)

const num = (v: number | string | null | undefined): number => {
  if (v === null || v === undefined) return 0
  const n = Number(v)
  return Number.isFinite(n) ? n : 0
}

const INVOICE_SELECT =
  "invoice_number, period_start, period_end, subtotal_baisa, discount_baisa, " +
  "tax_baisa, total_baisa, status, issued_at, due_at, " +
  "organizations(name_en, name_ar, cr_number, vat_number, address, default_language)"

const LINE_SELECT =
  "product, quantity, unit_rate_baisa, period_start, period_end, amount_baisa, description, " +
  "line_kind, active_units, archived_units, counted_at, rate_source, monthly_subtotal_baisa, " +
  "floor_baisa, cap_baisa, floor_applied, cap_applied, paid_months, " +
  "ramp_up_active, earning_units, total_active_units, ramp_up_saving_baisa"

/**
 * The Lucent letterhead, resolved once. LUCENT_PRIMARY / LUCENT_ACCENT are put
 * through the same contrast maths every other surface uses (§6), so the header
 * band's ink and the number badge stay legible regardless of the palette — the
 * brand is dark navy today, but this does not hard-code that assumption.
 */
const lucentBranding = (): InvoicePdfBranding => {
  const theme = resolveBrandTheme(LUCENT_PRIMARY, LUCENT_ACCENT, "light")
  return {
    primaryColor: theme.primary,
    primaryForeground: theme.primaryForeground,
    ink: theme.ink,
    accentColor: theme.accent,
  }
}

/**
 * Load one subscription invoice for the PDF, or null when the id does not resolve
 * under the caller's RLS (not their org, or absent). Returns the data, the Lucent
 * branding, and the CLIENT's locale so the route can render in the office's own
 * language by default.
 */
export const loadInvoicePdfData = async (
  supabase: SupabaseClient,
  invoiceId: string
): Promise<{ data: InvoicePdfData; branding: InvoicePdfBranding; clientLocale: Locale } | null> => {
  const { data: invoiceData } = await supabase
    .from("subscription_invoices")
    .select(INVOICE_SELECT)
    .eq("id", invoiceId)
    .maybeSingle()

  const row = invoiceData as InvoiceRow | null
  if (!row) return null

  const { data: lineData } = await supabase
    .from("subscription_invoice_lines")
    .select(LINE_SELECT)
    .eq("invoice_id", invoiceId)
    .order("product", { ascending: true })
    .order("line_kind", { ascending: false })

  const lines = ((lineData as LineRow[] | null) ?? []).map((l) => ({
    product: l.product,
    quantity: num(l.quantity),
    unitRateBaisa: num(l.unit_rate_baisa),
    periodStart: l.period_start,
    periodEnd: l.period_end,
    amountBaisa: num(l.amount_baisa),
    description: l.description,
    kind: (l.line_kind === "restored" || l.line_kind === "midterm" ? l.line_kind : "subscription") as InvoicePdfLine["kind"],
    activeUnits: maybe(l.active_units),
    archivedUnits: maybe(l.archived_units),
    countedAt: l.counted_at,
    rateSource: (l.rate_source === "custom" || l.rate_source === "bracket" ? l.rate_source : null) as InvoicePdfLine["rateSource"],
    monthlySubtotalBaisa: maybe(l.monthly_subtotal_baisa),
    floorBaisa: maybe(l.floor_baisa),
    capBaisa: maybe(l.cap_baisa),
    floorApplied: l.floor_applied === true,
    capApplied: l.cap_applied === true,
    paidMonths: maybe(l.paid_months),
    rampActive: l.ramp_up_active === true,
    earningUnits: maybe(l.earning_units),
    totalActiveUnits: maybe(l.total_active_units),
    rampSavingBaisa: maybe(l.ramp_up_saving_baisa),
  }))

  const org = row.organizations
  const clientLocale: Locale = isLocale(org?.default_language) ? org!.default_language : "en"

  const data: InvoicePdfData = {
    invoiceNumber: row.invoice_number,
    status: row.status,
    periodStart: row.period_start,
    periodEnd: row.period_end,
    issuedAt: row.issued_at,
    dueAt: row.due_at,
    subtotalBaisa: num(row.subtotal_baisa),
    discountBaisa: num(row.discount_baisa),
    taxBaisa: num(row.tax_baisa),
    totalBaisa: num(row.total_baisa),
    lines,
    billedTo: {
      nameEn: org?.name_en ?? "",
      nameAr: org?.name_ar ?? "",
      crNumber: org?.cr_number ?? null,
      vatNumber: org?.vat_number ?? null,
      address: org?.address ?? null,
    },
  }

  return { data, branding: lucentBranding(), clientLocale }
}
