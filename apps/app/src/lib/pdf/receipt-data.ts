import type { SupabaseClient } from "@supabase/supabase-js"

import { resolveBrandTheme } from "@/components/theme/contrast"

/**
 * Everything the payment receipt PDF prints, read from rows that already exist.
 * The record-payment engine (another builder) inserts the payment and lets the
 * BEFORE INSERT trigger assign receipt_number (§14 rule 10); this module only
 * reads the row it produced. Every query runs through the caller's session
 * client, so RLS decides visibility, the receipt never reaches past the org
 * boundary.
 *
 * Gating note (§2, and the scout map): the receipt route is readable to STAFF,
 * because staff record payments and a receipt is issued the moment a payment is
 * recorded, so the person who took the money must be able to print it. Staff can
 * SELECT payments, contracts, tenants (name), units and buildings, but they lost
 * SELECT on rent_charges (0011). So the settled-period line is read separately
 * and degrades to null for staff (it shows for manager and owner), exactly the
 * way the tenancy PDF degrades the civil ID for a lower caller. Nothing on the
 * receipt is a financial aggregate, so no manager-only total is exposed.
 */

export type ReceiptPdfBranding = {
  nameEn: string
  nameAr: string
  /** Brand fill for the amount band, the brand rule and the number-badge border,
   *  already fitted to at least 3:1 on a light surface by resolveBrandTheme. */
  primaryColor: string
  /** The readable ink for text sitting ON the brand fill (the amount band),
   *  measured to WCAG 4.5 against `primaryColor`. Never assume white. */
  primaryForeground: string
  /** The brand as legible text on the white receipt card (the receipt number),
   *  fitted to WCAG 4.5 on a light surface. */
  ink: string
  crNumber: string | null
  vatNumber: string | null
  phone: string | null
  email: string | null
  address: string | null
  /** data: URL of the office logo, or null when there is none or it failed. */
  logoDataUrl: string | null
}

export type ReceiptPdfData = {
  id: string
  receiptNumber: string
  amountBaisa: number
  method: string
  reference: string | null
  receivedAt: string
  receivedByName: string | null
  contractNumber: string
  tenant: { nameEn: string; nameAr: string | null } | null
  unit: {
    unitNumber: string
    floor: number | null
    buildingNameEn: string | null
    buildingNameAr: string | null
  } | null
  /** The rent-charge period this payment settled. Null for a staff caller (no
   *  rent_charges SELECT) or an unlinked payment (deposit, ad hoc). */
  settled: { periodStart: string; periodEnd: string; dueDate: string } | null
}

type PaymentRow = {
  id: string
  receipt_number: string
  amount_baisa: number | string
  method: string
  reference: string | null
  received_at: string
  received_by: string | null
  rent_charge_id: string | null
  contracts: {
    contract_number: string
    tenants: { name_en: string; name_ar: string | null } | null
    units: {
      unit_number: string
      floor: number | null
      buildings: { name_en: string | null; name_ar: string | null } | null
    } | null
  } | null
}

type OrgRow = {
  name_en: string
  name_ar: string
  primary_color: string | null
  cr_number: string | null
  vat_number: string | null
  phone: string | null
  email: string | null
  address: string | null
  logo_url: string | null
}

const num = (v: number | string | null | undefined): number => {
  if (v === null || v === undefined) return 0
  const n = Number(v)
  return Number.isFinite(n) ? n : 0
}

/**
 * Fetch the office logo as a data: URL so react-pdf embeds the bytes rather than
 * depending on network access at render time. Any failure (private URL, non
 * image, timeout, oversized) degrades to null and the letterhead falls back to
 * the office name as a wordmark. Same policy as the tenancy PDF.
 */
const fetchLogo = async (url: string | null): Promise<string | null> => {
  if (!url) return null
  try {
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), 4000)
    const res = await fetch(url, { signal: controller.signal })
    clearTimeout(timer)
    if (!res.ok) return null

    const type = (res.headers.get("content-type") ?? "").toLowerCase()
    const mime = type.includes("png")
      ? "image/png"
      : type.includes("jpeg") || type.includes("jpg")
        ? "image/jpeg"
        : null
    if (!mime) return null

    const bytes = Buffer.from(await res.arrayBuffer())
    if (bytes.byteLength > 2_000_000) return null
    return `data:${mime};base64,${bytes.toString("base64")}`
  } catch {
    return null
  }
}

const ORG_COLUMNS =
  "name_en, name_ar, primary_color, cr_number, vat_number, phone, email, address, logo_url"

