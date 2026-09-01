import type { Metadata } from "next"
import Link from "next/link"
import { getTranslations } from "next-intl/server"
import { PlusIcon } from "lucide-react"

import { UtilityBillsFilterBar } from "@/components/property/utilities/utility-bills-filter-bar"
import {
  UtilityBillsCards,
  UtilityBillsTable,
  type UtilityBillRow,
} from "@/components/property/utilities/utility-bills-table"
import {
  billResponsibles,
  billStatuses,
  utilityTypes,
} from "@/components/property/utilities/schema"
import { ExportButton } from "@/components/property/export/export-button"
import { CollectionPage } from "@/components/shared/collection-page"
import { ListViewPanes } from "@/components/shared/list-toolbar"
import { Button } from "@/components/ui/button"
import { Pagination } from "@/components/ui/pagination"
import { resolveLocale } from "@/i18n/locale"
import { hasProductRole, requireProductRole } from "@/lib/auth"
import { getOrgContext } from "@/lib/org"
import { createServerSupabase } from "@/lib/supabase/server"

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("property.utilities")
  return { title: t("title") }
}

/* ── paging ──────────────────────────────────────────────────────────────────
   The default is the 100 this list has always returned, so an existing link,
   an existing cursor and an office's muscle memory all land on exactly the page
   they landed on before. The two smaller sizes are there for a reader who wants
   a screenful rather than a scroll. */
const PAGE_SIZES = [25, 50, 100] as const
const DEFAULT_SIZE = 100

type BillJoined = {
  id: string
  type: string
  period_start: string
  period_end: string
  previous_reading: number | string | null
  current_reading: number | string | null
  amount_baisa: number | string
  due_date: string | null
  status: string
  responsible: string
  unit_id: string
  units: {
    unit_number: string
    building_id: string
    buildings: { name_en: string; name_ar: string | null } | null
  } | null
}

/**
 * ONE ORDER PER COLUMN THIS TABLE SHOWS (founder item 6). The register draws
 * the type, the unit, the period, the consumption, the amount, the due date and
 * the status; five of those are columns on the bill itself and are offered
 * here. The unit and its building arrive through a join, which PostgREST cannot
 * order the PARENT rows by, and consumption is a subtraction with no column at
 * all — so neither is offered rather than being faked in the browser.
 *
 * Status and type are Postgres enums, so their order is the sequence the enum
 * was declared in (unpaid → paid → disputed, electricity → water → … ), which
 * is the order the office already reads them in.
 */
const SORT_COLUMN = {
  period: "period_end",
  due: "due_date",
  amount: "amount_baisa",
  status: "status",
  type: "type",
} as const

type BillSort = keyof typeof SORT_COLUMN

const BILL_SORTS: readonly string[] = Object.keys(SORT_COLUMN)

/* ── the cursor ──────────────────────────────────────────────────────────────
   Keyset, not OFFSET (§13): deep pages stay cheap where OFFSET would not. ONE
   SHAPE FOR EVERY ORDER — the sorted column's own value plus the row id, base64
   in the URL. The legacy `{p, id}` shape this page issued when the period was
   its only order is still accepted below, so a bookmarked `after=` opens the
   page it always named. */
type Cursor = { v: string | number | null; id: string }

const encodeCursor = (row: BillJoined, sort: BillSort): string =>
  Buffer.from(JSON.stringify({ v: row[SORT_COLUMN[sort]], id: row.id })).toString(
    "base64url"
  )

