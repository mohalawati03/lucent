import { NextResponse } from "next/server"

import { isLocale, type Locale } from "@/i18n/config"
import { loadReceiptPdfData } from "@/lib/pdf/receipt-data"
import { buildReceiptPdfStrings, type Messages as ReceiptMessages } from "@/lib/pdf/receipt-strings"
import { renderReceiptPdf } from "@/lib/pdf/receipt-render"
import {
  buildOwnerStatementStrings,
  type Messages as StatementMessages,
} from "@/lib/pdf/owner-statement-strings"
import { renderOwnerStatementPdf } from "@/lib/pdf/owner-statement-render"
import { allowShareRequest, clientKeyFromHeaders } from "@/lib/share/rate-limit"
import { resolveShareToken } from "@/lib/share/resolve"
import { loadSharedStatement } from "@/lib/share/statement"
import { createAdminClient } from "@/lib/supabase/admin"

/**
 * The download behind the shared view (§8.15: "with a download option"). Same
 * isolation as the page: the token is hashed and resolved under the service role
 * to ONE row, and the PDF is regenerated from that row's stored params alone,
 * with the existing step-5 / step-9 renderers. A miss returns a bare 404, never
 * a body that hints at what a valid token would have produced.
 *
 * ── ?lang= IS A RENDERING CHOICE AND NOTHING ELSE ───────────────────────────
 * Every other PDF route in the app accepts ?lang=; this one did not, so the
 * only reader whose language actually matters — the tenant holding the phone —
 * was the one person with no say. It accepts it now, through the SAME isLocale
 * allowlist those routes use, and the discipline is worth stating plainly
 * because this is the one route in the product that runs with no session:
 *
 *   - it is read AFTER the token has already resolved, and it is not an input
 *     to that resolution. resolveShareToken() below is untouched: it still
 *     takes the raw path token, still hashes it, still calls the definer
 *     function that returns a row ONLY for a link that is live. A request with
 *     ?lang= resolves to exactly the row it would have resolved to without;
 *   - it cannot address a different document. Which receipt or statement is
 *     rendered comes from the resolved row (paymentId, orgId, owner/period) and
 *     from nothing on the query string, exactly as before;
 *   - it cannot widen, extend or revive anything. Expiry, revocation and the
 *     view counter all live inside resolve_share_link, which never sees it;
 *   - it cannot inject. isLocale is a two-value allowlist, so the value that
 *     reaches the message import and the filename is literally "en" or "ar" —
 *     a hostile string is not sanitised, it is simply never used;
 *   - it is not logged, and neither is the token: nothing here writes the URL
 *     anywhere, and the only console line in this path is an RPC error message.
 *
 * The fallback order is the token's stored locale, then the browser's, then
 * English — the exact chain this route had before, now with the reader's own
 * explicit answer in front of it. Responses stay `private, no-store`, so two
 * languages of one document can never be served from one cached copy.
 */
export const runtime = "nodejs"
export const dynamic = "force-dynamic"

type Params = { params: Promise<{ token: string }> }

const chooseLocale = (
  requested: string | null,
  stored: string | null,
  header: string | null
): Locale => {
  if (isLocale(requested)) return requested
  if (isLocale(stored)) return stored
  if (isLocale(header)) return header
  return "en"
}

/**
 * A filename can only be letters, digits, dot, dash and underscore. Anything
 * else becomes a dash, so no input — present or future — can close the quote
 * or open a second header line. Belt to the braces of provably-safe inputs.
 */
const safeFileName = (name: string): string =>
  name.replace(/[^A-Za-z0-9._-]/g, "-").slice(0, 120)

const gone = () => new NextResponse(null, { status: 404 })

export const GET = async (request: Request, { params }: Params) => {
  const { token } = await params

  if (!allowShareRequest(clientKeyFromHeaders(request.headers))) {
    return new NextResponse(null, { status: 429 })
  }

  const resolved = await resolveShareToken(token)
  if (!resolved) return gone()

  // Read only once the token has resolved, and used only to pick which of two
  // message files renders the SAME document the token already named.
  const requestedLocale = new URL(request.url).searchParams.get("lang")
  const headerLocale = request.headers.get("accept-language")?.slice(0, 2) ?? null
  const locale = chooseLocale(requestedLocale, resolved.locale, headerLocale)

  let pdf: Uint8Array
  let fileName: string

  if (resolved.kind === "receipt") {
    if (!resolved.paymentId) return gone()
    const admin = createAdminClient()
    const loaded = await loadReceiptPdfData(admin, resolved.paymentId, resolved.orgId)
    if (!loaded) return gone()

    const messages = (await import(`../../../../../messages/${locale}.json`))
      .default as ReceiptMessages
    const strings = buildReceiptPdfStrings(locale, messages, loaded.data)
    pdf = await renderReceiptPdf({ locale, strings, data: loaded.data, branding: loaded.branding })
    fileName = `receipt-${loaded.data.receiptNumber}-${locale}.pdf`
  } else {
    const loaded = await loadSharedStatement(token, resolved)
    if (!loaded) return gone()

    const messages = (await import(`../../../../../messages/${locale}.json`))
      .default as StatementMessages
    const strings = buildOwnerStatementStrings(locale, messages)
    pdf = await renderOwnerStatementPdf({
      locale,
      strings,
      data: loaded.data,
      branding: loaded.branding,
    })
    const scope = loaded.data.scope === "building" ? "building" : "portfolio"
    fileName = `statement-${scope}-${loaded.data.periodStart}-${loaded.data.periodEnd}-${locale}.pdf`
  }

  return new NextResponse(pdf as BodyInit, {
    status: 200,
    headers: {
      "content-type": "application/pdf",
      // A download, not an inline view: the page already showed it.
      //
      // The name goes through `safeFileName` rather than straight into the
      // header. Every part of it is provably safe TODAY — the receipt number
      // is trigger-generated and frozen, the period bounds are `date` columns,
      // the locale is en|ar — but nothing at this line said so, and a header
      // value built by raw interpolation is one edit away from carrying a
      // newline out of a column somebody later made editable.
      "content-disposition": `attachment; filename="${safeFileName(fileName)}"`,
      "cache-control": "private, no-store",
      // Route handlers don't inherit the layout's meta noindex; if a share
      // link ever leaks onto a public page, the PDF URL itself must not be
      // indexable either.
      "x-robots-tag": "noindex, nofollow",
    },
  })
}