// The payment carries only staff-visible facts. `notes` is NOT selected: it is
// an internal office memo the base grant withholds from the client (0006 hands
// it back only through the staff-gated payments_internal view), and it is not a
// figure that belongs on a tenant-facing receipt. rent_charges is NOT embedded
// here either: staff hold no SELECT on it (0011), and PostgREST would fail the
// whole embedded read for a staff caller and return no payment at all. The
// settled period is read on its own below, where a null result drops the line.
const PAYMENT_SELECT =
  "id, receipt_number, amount_baisa, method, reference, received_at, " +
  "received_by, rent_charge_id, " +
  "contracts(contract_number, tenants(name_en, name_ar), " +
  "units(unit_number, floor, buildings(name_en, name_ar)))"

/**
 * Load one payment for the receipt, or null when the id does not resolve under
 * the caller's RLS (wrong org, soft-deleted, or absent). The org row is read
 * directly for the letterhead (CR number, contacts, logo) that the lightweight
 * header context omits.
 */
export const loadReceiptPdfData = async (
  supabase: SupabaseClient,
  paymentId: string,
  orgId: string
): Promise<{ data: ReceiptPdfData; branding: ReceiptPdfBranding } | null> => {
  const [paymentRes, orgRes] = await Promise.all([
    supabase
      .from("payments")
      .select(PAYMENT_SELECT)
      .eq("id", paymentId)
      // Defence in depth: a session caller is already scoped to its org by RLS,
      // but the public share path reads under the service role (RLS bypassed), so
      // the org_id predicate is the boundary there — a token's stored payment_id
      // and org_id are minted together, so this only ever refuses a mismatch.
      .eq("org_id", orgId)
      .is("deleted_at", null)
      .maybeSingle(),
    supabase.from("organizations").select(ORG_COLUMNS).eq("id", orgId).maybeSingle(),
  ])

  const row = paymentRes.data as PaymentRow | null
  if (!row) return null
  const org = (orgRes.data as OrgRow | null) ?? null

  // The colleague who took the payment. users SELECT is org-wide (0006), so a
  // staff caller can still name a manager who recorded an earlier payment.
  let receivedByName: string | null = null
  if (row.received_by) {
    const { data: u } = await supabase
      .from("users")
      .select("name")
      .eq("id", row.received_by)
      .maybeSingle()
    receivedByName = (u as { name: string } | null)?.name ?? null
  }

  // The settled period. Manager and owner see it; a staff caller gets an empty
  // result under RLS and the receipt simply omits the "settled" line.
  let settled: ReceiptPdfData["settled"] = null
  if (row.rent_charge_id) {
    const { data: charge } = await supabase
      .from("rent_charges")
      .select("period_start, period_end, due_date")
      .eq("id", row.rent_charge_id)
      .is("deleted_at", null)
      .maybeSingle()
    const c = charge as
      | { period_start: string; period_end: string; due_date: string }
      | null
    if (c) {
      settled = { periodStart: c.period_start, periodEnd: c.period_end, dueDate: c.due_date }
    }
  }

  const logoDataUrl = await fetchLogo(org?.logo_url ?? null)

  const data: ReceiptPdfData = {
    id: row.id,
    receiptNumber: row.receipt_number,
    amountBaisa: num(row.amount_baisa),
    method: row.method,
    reference: row.reference,
    receivedAt: row.received_at,
    receivedByName,
    contractNumber: row.contracts?.contract_number ?? "-",
    tenant: row.contracts?.tenants
      ? { nameEn: row.contracts.tenants.name_en, nameAr: row.contracts.tenants.name_ar }
      : null,
    unit: row.contracts?.units
      ? {
          unitNumber: row.contracts.units.unit_number,
          floor: row.contracts.units.floor,
          buildingNameEn: row.contracts.units.buildings?.name_en ?? null,
          buildingNameAr: row.contracts.units.buildings?.name_ar ?? null,
        }
      : null,
    settled,
  }

  // The PDF layer must learn the contrast maths the rest of the app enforces
  // (§6): a pale brand (yellow, white, mid-grey) fed raw would paint an amount
  // and a receipt number a tenant cannot read. Resolve the light-palette theme
  // so the band fill, its text ink, and the brand-as-text number all clear WCAG.
  // A null primary falls back to LUCENT_PRIMARY inside resolveBrandTheme, so the
  // "#2B3242" literal is gone. The accent is unused here, hence null.
  const theme = resolveBrandTheme(org?.primary_color ?? null, null, "light")

  const branding: ReceiptPdfBranding = {
    nameEn: org?.name_en ?? "",
    nameAr: org?.name_ar ?? "",
    primaryColor: theme.primary,
    primaryForeground: theme.primaryForeground,
    ink: theme.ink,
    crNumber: org?.cr_number ?? null,
    vatNumber: org?.vat_number ?? null,
    phone: org?.phone ?? null,
    email: org?.email ?? null,
    address: org?.address ?? null,
    logoDataUrl,
  }

  return { data, branding }
}