const decodeCursor = (raw: string | undefined): Cursor | null => {
  if (!raw) return null
  try {
    const p = JSON.parse(Buffer.from(raw, "base64url").toString())
    // `p` is the period-only shape this page used to issue; an old link still
    // lands on the page it named.
    const v = p?.v !== undefined ? p.v : p?.p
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
 * "Sorts strictly after the cursor" under the given direction — and therefore
 * also how the list goes BACKWARDS: the rows before a cursor in one direction
 * are the rows after it in the other, so the previous page is this same
 * predicate with the direction flipped, read in reverse.
 *
 * Ascending orders nulls first (a bill with no due date leads the ascending
 * list); descending is its exact mirror, so the two predicates are mirrors too.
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

/** A search term, reduced to what may safely ride inside a PostgREST filter. */
const cleanSearch = (raw: string): string =>
  raw
    .replace(/[%_,()"'\\*]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 40)

export default async function UtilityBillsPage({
  searchParams,
}: {
  searchParams: Promise<{
    q?: string
    building?: string
    type?: string
    status?: string
    responsible?: string
    sort?: string
    dir?: string
    size?: string
    after?: string
    before?: string
  }>
}) {
  const user = await requireProductRole("property", "staff")
  const [org, locale, params] = await Promise.all([
    getOrgContext(),
    resolveLocale(),
    searchParams,
  ])
  const t = await getTranslations("property.utilities")

  const canWrite = !org?.isReadOnly
  const canManage = canWrite && hasProductRole(user, "property", "manager")
  // §2/§8.10: staff hold no export; a manager exports the current filtered
  // view — including on a read-only org, exactly as the other registers allow.
  const canExport = hasProductRole(user, "property", "manager")
  const pick = (en: string, ar: string | null) => (locale === "ar" ? ar || en : en)

  /* ── what the URL is asking for ───────────────────────────────────────────
     The four filters and the direction are unchanged, param for param and
     value for value. Every one is validated against what the server can
     actually answer, so a hand-edited param can only ever widen back to the
     default view. */
  const search = cleanSearch(params.q ?? "")
  const buildingFilter = params.building ?? ""
  const typeFilter =
    params.type && (utilityTypes as readonly string[]).includes(params.type) ? params.type : ""
  const statusFilter =
    params.status && (billStatuses as readonly string[]).includes(params.status)
      ? params.status
      : ""
  const responsibleFilter =
    params.responsible && (billResponsibles as readonly string[]).includes(params.responsible)
      ? params.responsible
      : ""
  const filtered = Boolean(
    search || buildingFilter || typeFilter || statusFilter || responsibleFilter
  )
  // Newest period first is the office's default; every other order is one of
  // the columns above, validated against what the server can execute so a
  // hand-edited param can only ever return the register's own order.
  const sort: BillSort = BILL_SORTS.includes(params.sort ?? "")
    ? (params.sort as BillSort)
    : "period"
  // The keyset comparator below flips with the direction, so paging stays
  // correct both ways rather than silently re-reading the first page.
  const dir: "asc" | "desc" = params.dir === "asc" ? "asc" : "desc"
  const ascending = dir === "asc"
  const size = PAGE_SIZES.includes(Number(params.size) as (typeof PAGE_SIZES)[number])
    ? Number(params.size)
    : DEFAULT_SIZE
  // `before` walks the list backwards; `after` forwards. Only one can be in
  // play, and `after` wins if a URL somehow carries both.
  const forwardCursor = decodeCursor(params.after)
  const backCursor = forwardCursor ? null : decodeCursor(params.before)

  const supabase = await createServerSupabase()

  const buildingsRes = await supabase
    .from("buildings")
    .select("id, name_en, name_ar")
    .is("deleted_at", null)
  const buildings = (buildingsRes.data ?? []) as {
    id: string
    name_en: string
    name_ar: string | null
  }[]
  const filterOptions = buildings.map((b) => ({ id: b.id, name: pick(b.name_en, b.name_ar) }))

  /* The search's building arm: the bill's own number is a column here, but the
     building name lives two joins away, and PostgREST cannot or() across
     tables. The buildings are already in hand from the menu read above, so the
     name match runs over that same RLS-scoped list, and one bounded round trip
     resolves the matching buildings to unit ids (§13) for the or() below.
     Capped at 200: a term matching more units than that is not yet a search,
     and the bill-number arm still answers exactly. */
  const needle = search.toLowerCase()
  const matchedBuildingIds = search
    ? buildings
        .filter((b) => `${b.name_en} ${b.name_ar ?? ""}`.toLowerCase().includes(needle))
        .map((b) => b.id)
    : []
  let searchUnitIds: string[] = []
  if (matchedBuildingIds.length > 0) {
    const { data: unitRows } = await supabase
      .from("units")
      .select("id")
      .in("building_id", matchedBuildingIds)
      .is("deleted_at", null)
      .limit(200)
    searchUnitIds = ((unitRows ?? []) as { id: string }[]).map((r) => r.id)
  }

  /**
   * WHAT THE READER IS ASKING FOR, as data — declared once and applied to BOTH
   * queries below, so the rows and the denominator can never disagree about
   * what "of 316" means.
   *
   * building_id lives on units, so the building filter joins through the unit
   * with an inner embed; the other three are columns on the bill itself. The
   * embed therefore has to be in the count's select too, which is why the
   * select string is shared rather than written twice.
   */
  const EMBED = "units!inner(unit_number, building_id, buildings(name_en, name_ar))"

  type FilterOp = { op: "is" | "eq"; column: string; value: string | null }

  const filterOps: FilterOp[] = [{ op: "is", column: "deleted_at", value: null }]
  if (buildingFilter) {
    filterOps.push({ op: "eq", column: "units.building_id", value: buildingFilter })
  }
  if (typeFilter) filterOps.push({ op: "eq", column: "type", value: typeFilter })
  if (statusFilter) filterOps.push({ op: "eq", column: "status", value: statusFilter })
  if (responsibleFilter) {
    filterOps.push({ op: "eq", column: "responsible", value: responsibleFilter })
  }

  /** The two builder methods those ops use, and nothing else. Naming the real
   *  PostgREST builder here instead sends the compiler into supabase's own
   *  generics (TS2589) for no gain: the contract is "a filter returns itself". */
  type Filterable = Record<FilterOp["op"], (column: string, value: never) => Filterable>

  const applyFilters = <T,>(query: T): T => {
    let q = query as unknown as Filterable
    for (const filter of filterOps) q = q[filter.op](filter.column, filter.value as never)
    return q as unknown as T
  }

  /* The search, as one or(): the bill number directly, the building through
     the unit ids resolved above. Applied to BOTH queries below exactly as the
     ops are, so the rows and the denominator agree about what matched. */
  const searchOr = search
    ? [
        `bill_number.ilike.%${search}%`,
        ...(searchUnitIds.length > 0
          ? [`unit_id.in.(${searchUnitIds.join(",")})`]
          : []),
      ].join(",")
    : ""
  type Orable = { or: (filter: string) => unknown }
  const applySearch = <T,>(query: T): T =>
    searchOr ? ((query as unknown as Orable).or(searchOr) as T) : query

  const cursor = forwardCursor ?? backCursor
  // Walking backwards means running the same query in the opposite direction
  // from the first row on screen, then reading the result in reverse.
  const walkAscending = backCursor ? !ascending : ascending

  let rowsQuery = applySearch(
    applyFilters(
      supabase
        .from("utility_bills")
        .select(
          `id, type, period_start, period_end, previous_reading, current_reading, amount_baisa, due_date, status, responsible, unit_id, ${EMBED}`
        )
    )
  )
  if (cursor) {
    rowsQuery = rowsQuery.or(afterCursor(cursor, SORT_COLUMN[sort], walkAscending))
  }

  /* The page and its denominator, in parallel. The count is `head: true`, so it
     is a COUNT on the server and not a second set of rows on the wire. */
  const [rowsRes, countRes] = await Promise.all([
    rowsQuery
      .order(SORT_COLUMN[sort], {
        ascending: walkAscending,
        nullsFirst: walkAscending,
      })
      .order("id", { ascending: walkAscending })
      .limit(size + 1),
    applySearch(
      applyFilters(
        supabase
          .from("utility_bills")
          .select(`id, ${EMBED}`, { count: "exact", head: true })
      )
    ),
  ])

  if (rowsRes.error) console.error("[utilities:list]", rowsRes.error.message)
  if (countRes.error) console.error("[utilities:count]", countRes.error.message)

  const fetched = (rowsRes.data ?? []) as unknown as BillJoined[]
  // A count that did not run is stated as unknown ("Showing 100 so far"), never
  // as a zero the rows on screen would contradict.
  const total = countRes.error ? undefined : (countRes.count ?? 0)
  /** One row more than a page was asked for: that row IS the "there is more". */
  const overflow = fetched.length > size
  const pageRows = overflow ? fetched.slice(0, size) : fetched
  const bills = backCursor ? [...pageRows].reverse() : pageRows

  // Forwards: the extra row means a next page. Backwards: the extra row means
  // there is still something before this one, and a next page is where the
  // reader just came from.
  const hasNext = backCursor ? true : overflow
  const hasPrev = backCursor ? overflow : Boolean(forwardCursor)

  const rows: UtilityBillRow[] = bills.map((b) => {
    const buildingName = b.units?.buildings
      ? pick(b.units.buildings.name_en, b.units.buildings.name_ar)
      : ""
    const unitNumber = b.units?.unit_number ?? "–"
    return {
      id: b.id,
      type: b.type,
      period_start: b.period_start,
      period_end: b.period_end,
      previous_reading: b.previous_reading,
      current_reading: b.current_reading,
      amount_baisa: b.amount_baisa,
      due_date: b.due_date,
      status: b.status,
      responsible: b.responsible,
      unitNumber,
      buildingName: buildingName || undefined,
      unitHref: `/units/${b.unit_id}`,
    }
  })

  /* ── links ────────────────────────────────────────────────────────────────
     Every pager control is an <a href>, so the whole bar works without
     JavaScript, is middle-clickable and is bookmarkable: a control rewrites the
     query string and the server re-fetches. */
  const baseParams = () => {
    const qs = new URLSearchParams()
    if (search) qs.set("q", search)
    if (buildingFilter) qs.set("building", buildingFilter)
    if (typeFilter) qs.set("type", typeFilter)
    if (statusFilter) qs.set("status", statusFilter)
    if (responsibleFilter) qs.set("responsible", responsibleFilter)
    if (sort !== "period") qs.set("sort", sort)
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
    return query ? `/utilities?${query}` : "/utilities"
  }

  const nextHref =
    hasNext && bills.length > 0
      ? hrefWith({ after: encodeCursor(bills[bills.length - 1], sort) })
      : null
  const prevHref =
    hasPrev && bills.length > 0
      ? hrefWith({ before: encodeCursor(bills[0], sort) })
      : null
  const sizeHref = (next: number) => {
    const qs = baseParams()
    if (next !== DEFAULT_SIZE) qs.set("size", String(next))
    const query = qs.toString()
    return query ? `/utilities?${query}` : "/utilities"
  }

  const addButton = canWrite ? (
    <Button asChild>
      <Link href="/utilities/new">
        <PlusIcon aria-hidden />
        {t("add")}
      </Link>
    </Button>
  ) : undefined

  const clearFiltersButton = (
    <Button asChild variant="outline">
      <Link href="/utilities">{t("clearFilters")}</Link>
    </Button>
  )

  const table = (
    <UtilityBillsTable
      rows={rows}
      locale={locale}
      canWrite={canWrite}
      canManage={canManage}
      showUnit
      /* The period heading IS the sort control while the list is ordered by
         period. Under any other order it goes back to being a plain heading,
         rather than flying a caret over a column nothing is sorted by. */
      dir={sort === "period" ? dir : undefined}
      empty={{
        variant: filtered ? "filtered" : "empty",
        title: filtered ? t("noMatchesTitle") : t("emptyTitle"),
        body: filtered ? t("noMatchesBody") : t("emptyBody"),
        action: filtered ? clearFiltersButton : addButton,
      }}
    />
  )

  return (
    <CollectionPage
      /* The chrome prints this list's name at 32px directly above; the <h1>
         stays in the outline and comes off the screen rather than saying it
         twice. And the founder's design parts its bands with the canvas, so
         the ledger rule under the header goes with it. */
      hideTitle
      rule={false}
      title={t("title")}
      description={t("subtitle")}
      action={addButton}
      secondaryActions={
        canExport ? (
          <ExportButton
            entity="utility_bills"
            view={{
              building: buildingFilter || undefined,
              status: statusFilter || undefined,
              type: typeFilter || undefined,
              responsible: responsibleFilter || undefined,
              dir,
            }}
          />
        ) : undefined
      }
      toolbar={
        <UtilityBillsFilterBar
          buildings={filterOptions}
          building={buildingFilter}
          type={typeFilter}
          status={statusFilter}
          responsible={responsibleFilter}
          q={search}
          sort={sort}
          dir={dir}
          shown={rows.length}
          total={total}
        />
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
          listKey="utilities"
          table={table}
          cards={<UtilityBillsCards rows={rows} locale={locale} />}
        />
      )}
    </CollectionPage>
  )
}
