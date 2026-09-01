import "server-only"

import type { SupabaseClient } from "@supabase/supabase-js"

import type { Locale } from "@/i18n/config"
import { displayName } from "@/lib/format"
import { resolveBrandTheme } from "@/components/theme/contrast"

/**
 * The office letterhead every report PDF prints (§6): name, CR/VAT, contacts,
 * logo and the client's brand colour, contrast-fitted so a pale brand still
 * reads. The same policy the receipt and owner-statement PDFs use, gathered here
 * so all five reports share one letterhead. The org row is read under the
 * caller's session client, so RLS is the boundary; nothing here reaches past the
 * org the reader belongs to.
 */

export type ReportBranding = {
  officeName: string
  /** Brand fill for the title rule and the totals accents, fitted to ≥3:1 light. */
  primaryColor: string
  /** Readable ink for text sitting ON the brand fill. Never assume white. */
  primaryForeground: string
  /** The brand as legible text on the white page. */
  ink: string
  crNumber: string | null
  vatNumber: string | null
  phone: string | null
  email: string | null
  address: string | null
  /** data: URL of the office logo, or null when there is none or it failed. */
  logoDataUrl: string | null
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

const ORG_COLUMNS =
  "name_en, name_ar, primary_color, cr_number, vat_number, phone, email, address, logo_url"

/**
 * Fetch the office logo as a data: URL so react-pdf embeds the bytes rather than
 * depending on network access at render time. Any failure degrades to null and
 * the letterhead falls back to the office name as a wordmark. Same policy and
 * limits as the receipt PDF.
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

export const loadReportBranding = async (
  supabase: SupabaseClient,
  orgId: string,
  locale: Locale
): Promise<ReportBranding> => {
  const { data } = await supabase
    .from("organizations")
    .select(ORG_COLUMNS)
    .eq("id", orgId)
    .maybeSingle()
  const org = (data as OrgRow | null) ?? null

  const logoDataUrl = await fetchLogo(org?.logo_url ?? null)
  const theme = resolveBrandTheme(org?.primary_color ?? null, null, "light")

  return {
    officeName: displayName(org?.name_en ?? "", org?.name_ar ?? "", locale),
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
}
