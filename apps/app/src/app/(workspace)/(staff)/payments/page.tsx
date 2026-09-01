import type { Metadata } from "next"
import Link from "next/link"
import { PlusIcon } from "lucide-react"
import { getTranslations } from "next-intl/server"

import { resolveContractScope } from "@/components/property/cheques/query"
import { PaymentsFilters } from "@/components/property/payments/list/payments-filters"
import {
  PaymentsCards,
  PaymentsTable,
  type PaymentRow,
} from "@/components/property/payments/list/payments-table"
import { paymentMethods, type PaymentMethod } from "@/components/property/payments/schema"
import { ExportButton } from "@/components/property/export/export-button"
import { ListStat, ListStatRow } from "@/components/property/list-surfaces"
import { CollectionPage } from "@/components/shared/collection-page"
import { ListViewPanes } from "@/components/shared/list-toolbar"
import { Button } from "@/components/ui/button"
import { Pagination } from "@/components/ui/pagination"
import { resolveLocale } from "@/i18n/locale"
import { hasProductRole, requireProductRole } from "@/lib/auth"
import { getOrgContext } from "@/lib/org"
import { displayName, formatMoney } from "@/lib/format"
import { createServerSupabase } from "@/lib/supabase/server"

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("property.payments")
  return { title: t("title") }
}

/* ── paging ──────────────────────────────────────────────────────────────────
   Sizes the office actually asks for, and never more than 100 on one page: past
   that a table wants virtualising, and this one is meant to stay a plain
   server-rendered table that prints. 50 is the default this list has always
   used, so a URL that names no size gets exactly the page it got before. */
const PAGE_SIZES = [25, 50, 100] as const
const DEFAULT_SIZE = 50

// The manager totals band sums the filtered set in the request, not the browser
// (§13). Pulling every amount would be an unbounded scan on a large org, so the
// sum is exact up to this cap and, past it, gives way to the count with a pointer
// to the collections report (§8.9, step 6) rather than a slow or wrong figure.
const TOTALS_CAP = 5000

/**
 * ONE ORDER PER COLUMN THIS TABLE SHOWS (founder item 6). The register draws
 * the receipt, the date, the amount, the method, the tenant, the unit and the
 * reference; the five below are columns on the payment row itself. The tenant
 * and the unit reach the row through the contract join, which PostgREST cannot
 * order the PARENT payments by, so neither is offered rather than faked in the
 * browser.
 *
 * Method is a Postgres enum, so its order is the sequence the enum was declared
 * in (cash → cheque → bank transfer → card → online), which groups the till
 * before the bank before the gateway.
 */
const SORT_COLUMN = {
  date: "received_at",
  amount: "amount_baisa",
  method: "method",
  receipt: "receipt_number",
  reference: "reference",
} as const

type PaymentSort = keyof typeof SORT_COLUMN

const PAYMENT_SORTS: readonly string[] = Object.keys(SORT_COLUMN)

/* ONE CURSOR SHAPE FOR EVERY ORDER: the sorted column's own value plus the row
   id. The legacy `{r, id}` shape this page issued when the received date was
   its only order is still accepted below, so an old `after=` link opens the
   page it named. */
type Cursor = { v: string | number | null; id: string }

const encodeCursor = (row: Row, sort: PaymentSort): string =>
  Buffer.from(JSON.stringify({ v: row[SORT_COLUMN[sort]], id: row.id })).toString(
    "base64url"
  )

const decodeCursor = (raw: string | undefined): Cursor | null => {
  if (!raw) return null
  try {
    const p = JSON.parse(Buffer.from(raw, "base64url").toString())
    // `r` is the received-date-only shape this page used to issue.
    const v = p?.v !== undefined ? p.v : p?.r
    if (
      typeof p?.id === "string" &&
      (v === null || typeof v === "string" || typeof v === "number")
    ) {
      return { v, id: p.id as string }
    }
  } catch {
    // A tampered cursor is just a fresh first page, not an error.
  }
  return null
}

/** A cursor value as a PostgREST literal: a figure bare, text quoted with its
 *  own quotes doubled, which is the escape that grammar uses. */
