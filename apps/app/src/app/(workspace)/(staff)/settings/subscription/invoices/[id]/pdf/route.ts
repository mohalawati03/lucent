import { NextResponse } from "next/server"

import { isLocale, type Locale } from "@/i18n/config"
import { getSessionUser, hasProductRole } from "@/lib/auth"
import { loadInvoicePdfData } from "@/lib/pdf/invoice-data"
import { buildInvoicePdfStrings, type Messages } from "@/lib/pdf/invoice-strings"
import { renderInvoicePdf } from "@/lib/pdf/invoice-render"
import { createServerSupabase } from "@/lib/supabase/server"

/**
 * The Lucent subscription invoice, served to the org OWNER from their own
 * Subscription tab (§11):
 *   GET /settings/subscription/invoices/{id}/pdf?lang=ar|en
 *
 * The same document the platform-admin route serves, built by the same shared
 * pipeline (lib/pdf/invoice-data + invoice-strings + invoice-render) — one
 * builder, two gates, so the customer and Lucent can never be reading two
 * different invoices. A route handler is not wrapped by the (staff) layout's
 * gate, so it re-checks authority itself (§15: every entry point re-checks):
 * owner or a plain 404, which also never confirms the URL exists. The invoice
 * row then loads under the caller's own session, so RLS is the real boundary —
 * subscription_invoices' owner-select policy admits only the caller's own
 * org's rows, and an id from another org resolves to no row at all.
 *
 * By default the invoice renders in the org's own language; ?lang= overrides.
 * The renderer and its fonts load only inside this Node-runtime route, never
 * in a page bundle (§13).
 */
export const runtime = "nodejs"
export const dynamic = "force-dynamic"

type Params = { params: Promise<{ id: string }> }

const chooseLocale = (raw: string | null, fallback: Locale): Locale =>
  isLocale(raw) ? raw : fallback

export const GET = async (request: Request, { params }: Params) => {
  const user = await getSessionUser()
  if (!user || !hasProductRole(user, "property", "owner")) {
    return new NextResponse(null, { status: 404 })
  }

  const { id } = await params
  const supabase = await createServerSupabase()

  // The org scope, checked HERE and not inside the shared loader: the loader
  // also serves the platform-admin route, where the platform SELECT policy is
  // exactly the point. On the workspace side that same policy would let an
  // admin who is also signed into a workspace pull another org's invoice, so
  // the session's own org gates the id before the loader runs.
  const { data: owned } = await supabase
    .from("subscription_invoices")
    .select("id")
    .eq("id", id)
    .eq("org_id", user.orgId)
    .maybeSingle()
  if (!owned) return new NextResponse(null, { status: 404 })

  const loaded = await loadInvoicePdfData(supabase, id)
  if (!loaded) return new NextResponse(null, { status: 404 })

  // The org's own language by default; ?lang= overrides.
  const { searchParams } = new URL(request.url)
  const locale = chooseLocale(searchParams.get("lang"), loaded.clientLocale)

  const messages = (
    await import(`../../../../../../../../../messages/${locale}.json`)
  ).default as Messages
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
