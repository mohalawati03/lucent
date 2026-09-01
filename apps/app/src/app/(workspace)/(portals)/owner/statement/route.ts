import { NextResponse } from "next/server"

import { isLocale, type Locale } from "@/i18n/config"
import { resolveLocale } from "@/i18n/locale"
import { loadOwnerStatementData } from "@/lib/pdf/owner-statement-data"
import { resolvePdfPageOptions } from "@/lib/pdf/page-options"
import {
  buildOwnerStatementStrings,
  type Messages,
} from "@/lib/pdf/owner-statement-strings"
import { renderOwnerStatementPdf } from "@/lib/pdf/owner-statement-render"
import { requirePortalOwner } from "@/lib/portal/owner-context"
import { createServerSupabase } from "@/lib/supabase/server"

/**
 * The owner statement PDF (§8.9, §8.15 point 1), served as a real, shareable URL:
 *   GET /property/owner/statement?from=YYYY-MM-DD&to=YYYY-MM-DD&building={id}&lang=ar|en
 *
 * Auth is the owner resolver, not a staff role: requirePortalOwner() resolves
 * auth.uid() to the owners row of THIS host's office (§15) and hands back the
 * owner id and org. An owner reaches only their own statement — the id used to
 * read the views is the resolved owner's, never anything on the query string,
 * and the views' own app.can_read_owner_scope predicate is the real boundary
 * under it. `building` narrows to one building or is omitted for a combined
 * statement across the whole portfolio; a building the owner does not hold
 * resolves to zero rows and a 404 (§9: never another owner's money).
 *
 * Every figure is period-correct-share by the view's construction (0007), so
 * this route does no share or date-to-share arithmetic; it only chooses the
 * period, the scope and the language, then lazy-loads the renderer (§13) so the
 * ~500KB PDF stack never enters a page bundle.
 */
export const runtime = "nodejs"
// A statement reflects live payment, charge and expense rows and the office's
// current branding; it must not be cached across edits.
export const dynamic = "force-dynamic"

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/

const isValidDate = (value: string | null): value is string =>
  !!value && DATE_RE.test(value) && !Number.isNaN(new Date(`${value}T00:00:00Z`).getTime())

/** First and last day of the current calendar month, the sensible default when
 *  the owner has not yet chosen a period. */
const currentMonth = (): { from: string; to: string } => {
  const now = new Date()
  const y = now.getUTCFullYear()
  const m = now.getUTCMonth()
  const first = new Date(Date.UTC(y, m, 1))
  const last = new Date(Date.UTC(y, m + 1, 0))
  return { from: first.toISOString().slice(0, 10), to: last.toISOString().slice(0, 10) }
}

const chooseLocale = (raw: string | null, fallback: Locale): Locale =>
  isLocale(raw) ? raw : fallback

export const GET = async (request: Request) => {
  // Authorisation before any data touch: the views enforce the boundary, this
  // is the clean identity on top of them (§15: every entry point re-resolves).
  const owner = await requirePortalOwner()

  const { searchParams } = new URL(request.url)
  const viewerLocale = await resolveLocale()

  const rawFrom = searchParams.get("from")
  const rawTo = searchParams.get("to")
  const fallback = currentMonth()
  let from = isValidDate(rawFrom) ? rawFrom : fallback.from
  let to = isValidDate(rawTo) ? rawTo : fallback.to
  // A reversed range is a typo, not a query; swap rather than return nothing.
  if (from > to) [from, to] = [to, from]

  const rawBuilding = searchParams.get("building")
  const buildingId = rawBuilding && rawBuilding.trim() !== "" ? rawBuilding : null

  const supabase = await createServerSupabase()

  const loaded = await loadOwnerStatementData(supabase, {
    ownerId: owner.id,
    orgId: owner.orgId,
    buildingId,
    from,
    to,
  })
  if (!loaded) return new NextResponse(null, { status: 404 })

  // The statement is produced in the owner's language by default; ?lang=
  // overrides it (the office may send an English copy of an Arabic owner's
  // statement, or the reverse). The tree is loaded directly so the language is
  // independent of the viewer's own preference.
  const locale = chooseLocale(searchParams.get("lang"), viewerLocale)

  // The slug only names the downloaded file. The host the request arrived on IS
  // the slug ({slug}.lucentsuite.com); take the leading label and sanitise it.
  const host = request.headers.get("host") ?? ""
  const slug = host.split(":")[0].split(".")[0].replace(/[^a-z0-9-]/gi, "") || "statement"

  const messages = (await import(`../../../../../../messages/${locale}.json`))
    .default as Messages
  const strings = buildOwnerStatementStrings(locale, messages)

  const pdf = await renderOwnerStatementPdf({
    locale,
    strings,
    data: loaded.data,
    branding: loaded.branding,
    // ?size= / ?orientation=: the reader's paper choice (phase 5, B), strict
    // allowlists defaulting to portrait A4.
    page: resolvePdfPageOptions(searchParams),
  })

  const scopeToken =
    loaded.data.scope === "building" ? "building" : "portfolio"
  const fileName = `${slug}-statement-${scopeToken}-${from}-${to}-${locale}.pdf`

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
