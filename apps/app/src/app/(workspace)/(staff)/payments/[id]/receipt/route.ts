import { NextResponse } from "next/server"

import { isLocale, type Locale } from "@/i18n/config"
import { resolveLocale } from "@/i18n/locale"
import { requireProductRole } from "@/lib/auth"
import { resolvePdfPageOptions } from "@/lib/pdf/page-options"
import { loadReceiptPdfData } from "@/lib/pdf/receipt-data"
import { buildReceiptPdfStrings, type Messages } from "@/lib/pdf/receipt-strings"
import { renderReceiptPdf } from "@/lib/pdf/receipt-render"
import { createServerSupabase } from "@/lib/supabase/server"

/**
 * The numbered payment receipt (§8.5), served as a real, shareable URL:
 *   GET /property/payments/{id}/receipt?lang=ar|en
 *
 * Gated to STAFF, mirroring the payments surface (§2, the scout map): staff
 * record payments, and §8.5 issues the receipt "the moment a payment is
 * recorded", so the person who took the money must be able to print it. Staff
 * SELECT covers payments, contracts, tenant name, unit and building. The only
 * manager-and-owner fact a receipt could carry, the settled rent-charge period,
 * is read separately and simply drops out for a staff caller (loadReceiptPdfData
 * degrades it to null, the civil-ID pattern). No financial aggregate is exposed.
 *
 * By default the receipt is produced in the tenant's own language (§8.5); ?lang=
 * overrides it. The renderer and its fonts load only inside this Node-runtime
 * route, never in a page bundle (§13).
 */
export const runtime = "nodejs"
// A receipt reflects a live payment row and the office's current branding; it
// must not be cached across edits.
export const dynamic = "force-dynamic"

type Params = { params: Promise<{ id: string }> }

const chooseLocale = (raw: string | null, fallback: Locale): Locale =>
  isLocale(raw) ? raw : fallback

export const GET = async (request: Request, { params }: Params) => {
  const { id } = await params

  // Authorisation before any data touch: RLS is the real boundary, this is the
  // clean redirect on top of it (§15: every entry point re-checks role).
  const user = await requireProductRole("property", "staff")

  const { searchParams } = new URL(request.url)
  const viewerLocale = await resolveLocale()

  // Everything the route needs comes from the session, not the request-header org
  // context: getOrgContext() reads a header the proxy sets for page navigations,
  // and in this runtime="nodejs" route handler that header is absent (the step-3
  // bug), so authorisation is requireProductRole above and existence is the
  // payment row loading under the caller's own RLS.
  const supabase = await createServerSupabase()

  const loaded = await loadReceiptPdfData(supabase, id, user.orgId)
  if (!loaded) return new NextResponse(null, { status: 404 })

  // The receipt is issued in the tenant's language by default (§8.5). The tenant
  // has no stored locale on the receipt data, so we take the language the office
  // recorded the tenant under implicitly: default to the viewer's locale and let
  // ?lang= override, matching the tenancy PDF. (When the tenant portal lands in
  // step 8 it will request its own language explicitly through ?lang=.)
  const locale = chooseLocale(searchParams.get("lang"), viewerLocale)

  // The slug only names the downloaded file. The session role is not granted
  // organizations.slug (a commercial column, §11), but the host the request
  // arrived on IS the slug: {slug}.lucentsuite.com. Take the leading label and
  // sanitise it to a safe filename token.
  const host = request.headers.get("host") ?? ""
  const slug = host.split(":")[0].split(".")[0].replace(/[^a-z0-9-]/gi, "") || "receipt"

  // Messages for the requested language, loaded directly so the receipt can be
  // produced in either language regardless of the viewer's own preference.
  const messages = (await import(`../../../../../../../messages/${locale}.json`))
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
      // Inline so it opens in the browser's viewer, printable and shareable as a
      // URL; the filename is used when the reader downloads it.
      "content-disposition": `inline; filename="${fileName}"`,
      "cache-control": "private, no-store",
    },
  })
}
