import type { SupabaseClient } from "@supabase/supabase-js"

import { resolveBrandTheme } from "@/components/theme/contrast"

/**
 * Everything the tenancy-contract PDF prints, read from rows that already
 * exist. Step 3's generation logic (rent_charges + cheques) is another builder's
 * work; this module only reads the ledger it produced. Every query runs through
 * the caller's session client, so RLS decides what is visible, the PDF never
 * reaches past the organisation boundary.
 */

export type ContractPdfBranding = {
  nameEn: string
  nameAr: string
  primaryColor: string
  crNumber: string | null
  vatNumber: string | null
  phone: string | null
  email: string | null
  address: string | null
  governorate: string | null
  /** data: URL of the office logo, or null when there is none or it failed. */
  logoDataUrl: string | null
}

export type ContractPdfScheduleRow = {
  index: number
  dueDate: string
  periodStart: string
  periodEnd: string
  amountBaisa: number
  chequeNumber: string | null
  bankName: string | null
}

export type ContractPdfData = {
  id: string
  contractNumber: string
  status: string
  startDate: string
  endDate: string
  rentBaisa: number
  paymentFrequency: string
  /** Short-stay lets (#9): how many hours/days/weeks were booked; null otherwise. */
  termCount: number | null
  depositBaisa: number
  depositReturnedBaisa: number
  municipalityAttested: boolean
  attestationNumber: string | null
  tenant: {
    nameEn: string
    nameAr: string | null
    phone: string | null
    email: string | null
    civilId: string | null
    passportNumber: string | null
    nationality: string | null
  } | null
  unit: {
    unitNumber: string
    floor: number | null
    type: string
    areaSqm: number | null
    buildingNameEn: string | null
    buildingNameAr: string | null
    addressEn: string | null
    addressAr: string | null
    governorate: string | null
  } | null
  schedule: ContractPdfScheduleRow[]
}

type ContractRow = {
  id: string
  contract_number: string
  status: string
  start_date: string
  end_date: string
  rent_baisa: number | string
  payment_frequency: string
  term_count: number | null
  deposit_baisa: number | string
  deposit_returned_baisa: number | string
  municipality_attested: boolean
  attestation_number: string | null
  tenants: {
    id: string
    name_en: string
    name_ar: string | null
    phone: string | null
    email: string | null
    nationality: string | null
  } | null
  units: {
    unit_number: string
    floor: number | null
    type: string
    area_sqm: number | null
    buildings: {
      name_en: string | null
      name_ar: string | null
      address_en: string | null
      address_ar: string | null
      governorate: string | null
    } | null
  } | null
}

type ChargeRow = {
  due_date: string
  period_start: string
  period_end: string
  amount_baisa: number | string
  cheques: { cheque_number: string; bank_name: string | null } | null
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
  governorate: string | null
  logo_url: string | null
}

const num = (v: number | string | null | undefined): number => {
  if (v === null || v === undefined) return 0
  const n = Number(v)
  return Number.isFinite(n) ? n : 0
}

/**
 * Fetch the office logo as a data: URL so react-pdf embeds the bytes rather
 * than depending on network access at render time and on the storage bucket
 * being public. Any failure (private URL, non-image, timeout) degrades to null
 * and the document falls back to the office name as a wordmark.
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
    // react-pdf's image pipeline handles PNG and JPEG; anything else (SVG,
    // WebP) is not worth risking a broken render over.
    const mime = type.includes("png")
      ? "image/png"
      : type.includes("jpeg") || type.includes("jpg")
        ? "image/jpeg"
        : null
    if (!mime) return null

    const bytes = Buffer.from(await res.arrayBuffer())
    // A wildly large logo is almost certainly wrong; cap so one bad row cannot
    // bloat every contract PDF.
    if (bytes.byteLength > 2_000_000) return null
    return `data:${mime};base64,${bytes.toString("base64")}`
  } catch {
    return null
  }
}

const ORG_COLUMNS =
  "name_en, name_ar, primary_color, cr_number, vat_number, phone, email, address, governorate, logo_url"

// civil_id and passport_number are NOT read from the embedded tenants resource:
// the base tenants table grants the client neither column (§15 keeps identity
// documents off the base grant), and asking for them here would make PostgREST
// fail the whole embedded read and return no contract at all. They come from the
// manager-gated tenants_sensitive view instead, read separately below.
const CONTRACT_SELECT =
  "id, contract_number, status, start_date, end_date, rent_baisa, payment_frequency, " +
  "term_count, deposit_baisa, deposit_returned_baisa, municipality_attested, attestation_number, " +
  "tenants(id, name_en, name_ar, phone, email, nationality), " +
  "units(unit_number, floor, type, area_sqm, " +
  "buildings(name_en, name_ar, address_en, address_ar, governorate))"

/**
 * Load one contract for the PDF, or null when the id does not resolve under the
 * caller's RLS (wrong org, soft-deleted, or simply absent). The org row is read
 * directly rather than from the request header context because the letterhead
 * needs CR number, address and contacts that the lightweight header omits.
 */
