import type { Metadata } from "next"
import Link from "next/link"
import { getTranslations } from "next-intl/server"
import { PlusIcon } from "lucide-react"

import { UnitsFilterBar } from "@/components/property/units/units-filter-bar"
import {
  UnitsCards,
  UnitsTable,
  type UnitSortField,
  type UnitTableRow,
} from "@/components/property/units/units-table"
import { currentTenantsFor } from "@/components/property/units/current-tenants"
import { CollectionPage } from "@/components/shared/collection-page"
import { ListViewPanes } from "@/components/shared/list-toolbar"
import type { SavedFilterView } from "@/components/shared/filter-bar"
import { ExportButton } from "@/components/property/export/export-button"
import { Button } from "@/components/ui/button"
import { Pagination } from "@/components/ui/pagination"
import { resolveLocale } from "@/i18n/locale"
import { hasProductRole, requireProductRole } from "@/lib/auth"
import { getOrgContext } from "@/lib/org"
import { createServerSupabase } from "@/lib/supabase/server"
import {
  unitStatuses,
  unitTypes,
  spaceUnitTypes,
  type UnitStatus,
  type UnitType,
} from "@/components/property/units/schema"

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("property.units")
  return { title: t("title") }
}

/* ── paging ──────────────────────────────────────────────────────────────────
   Sizes the office actually asks for, and never more than 100 on one page: past
   that a table wants virtualising (§7), and this one is meant to stay a plain
   server-rendered table that prints. */
const PAGE_SIZES = [25, 50, 100] as const
const DEFAULT_SIZE = 50

type UnitRow = {
  id: string
  building_id: string
  unit_number: string
  floor: number | null
  type: UnitType
  bedrooms: number | null
  bathrooms: number | null
  area_sqm: number | null
  status: UnitStatus
  market_rent_baisa: number
  archived_at: string | null
}

/* ── the cursor ──────────────────────────────────────────────────────────────
   Keyset, not OFFSET (§13): a real office holds thousands of units and OFFSET
   degrades once the pages get deep. The cursor is the last row's full sort
   tuple, base64 in the URL.

   TWO SHAPES, because the list sorts one composite way and several plain ones.
   The default order is the composite the page has always used (building, floor,
   unit_number, id) and its cursor is byte-for-byte the one it shipped — an old
   link still opens the same page. Every OTHER order is one column plus id, so
   it shares a single two-field cursor whose value is whatever that column
   holds: a figure (rent, area, floor) or an enum (status, type). A cursor from
   the wrong shape is simply not a cursor: it decodes to null and the reader
   gets a clean first page. */
type CompositeCursor = { b: string; f: number | null; u: string; id: string }
type ValueCursor = { v: string | number | null; id: string }
type Cursor =
  | { kind: "composite"; value: CompositeCursor }
  | { kind: "value"; value: ValueCursor }

/**
 * ONE ORDER PER COLUMN THIS TABLE SHOWS (founder item 6). Unit number is the
 * composite above; the five below are single columns the server can order by
 * directly. Status and type are Postgres enums, so their order is the order the
 * enum was declared in (vacant → occupied → reserved → maintenance, apartment →
 * … → land), which is the sequence the office already reads them in — never
 * alphabetical noise.
 */
const SORT_COLUMN = {
  rent: "market_rent_baisa",
  area: "area_sqm",
  floor: "floor",
  status: "status",
  type: "type",
} as const

type ValueSort = keyof typeof SORT_COLUMN
type UnitSort = "unit" | ValueSort

const UNIT_SORTS: readonly string[] = ["unit", ...Object.keys(SORT_COLUMN)]

const encodeCursor = (row: UnitRow, sort: UnitSort): string => {
  const payload =
    sort === "unit"
      ? { b: row.building_id, f: row.floor, u: row.unit_number, id: row.id }
      : { v: row[SORT_COLUMN[sort]], id: row.id }
  return Buffer.from(JSON.stringify(payload)).toString("base64url")
}

const decodeCursor = (raw: string | undefined, sort: UnitSort): Cursor | null => {
  if (!raw) return null
  try {
    const parsed = JSON.parse(Buffer.from(raw, "base64url").toString())
    if (sort === "unit") {
      if (
        typeof parsed?.b === "string" &&
        typeof parsed?.u === "string" &&
        typeof parsed?.id === "string" &&
        (parsed.f === null || typeof parsed.f === "number")
      ) {
        return { kind: "composite", value: parsed as CompositeCursor }
      }
      return null
    }
    if (
      typeof parsed?.id === "string" &&
      (parsed.v === null ||
        typeof parsed.v === "number" ||
        typeof parsed.v === "string")
    ) {
      return { kind: "value", value: parsed as ValueCursor }
    }
  } catch {
    // A tampered cursor is just a fresh first page, not an error.
  }
  return null
}