const literal = (value: string | number): string =>
  typeof value === "number" ? String(value) : `"${value.replace(/"/g, '""')}"`

/**
 * The PostgREST predicate for "row sorts strictly after the cursor" under the
 * given direction, over whichever column the reader chose.
 *
 * It is also how the list goes BACKWARDS: rows before a cursor in one direction
 * are the rows after it in the other, so the previous page is this same
 * predicate with the direction flipped, read in reverse (see the query below).
 * Ascending puts nulls first and descending last — a payment with no reference
 * leads the ascending list — matching the ORDER BY exactly, so the predicate
 * and the order can never disagree.
 */
const afterCursor = (c: Cursor, column: string, ascending: boolean): string => {
  if (ascending) {
    if (c.v === null) {
      return [`${column}.not.is.null`, `and(${column}.is.null,id.gt.${c.id})`].join(",")
    }
    return [
      `${column}.gt.${literal(c.v)}`,
      `and(${column}.eq.${literal(c.v)},id.gt.${c.id})`,
    ].join(",")
  }
  if (c.v === null) return `and(${column}.is.null,id.lt.${c.id})`
  return [
    `${column}.lt.${literal(c.v)}`,
    `${column}.is.null`,
    `and(${column}.eq.${literal(c.v)},id.lt.${c.id})`,
  ].join(",")
}

type Row = {
  id: string
  receipt_number: string
  received_at: string
  method: PaymentMethod
  amount_baisa: number
  reference: string | null
  contract_id: string
  contracts: {
    contract_number: string
    units: {
      unit_number: string
      buildings: { name_en: string; name_ar: string | null } | null
    } | null
    tenants: { name_en: string; name_ar: string | null } | null
  } | null
}

type Search = {
  q?: string
  method?: string
  building?: string
  from?: string
  to?: string
  after?: string
  before?: string
  size?: string
  sort?: string
  dir?: string
}

/**
 * The ?q= text search (phase 5, B), scoped to the payment's OWN columns —
 * receipt number and reference — because the keyset query cannot cheaply
 * search across the contract/tenant joins. The term is embedded in a PostgREST
 * `or=(...ilike...)` expression, so characters that would break that grammar
 * (commas, parentheses, wildcards) are stripped rather than escaped; nobody's
 * receipt number contains them, and a stripped term still matches broadly.
 */
const sanitizeSearch = (raw: string | undefined): string =>
  (raw ?? "").trim().slice(0, 80).replace(/[,()*%\\]/g, "")

