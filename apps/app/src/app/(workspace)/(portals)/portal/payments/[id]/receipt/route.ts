import { NextResponse } from "next/server"

import { resolveBrandTheme } from "@/components/theme/contrast"
import { isLocale, type Locale } from "@/i18n/config"
import { resolveLocale } from "@/i18n/locale"
import { getOrgContext } from "@/lib/org"
import { resolvePdfPageOptions } from "@/lib/pdf/page-options"
import { loadReceiptPdfData } from "@/lib/pdf/receipt-data"
import { buildReceiptPdfStrings, type Messages } from "@/lib/pdf/receipt-strings"
import { renderReceiptPdf } from "@/lib/pdf/receipt-render"
import { requirePortalTenant } from "@/lib/auth"
import { createServerSupabase } from "@/lib/supabase/server"

/**
 * The tenant's own numbered receipt (§10: "downloadable receipts"), the portal
 * twin of the staff receipt route:
 *   GET /property/portal/payments/{id}/receipt?lang=ar|en
 *
 * Gating is the tenant portal identity plus RLS, not a role. requirePortalTenant
 * resolves the session to a tenants row of THIS office; the payment then loads
 * under payments_tenant_portal_select (0006), which admits a payment only when
 * its contract is one of the caller's. A tenant who guesses another payment's id
 * gets an empty load and a 404 — the id in the URL never widens what they may
 * see, RLS does. loadReceiptPdfData already degrades the manager-only settled
 * period to null for a caller who cannot read rent_charges, so nothing on the
 * page exceeds what §10 grants the tenant.
 *
 * Branding: a tenant cannot SELECT the organizations row (no portal policy on
 * it), so the letterhead the staff route reads from the DB comes back blank
 * here. The office name and brand colour are instead taken from the host org
 * context — the same source the portal shell already wears — so the receipt
 * still carries the office it belongs to. The logo degrades to the name wordmark,
 * exactly as it does when a logo fails to fetch.
 */
export const runtime = "nodejs"
export const dynamic = "force-dynamic"

type Params = { params: Promise<{ id: string }> }

const chooseLocale = (raw: string | null, fallback: Locale): Locale =>
  isLocale(raw) ? raw : fallback

export const GET = async (request: Request, { params }: Params) => {
  const { id } = await params

  // Identity before any data touch: resolve the tenant of this host, or redirect.
  const tenant = await requirePortalTenant()

  const { searchParams } = new URL(request.url)
  const viewerLocale = await resolveLocale()

  const supabase = await createServerSupabase()

  const loaded = await loadReceiptPdfData(supabase, id, tenant.orgId)
  if (!loaded) return new NextResponse(null, { status: 404 })

  // The receipt is issued in the tenant's language by default (§8.5); ?lang=
  // overrides. The portal already knows the reader's locale, so default to it.
  const locale = chooseLocale(searchParams.get("lang"), viewerLocale)

  // Re-brand from the host org context, since the DB org row is unreadable to a
  // tenant. When the context is present (the proxy sets it on page-matched
  // routes) the name and brand colour are real; otherwise the Lucent fallback
  // resolveBrandTheme already applied stands.
  const org = await getOrgContext()
  if (org) {
    const theme = resolveBrandTheme(org.primaryColor, null, "light")
    loaded.branding.nameEn = org.nameEn
    loaded.branding.nameAr = org.nameAr
    loaded.branding.primaryColor = theme.primary
    loaded.branding.primaryForeground = theme.primaryForeground
    loaded.branding.ink = theme.ink
    loaded.branding.phone = org.phone
    loaded.branding.email = org.email
  }

  const host = request.headers.get("host") ?? ""
  const slug = host.split(":")[0].split(".")[0].replace(/[^a-z0-9-]/gi, "") || "receipt"

  const messages = (await import(`../../../../../../../../messages/${locale}.json`))
    .default as Messages
  const strings = buildReceiptPdfStrings(locale, messages, loaded.data)

  const pdf = await renderReceiptPdf({
    locale,
    strings,
    data: loaded.data,
    branding: loaded.branding,
    // ?size= / ?orientation=: the reader's paper choice (phase 5, B), strict
    // allowlists defaulting to portrait A4.
    page: resolvePdfPageOptions(searchParams),
  })

  const fileName = `${slug}-receipt-${loaded.data.receiptNumber}-${locale}.pdf`

  return new NextResponse(pdf as BodyInit, {
    status: 200,
    headers: {
      "content-type": "application/pdf",
      "content-disposition": `inline; filename="${fileName}"`,
      "cache-control": "private, no-store",
    },
  })
}
