import { NextResponse } from "next/server"

import { isLocale, type Locale } from "@/i18n/config"
import { requirePlatformAdmin } from "@/lib/admin"
import { loadInvoicePdfData } from "@/lib/pdf/invoice-data"
import { buildInvoicePdfStrings, type Messages } from "@/lib/pdf/invoice-strings"
import { renderInvoicePdf } from "@/lib/pdf/invoice-render"
import { createServerSupabase } from "@/lib/supabase/server"

/**
 * The Lucent subscription invoice, served as a real URL on the platform-admin
 * surface (§11, §8.15):
 *   GET /admin/invoices/{id}/pdf?lang=ar|en
 *
 * Gated to a platform admin — a route handler is not wrapped by the (admin)
 * layout's gate, so it re-checks authority itself (§15: every entry point
 * re-checks). requirePlatformAdmin() 404s a non-admin and refuses an admin who
 * has not cleared 2FA. The invoice row then loads under the caller's own session,
 * so RLS is the real boundary: the platform-select policy admits any org's
 * invoice, and this surface only ever runs for an admin.
 *
 * By default the invoice is produced in the CLIENT's language (§11 issues it to
 * the customer); ?lang= overrides for a Lucent operator previewing the other
 * side. The renderer and its fonts load only inside this Node-runtime route,
 * never in a page bundle (§13).
 */
export const runtime = "nodejs"
export const dynamic = "force-dynamic"

type Params = { params: Promise<{ id: string }> }

const chooseLocale = (raw: string | null, fallback: Locale): Locale =>
  isLocale(raw) ? raw : fallback

export const GET = async (request: Request, { params }: Params) => {
  const gate = await requirePlatformAdmin()
  if (!gate.ok) {
    return NextResponse.json({ ok: false, reason: gate.reason }, { status: 403 })
  }

  const { id } = await params
  const supabase = await createServerSupabase()

  const loaded = await loadInvoicePdfData(supabase, id)
  if (!loaded) return new NextResponse(null, { status: 404 })

  // The client's own language by default; ?lang= overrides.
  const { searchParams } = new URL(request.url)
  const locale = chooseLocale(searchParams.get("lang"), loaded.clientLocale)

  const messages = (await import(`../../../../../../messages/${locale}.json`))
    .default as Messages
  const strings = buildInvoicePdfStrings(locale, messages)

  const pdf = await renderInvoicePdf({
    locale,
    strings,
    data: loaded.data,
    branding: loaded.branding,
  })

  const fileName = `lucent-invoice-${loaded.data.invoiceNumber}-${locale}.pdf`

  return new NextResponse(pdf as BodyInit, {
    status: 200,
    headers: {
      "content-type": "application/pdf",
      "content-disposition": `inline; filename="${fileName}"`,
      "cache-control": "private, no-store",
    },
  })
}