/**
 * The PostgREST predicate for "row sorts strictly after the cursor" under the
 * current direction. Ascending orders nulls-first; descending is its exact
 * mirror (nulls-last), so the two predicates are mirrors too.
 *
 * It is also how the list goes BACKWARDS: rows before a cursor in one direction
 * are the rows after it in the other, so the previous page is this same
 * predicate with the direction flipped, read in reverse (see the query below).
 */
const afterComposite = (c: CompositeCursor, ascending: boolean): string => {
  const u = c.u.replace(/"/g, '""')
  const same = `building_id.eq.${c.b}`
  const floorEq = c.f === null ? "floor.is.null" : `floor.eq.${c.f}`
  if (ascending) {
    const floorAfter =
      c.f === null ? `${same},floor.not.is.null` : `${same},floor.gt.${c.f}`
    return [
      `building_id.gt.${c.b}`,
      `and(${floorAfter})`,
      `and(${same},${floorEq},unit_number.gt."${u}")`,
      `and(${same},${floorEq},unit_number.eq."${u}",id.gt.${c.id})`,
    ].join(",")
  }
  return [
    `building_id.lt.${c.b}`,
    ...(c.f === null
      ? []
      : [`and(${same},floor.lt.${c.f})`, `and(${same},floor.is.null)`]),
    `and(${same},${floorEq},unit_number.lt."${u}")`,
    `and(${same},${floorEq},unit_number.eq."${u}",id.lt.${c.id})`,
  ].join(",")
}

/** A cursor value as a PostgREST literal: a figure bare, text quoted with its
 *  own quotes doubled — the escape that grammar uses, and the same one the
 *  composite predicate above applies to a unit number. */
const literal = (value: string | number): string =>
  typeof value === "number" ? String(value) : `"${value.replace(/"/g, '""')}"`

const afterValue = (c: ValueCursor, column: string, ascending: boolean): string => {
  if (ascending) {
    // nulls first: past a null cursor lie the remaining nulls and then every
    // row that has a value.
    if (c.v === null) {
      return [`${column}.not.is.null`, `and(${column}.is.null,id.gt.${c.id})`].join(",")
    }
    return [
      `${column}.gt.${literal(c.v)}`,
      `and(${column}.eq.${literal(c.v)},id.gt.${c.id})`,
    ].join(",")
  }
  // nulls last: past a value lie the smaller values and then the null block.
  if (c.v === null) return `and(${column}.is.null,id.lt.${c.id})`
  return [
    `${column}.lt.${literal(c.v)}`,
    `${column}.is.null`,
    `and(${column}.eq.${literal(c.v)},id.lt.${c.id})`,
  ].join(",")
}

const afterCursor = (cursor: Cursor, sort: UnitSort, ascending: boolean): string =>
  cursor.kind === "composite"
    ? afterComposite(cursor.value, ascending)
    : afterValue(cursor.value, SORT_COLUMN[sort as ValueSort], ascending)

/** A search term, reduced to what may safely ride inside a PostgREST filter. */
const cleanSearch = (raw: string): string =>
  raw
    .replace(/[%_,()"'\\*]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 40)

export default async function UnitsPage({
  searchParams,
}: {
  searchParams: Promise<{
    q?: string
    building?: string
    status?: string
    type?: string
    over30?: string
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
  const t = await getTranslations("property.units")

  const canWrite = !org?.isReadOnly
  // §2/§8.10: staff hold no export; a manager exports the current filtered view.
  const canManage = hasProductRole(user, "property", "manager")
  const pick = (en: string, ar: string | null) => (locale === "ar" ? ar || en : en)

  /* ── what the URL is asking for ───────────────────────────────────────────
     Every value is validated against what the SERVER can actually answer, so a
     hand-edited param can only ever produce the default view. */
  const search = cleanSearch(params.q ?? "")
  const buildingFilter = params.building ?? ""
  const statusFilter =
    params.status && (unitStatuses as readonly string[]).includes(params.status)
      ? params.status
      : ""
  const typeFilter =
    params.type && (unitTypes as readonly string[]).includes(params.type)
      ? params.type
      : ""
  // 0051: archived units (sold or ended, kept for the record) are history —
  // out of the list unless the status filter asks for them by name.
  const archivedView = params.status === "archived"
  // "Vacant over 30 days" (dashboard Band 2): vacant AND vacant_since <=
  // today - 30. It is the counted set behind the queue's units_vacant row, so
  // the link opens exactly it rather than every vacancy.
  const over30 = params.over30 === "1"
  const over30Cutoff = (() => {
    const d = new Date()
    d.setDate(d.getDate() - 30)
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(
      d.getDate()
    ).padStart(2, "0")}`
  })()
  const sort: UnitSort = UNIT_SORTS.includes(params.sort ?? "")
    ? (params.sort as UnitSort)
    : "unit"
  const dir = params.dir === "desc" ? "desc" : "asc"
  const ascending = dir === "asc"
  const size = PAGE_SIZES.includes(Number(params.size) as (typeof PAGE_SIZES)[number])
    ? Number(params.size)
    : DEFAULT_SIZE
  // `before` walks the list backwards; `after` forwards. Only one can be in
  // play, and `after` wins if a URL somehow carries both.
  const forwardCursor = decodeCursor(params.after, sort)
  const backCursor = forwardCursor ? null : decodeCursor(params.before, sort)
  const filtered = Boolean(
    search || buildingFilter || statusFilter || typeFilter || over30 || archivedView
  )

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
  const buildingName = new Map(buildings.map((b) => [b.id, pick(b.name_en, b.name_ar)]))
  const filterOptions = buildings.map((b) => ({ id: b.id, name: pick(b.name_en, b.name_ar) }))

  /**
   * WHAT THE READER IS ASKING FOR, as data — declared once and applied to BOTH
   * queries below, so the rows and the denominator can never disagree about
   * what "of 312" means.
   */
  type FilterOp =
    | { op: "is"; column: string; value: null }
    | { op: "eq" | "lte" | "ilike"; column: string; value: string }
    | { op: "in"; column: string; value: readonly string[] }

  const filterOps: FilterOp[] = [{ op: "is", column: "deleted_at", value: null }]
  if (search) {
    filterOps.push({ op: "ilike", column: "unit_number", value: `%${search}%` })
  }
  if (buildingFilter) {
    filterOps.push({ op: "eq", column: "building_id", value: buildingFilter })
  }
  if (over30) {
    // vacant AND vacant_since <= today - 30 — the exact predicate
    // dashboard_queue_counts (0015) uses for units_vacant, so the count on the
    // dashboard and the list behind it agree.
    filterOps.push({ op: "eq", column: "status", value: "vacant" })
    filterOps.push({ op: "lte", column: "vacant_since", value: over30Cutoff })
    // 0056: a billboard or a parking space is not a vacancy (the queue's own rule).
    filterOps.push({ op: "in", column: "type", value: spaceUnitTypes })
  } else if (statusFilter) {
    filterOps.push({ op: "eq", column: "status", value: statusFilter })
  }
  if (typeFilter) filterOps.push({ op: "eq", column: "type", value: typeFilter })

  /** The four builder methods those ops use, and nothing else. Naming the real
   *  PostgREST builder here instead sends the compiler into supabase's own
   *  generics (TS2589) for no gain: the contract is "a filter returns itself". */
  type Filterable = Record<FilterOp["op"], (column: string, value: never) => Filterable>

  const applyFilters = <T,>(query: T): T => {
    let q = query as unknown as Filterable
    for (const filter of filterOps) q = q[filter.op](filter.column, filter.value as never)
    // The archive split rides on every query, rows and count alike.
    const archive = q as unknown as {
      is: (column: string, value: null) => Filterable
      not: (column: string, operator: string, value: null) => Filterable
    }
    q = archivedView ? archive.not("archived_at", "is", null) : archive.is("archived_at", null)
    return q as unknown as T
  }

  /* The page and its denominator, in parallel. The count is `head: true`, so it
     is a COUNT on the server and not a second set of rows on the wire. */
  const cursor = forwardCursor ?? backCursor
  // Walking backwards means running the same query in the opposite direction
  // from the first row on screen, then reading the result in reverse.
  const walkAscending = backCursor ? !ascending : ascending

  let rowsQuery = applyFilters(
    supabase
      .from("units")
      .select(
        "id, building_id, unit_number, floor, type, bedrooms, bathrooms, area_sqm, status, market_rent_baisa, archived_at"
      )
  )
  if (cursor) rowsQuery = rowsQuery.or(afterCursor(cursor, sort, walkAscending))

  rowsQuery =
    sort === "unit"
      ? rowsQuery
          .order("building_id", { ascending: walkAscending })
          .order("floor", { ascending: walkAscending, nullsFirst: walkAscending })
          .order("unit_number", { ascending: walkAscending })
      : rowsQuery.order(SORT_COLUMN[sort], {
          ascending: walkAscending,
          nullsFirst: walkAscending,
        })

  const [rowsRes, countRes] = await Promise.all([
    rowsQuery.order("id", { ascending: walkAscending }).limit(size + 1),
    applyFilters(supabase.from("units").select("id", { count: "exact", head: true })),
  ])

  if (rowsRes.error) console.error("[units:list]", rowsRes.error.message)
  if (countRes.error) console.error("[units:count]", countRes.error.message)

  const fetched = (rowsRes.data ?? []) as UnitRow[]
  const total = countRes.count ?? 0
  /** One row more than a page was asked for: that row IS the "there is more". */
  const overflow = fetched.length > size
  const page = overflow ? fetched.slice(0, size) : fetched
  const units = backCursor ? [...page].reverse() : page

  // Forwards: the extra row means a next page. Backwards: the extra row means
  // there is still something before this one, and a next page is where the
  // reader just came from.
  const hasNext = backCursor ? true : overflow
  const hasPrev = backCursor ? overflow : Boolean(forwardCursor)

  const tenants = await currentTenantsFor(
    supabase,
    units.map((u) => u.id),
    locale
  )

  const rows: UnitTableRow[] = units.map((u) => ({
    id: u.id,
    unit_number: u.unit_number,
    floor: u.floor,
    type: u.type,
    bedrooms: u.bedrooms,
    bathrooms: u.bathrooms,
    area_sqm: u.area_sqm,
    status: u.status,
    market_rent_baisa: u.market_rent_baisa,
    buildingName: buildingName.get(u.building_id) ?? "–",
    tenantName: tenants.get(u.id) ?? null,
    archived: Boolean(u.archived_at),
  }))

  /* ── saved views ──────────────────────────────────────────────────────────
     The caller's own named filter sets, from the table the scope selector
     already uses (saved_views, 0034 — `scope_type = 'custom'` is the shape it
     reserved for exactly this). Read under the caller's session, so RLS answers
     "whose views are these"; an office whose database predates 0034 gets an
     error here and simply has no saved views, never a broken list. */
  const viewsRes = await supabase
    .from("saved_views")
    .select("id, name, filters")
    .eq("scope_type", "custom")
    .order("created_at")
  const savedViews: SavedFilterView[] = viewsRes.error
    ? []
    : ((viewsRes.data ?? []) as {
        id: string
        name: string | null
        filters: { list?: string; query?: string } | null
      }[])
        .filter((row) => row.name !== null && row.filters?.list === "units")
        .map((row) => ({
          id: row.id,
          name: row.name as string,
          query: row.filters?.query ?? "",
        }))

  /* ── links ────────────────────────────────────────────────────────────────
     Every pager control is an <a href>, so the whole bar works without
     JavaScript, is middle-clickable and is bookmarkable (§13 again: a control
     rewrites the query string and the server re-fetches). */
  const baseParams = () => {
    const qs = new URLSearchParams()
    if (search) qs.set("q", search)
    if (buildingFilter) qs.set("building", buildingFilter)
    if (statusFilter && !over30) qs.set("status", statusFilter)
    if (archivedView) qs.set("status", "archived")
    if (typeFilter) qs.set("type", typeFilter)
    if (over30) qs.set("over30", "1")
    if (sort !== "unit") qs.set("sort", sort)
    if (dir === "desc") qs.set("dir", "desc")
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
    return query ? `/units?${query}` : "/units"
  }

  const nextHref =
    hasNext && units.length > 0
      ? hrefWith({ after: encodeCursor(units[units.length - 1], sort) })
      : null
  const prevHref =
    hasPrev && units.length > 0
      ? hrefWith({ before: encodeCursor(units[0], sort) })
      : null
  const sizeHref = (next: number) => {
    const qs = baseParams()
    if (next !== DEFAULT_SIZE) qs.set("size", String(next))
    const query = qs.toString()
    return query ? `/units?${query}` : "/units"
  }

  const addButton = canWrite ? (
    <Button asChild>
      <Link href="/units/new">
        <PlusIcon aria-hidden />
        {t("add")}
      </Link>
    </Button>
  ) : undefined

  const clearFiltersButton = (
    <Button asChild variant="outline">
      <Link href="/units">{t("clearFilters")}</Link>
    </Button>
  )

  const table = (
    <UnitsTable
      rows={rows}
      locale={locale}
      showBuilding
      selectable
      canWrite={canWrite}
      canManage={canManage && canWrite}
      /* The table puts a caret on the three columns its own union names. An
         order over floor, status or type simply lights none of them, which is
         honest — folding it back to "unit" would draw a caret on a column the
         list is NOT ordered by. */
      sort={sort as UnitSortField}
      dir={dir}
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
        canManage ? (
          <ExportButton
            entity="units"
            view={{
              building: buildingFilter || undefined,
              status: over30 ? "vacant" : statusFilter || undefined,
            }}
          />
        ) : undefined
      }
      toolbar={
        <UnitsFilterBar
          buildings={filterOptions}
          building={buildingFilter}
          status={archivedView ? "archived" : statusFilter}
          type={typeFilter}
          q={search}
          over30={over30}
          sort={sort}
          dir={dir}
          shown={rows.length}
          total={total}
          views={savedViews}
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
          listKey="units"
          table={table}
          cards={<UnitsCards rows={rows} locale={locale} showBuilding />}
        />
      )}
    </CollectionPage>
  )
}