export default async function PaymentsPage({
  searchParams,
}: {
  searchParams: Promise<Search>
}) {
  // Staff hold SELECT on payments (recording is data entry, §2), so the list is
  // staff-visible; the money TOTALS band below is gated to managers.
  const user = await requireProductRole("property", "staff")
  const [org, locale, params, t] = await Promise.all([
    getOrgContext(),
    resolveLocale(),
    searchParams,
    getTranslations("property.payments"),
  ])
  const pick = (en: string, ar: string | null) => (locale === "ar" ? ar || en : en)
  const isManager = hasProductRole(user, "property", "manager")
  const canWrite = !org?.isReadOnly

  const methodFilter =
    params.method && (paymentMethods as readonly string[]).includes(params.method)
      ? params.method
      : ""
  const buildingFilter = params.building ?? ""
  const fromFilter = params.from ?? ""
  const toFilter = params.to ?? ""
  const qFilter = sanitizeSearch(params.q)
  const qExpr = qFilter
    ? `receipt_number.ilike.*${qFilter}*,reference.ilike.*${qFilter}*`
    : ""
  // Newest money first is the register's default; every other order is one of
  // the payment's own columns, validated against what the server can execute so
  // a hand-edited param can only ever return the register's own order.
  const sort: PaymentSort = PAYMENT_SORTS.includes(params.sort ?? "")
    ? (params.sort as PaymentSort)
    : "date"
  const dir = params.dir === "asc" ? "asc" : "desc"
  const ascending = dir === "asc"
  const size = PAGE_SIZES.includes(Number(params.size) as (typeof PAGE_SIZES)[number])
    ? Number(params.size)
    : DEFAULT_SIZE
  // `before` walks the list backwards; `after` forwards. Only one can be in
  // play, and `after` wins if a URL somehow carries both.
  const forwardCursor = decodeCursor(params.after)
  const backCursor = forwardCursor ? null : decodeCursor(params.before)
  const filtered = Boolean(qFilter || methodFilter || buildingFilter || fromFilter || toFilter)

  const supabase = await createServerSupabase()

  const [buildingsRes, scope, pendingRes] = await Promise.all([
    supabase.from("buildings").select("id, name_en, name_ar").is("deleted_at", null),
    resolveContractScope(supabase, { building: buildingFilter }),
    // The count of tenant bank transfers awaiting confirmation (§8.5.1), so the
    // office sees the queue is waiting without opening it.
    supabase
      .from("payment_submissions")
      .select("id", { count: "exact", head: true })
      .eq("status", "pending")
      .is("deleted_at", null),
  ])

  const pendingTransfers = pendingRes.count ?? 0

  const buildings = ((buildingsRes.data ?? []) as {
    id: string
    name_en: string
    name_ar: string | null
  }[]).map((b) => ({ id: b.id, name: pick(b.name_en, b.name_ar) }))
  buildings.sort((a, b) => a.name.localeCompare(b.name))

  // A received-date range on a timestamptz: the "to" bound reaches the end of
  // that day so a payment recorded in the afternoon is not dropped. The three
  // filtered queries (rows, totals sum, capped count) share these bounds; each
  // builder carries a different row type, so the chain is applied inline rather
  // than through one shared helper.
  const toBound = toFilter ? `${toFilter}T23:59:59.999Z` : ""

  // The row query. Walking backwards means running the same query in the
  // opposite direction from the first row on screen, then reading the result in
  // reverse.
  const cursor = forwardCursor ?? backCursor
  const walkAscending = backCursor ? !ascending : ascending

  let query = supabase
    .from("payments")
    .select(
      "id, receipt_number, received_at, method, amount_baisa, reference, contract_id, contracts(contract_number, units(unit_number, buildings(name_en, name_ar)), tenants(name_en, name_ar))"
    )
    .is("deleted_at", null)
  if (scope) query = query.in("contract_id", scope)
  if (methodFilter) query = query.eq("method", methodFilter)
  if (fromFilter) query = query.gte("received_at", fromFilter)
  if (toBound) query = query.lte("received_at", toBound)
  // Repeated .or() groups AND together in PostgREST, so the search never
  // loosens the keyset window below.
  if (qExpr) query = query.or(qExpr)
  if (cursor) query = query.or(afterCursor(cursor, SORT_COLUMN[sort], walkAscending))

  const { data, error } = await query
    .order(SORT_COLUMN[sort], {
      ascending: walkAscending,
      nullsFirst: walkAscending,
    })
    .order("id", { ascending: walkAscending })
    .limit(size + 1)

  if (error) console.error("[payments:list]", error.message)

  const all = (data ?? []) as unknown as Row[]
  /** One row more than a page was asked for: that row IS the "there is more". */
  const overflow = all.length > size
  const page = overflow ? all.slice(0, size) : all
  const pageRows = backCursor ? [...page].reverse() : page

  // Forwards: the extra row means a next page. Backwards: the extra row means
  // there is still something before this one, and a next page is where the
  // reader just came from.
  const hasNext = backCursor ? true : overflow
  const hasPrev = backCursor ? overflow : Boolean(forwardCursor)

  // Manager totals (§2): the count and, up to the cap, the exact sum of the
  // filtered set. One bounded query for the amounts, plus a head-count only when
  // the cap is reached.
  let totals: { count: number; totalBaisa: number | null; capped: boolean } | null = null
  if (isManager) {
    let sumQuery = supabase.from("payments").select("amount_baisa").is("deleted_at", null)
    if (scope) sumQuery = sumQuery.in("contract_id", scope)
    if (methodFilter) sumQuery = sumQuery.eq("method", methodFilter)
    if (fromFilter) sumQuery = sumQuery.gte("received_at", fromFilter)
    if (toBound) sumQuery = sumQuery.lte("received_at", toBound)
    if (qExpr) sumQuery = sumQuery.or(qExpr)
    const { data: sumData } = await sumQuery.limit(TOTALS_CAP + 1)
    const amounts = (sumData ?? []) as { amount_baisa: number }[]
    const capped = amounts.length > TOTALS_CAP
    if (capped) {
      let countQuery = supabase
        .from("payments")
        .select("id", { count: "exact", head: true })
        .is("deleted_at", null)
      if (scope) countQuery = countQuery.in("contract_id", scope)
      if (methodFilter) countQuery = countQuery.eq("method", methodFilter)
      if (fromFilter) countQuery = countQuery.gte("received_at", fromFilter)
      if (toBound) countQuery = countQuery.lte("received_at", toBound)
      if (qExpr) countQuery = countQuery.or(qExpr)
      const { count } = await countQuery
      totals = { count: count ?? amounts.length, totalBaisa: null, capped: true }
    } else {
      totals = {
        count: amounts.length,
        totalBaisa: amounts.reduce((s, a) => s + Number(a.amount_baisa), 0),
        capped: false,
      }
    }
  }

  /* The denominator behind "Showing 50 of 637". It is the count the manager
     band ALREADY states, reused rather than re-queried — and it is deliberately
     withheld from a staff session, which has never been shown how much money
     passed through this office (§2). A keyset list that cannot know its total
     simply says "Showing 50 so far"; Pagination and FilterBar both handle it. */
  const total = isManager ? totals?.count : undefined

  const rows: PaymentRow[] = pageRows.map((p) => ({
    id: p.id,
    receipt_number: p.receipt_number,
    received_at: p.received_at,
    method: p.method,
    amount_baisa: p.amount_baisa,
    reference: p.reference,
    contract_id: p.contract_id,
    contract_number: p.contracts?.contract_number ?? "",
    unit_number: p.contracts?.units?.unit_number ?? "",
    buildingName: p.contracts?.units?.buildings
      ? pick(p.contracts.units.buildings.name_en, p.contracts.units.buildings.name_ar)
      : "",
    tenantName: p.contracts?.tenants
      ? displayName(p.contracts.tenants.name_en, p.contracts.tenants.name_ar, locale)
      : "",
  }))

  /* ── links ────────────────────────────────────────────────────────────────
     Every pager control is an <a href>, so the whole bar works without
     JavaScript, is middle-clickable and is bookmarkable (§13: a control rewrites
     the query string and the server re-fetches). The param names are the ones
     this page has always read, so an old bookmark still opens the same rows. */
  const baseParams = () => {
    const qs = new URLSearchParams()
    if (qFilter) qs.set("q", qFilter)
    if (methodFilter) qs.set("method", methodFilter)
    if (buildingFilter) qs.set("building", buildingFilter)
    if (fromFilter) qs.set("from", fromFilter)
    if (toFilter) qs.set("to", toFilter)
    if (sort !== "date") qs.set("sort", sort)
    if (dir === "asc") qs.set("dir", "asc")
    return qs
  }

  const hrefWith = (entries: Record<string, string>) => {
    const qs = baseParams()
    if (size !== DEFAULT_SIZE) qs.set("size", String(size))
    for (const [key, value] of Object.entries(entries)) {
      if (value) qs.set(key, value)
      else qs.delete(key)
    }
    const query = qs.toString()
    return query ? `/payments?${query}` : "/payments"
  }

  const nextHref =
    hasNext && pageRows.length > 0
      ? hrefWith({ after: encodeCursor(pageRows[pageRows.length - 1], sort) })
      : null
  const prevHref =
    hasPrev && pageRows.length > 0
      ? hrefWith({ before: encodeCursor(pageRows[0], sort) })
      : null
  const sizeHref = (next: number) => {
    const qs = baseParams()
    if (next !== DEFAULT_SIZE) qs.set("size", String(next))
    const query = qs.toString()
    return query ? `/payments?${query}` : "/payments"
  }

  const recordButton = canWrite ? (
    <Button asChild>
      <Link href="/payments/new">
        <PlusIcon aria-hidden />
        {t("record")}
      </Link>
    </Button>
  ) : undefined

  const clearFiltersButton = (
    <Button asChild variant="outline">
      <Link href="/payments">{t("filters.clear")}</Link>
    </Button>
  )

  const table = (
    <PaymentsTable
      rows={rows}
      locale={locale}
      /* The date heading IS the sort control while the list is ordered by date.
         Under any other order it goes back to being a plain heading, rather
         than flying a caret over a column nothing is sorted by. */
      dir={sort === "date" ? dir : undefined}
      canVoid={isManager && canWrite}
      empty={{
        variant: filtered ? "filtered" : "empty",
        title: filtered ? t("noMatchesTitle") : t("emptyTitle"),
        body: filtered ? t("noMatchesBody") : t("emptyBody"),
        action: filtered ? clearFiltersButton : recordButton,
      }}
    />
  )

  return (
    <CollectionPage
      /* The chrome above already prints this section's name at 32px on every page in this
         section, so the page's own <h1> was the same word twice, forty pixels
         lower and smaller — the one thing the dashboard is careful never to do.
         It stays in the document outline and comes off the screen. And the
         founder's design parts its bands with the canvas alone, so the ledger
         rule under the header goes with it. */
      hideTitle
      rule={false}
      title={t("title")}
      description={t("subtitle")}
      action={recordButton}
      secondaryActions={
        <>
          {/* §2/§8.10: staff read this list but hold no export — money leaves
              the office through a manager. The file carries the reader's
              current method/building/date narrowing and received order; the
              free-text search is a screen affordance with no export dimension. */}
          {isManager && (
            <ExportButton
              entity="payments"
              view={{
                building: buildingFilter || undefined,
                method: methodFilter || undefined,
                from: fromFilter || undefined,
                to: toFilter || undefined,
                dir,
              }}
            />
          )}
          <Button asChild variant="outline">
            <Link href="/payments/confirm">
              {t("confirm.nav")}
              {pendingTransfers > 0 && (
                <span className="numeric ms-1 rounded-full bg-pending-surface px-1.5 text-xs text-pending">
                  {pendingTransfers}
                </span>
              )}
            </Link>
          </Button>
        </>
      }
      toolbar={
        <>
          {/* Manager totals band (§2): the money aggregate staff do not see. It
              sits ABOVE the filter bar, where this page has always put it, so
              the reader meets the figure before the controls that narrow it.

              The SAME two facts, in the dashboard's pill rather than in the
              retired skin's bordered strip: the figure over the word for what it
              counts, which is the stat card's own reading order and the reason
              the two figures now line up instead of running together on one
              line. No copy changed — `totals.count` and `totals.sum` moved from
              in front of their numbers to under them. */}
          {totals && (
            <ListStatRow>
              <ListStat figure={totals.count} label={t("totals.count")} />
              {totals.capped ? (
                /* self-center: the row is a grid of stretched cells now (note
                   63), and a note should sit on the pills' midline, not hang
                   from the cell's top edge. */
                <p className="max-w-prose self-center text-2xs text-tertiary-foreground">
                  {t("totals.capped")}
                </p>
              ) : (
                <ListStat
                  figure={formatMoney(totals.totalBaisa ?? 0, locale)}
                  label={t("totals.sum")}
                />
              )}
            </ListStatRow>
          )}
          <PaymentsFilters
            buildings={buildings}
            q={qFilter}
            method={methodFilter}
            building={buildingFilter}
            from={fromFilter}
            to={toFilter}
            sort={sort}
            dir={dir}
            shown={rows.length}
            total={total}
          />
        </>
      }
      pagination={
        rows.length > 0 ? (
          <Pagination
            className="w-full"
            shown={rows.length}
            total={total}
            prevHref={prevHref}
            nextHref={nextHref}
            pageSize={{ value: size, options: [...PAGE_SIZES], href: sizeHref }}
          />
        ) : undefined
      }
    >
      {rows.length === 0 ? (
        table
      ) : (
        <ListViewPanes
          listKey="payments"
          table={table}
          cards={<PaymentsCards rows={rows} locale={locale} />}
        />
      )}
    </CollectionPage>
  )
}