export const loadContractPdfData = async (
  supabase: SupabaseClient,
  contractId: string,
  orgId: string
): Promise<{ data: ContractPdfData; branding: ContractPdfBranding } | null> => {
  const [contractRes, orgRes] = await Promise.all([
    supabase
      .from("contracts")
      .select(CONTRACT_SELECT)
      .eq("id", contractId)
      .is("deleted_at", null)
      .maybeSingle(),
    supabase.from("organizations").select(ORG_COLUMNS).eq("id", orgId).maybeSingle(),
  ])

  const row = contractRes.data as ContractRow | null
  if (!row) return null
  const org = (orgRes.data as OrgRow | null) ?? null

  const chargesRes = await supabase
    .from("rent_charges")
    .select("due_date, period_start, period_end, amount_baisa, cheques(cheque_number, bank_name)")
    .eq("contract_id", contractId)
    .is("deleted_at", null)
    .order("period_start", { ascending: true })

  // §15: civil ID and passport number are a manager-and-owner surface, exposed
  // only through tenants_sensitive (the base grant withholds both columns). This
  // route is manager-gated, so the view returns the row; a lower caller would get
  // nothing and the document simply omits the identity fields.
  let civilId: string | null = null
  let passportNumber: string | null = null
  if (row.tenants) {
    const { data: sensitive } = await supabase
      .from("tenants_sensitive")
      .select("civil_id, passport_number")
      .eq("id", row.tenants.id)
      .maybeSingle()
    const s = sensitive as { civil_id: string | null; passport_number: string | null } | null
    civilId = s?.civil_id ?? null
    passportNumber = s?.passport_number ?? null
  }

  const charges = (chargesRes.data ?? []) as unknown as ChargeRow[]

  const schedule: ContractPdfScheduleRow[] = charges.map((c, i) => ({
    index: i + 1,
    dueDate: c.due_date,
    periodStart: c.period_start,
    periodEnd: c.period_end,
    amountBaisa: num(c.amount_baisa),
    chequeNumber: c.cheques?.cheque_number ?? null,
    bankName: c.cheques?.bank_name ?? null,
  }))

  const logoDataUrl = await fetchLogo(org?.logo_url ?? null)

  const data: ContractPdfData = {
    id: row.id,
    contractNumber: row.contract_number,
    status: row.status,
    startDate: row.start_date,
    endDate: row.end_date,
    rentBaisa: num(row.rent_baisa),
    paymentFrequency: row.payment_frequency,
    termCount: row.term_count,
    depositBaisa: num(row.deposit_baisa),
    depositReturnedBaisa: num(row.deposit_returned_baisa),
    municipalityAttested: row.municipality_attested,
    attestationNumber: row.attestation_number,
    tenant: row.tenants
      ? {
          nameEn: row.tenants.name_en,
          nameAr: row.tenants.name_ar,
          phone: row.tenants.phone,
          email: row.tenants.email,
          civilId,
          passportNumber,
          nationality: row.tenants.nationality,
        }
      : null,
    unit: row.units
      ? {
          unitNumber: row.units.unit_number,
          floor: row.units.floor,
          type: row.units.type,
          areaSqm: row.units.area_sqm,
          buildingNameEn: row.units.buildings?.name_en ?? null,
          buildingNameAr: row.units.buildings?.name_ar ?? null,
          addressEn: row.units.buildings?.address_en ?? null,
          addressAr: row.units.buildings?.address_ar ?? null,
          governorate: row.units.buildings?.governorate ?? null,
        }
      : null,
    schedule,
  }

  // §6: the letterhead brand rule and section-heading underlines are the only
  // brand strokes on the contract. A pale brand (white, yellow) fed raw renders
  // an invisible letterhead, so fit the colour to the light surface exactly as
  // the web app does. A null primary falls back to LUCENT_PRIMARY inside
  // resolveBrandTheme, so the "#2B3242" literal is gone. Accent is unused here.
  const theme = resolveBrandTheme(org?.primary_color ?? null, null, "light")

  const branding: ContractPdfBranding = {
    nameEn: org?.name_en ?? "",
    nameAr: org?.name_ar ?? "",
    primaryColor: theme.primary,
    crNumber: org?.cr_number ?? null,
    vatNumber: org?.vat_number ?? null,
    phone: org?.phone ?? null,
    email: org?.email ?? null,
    address: org?.address ?? null,
    governorate: org?.governorate ?? null,
    logoDataUrl,
  }

  return { data, branding }
}
