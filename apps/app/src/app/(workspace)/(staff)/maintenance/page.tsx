import type { Metadata } from "next"
import Link from "next/link"
import { getTranslations } from "next-intl/server"
import { PlusIcon } from "lucide-react"

import { MaintenanceFilters } from "@/components/property/maintenance/maintenance-filters"
import {
  MaintenanceCards,
  MaintenanceTable,
  type MaintenanceTableRow,
} from "@/components/property/maintenance/maintenance-table"
import {
  ACTIVE_STATUSES,
  maintenancePriorities,
  maintenanceStatuses,
  type MaintenancePriority,
  type MaintenanceStatus,
} from "@/components/property/maintenance/schema"
import { ExportButton } from "@/components/property/export/export-button"
import { CollectionPage } from "@/components/shared/collection-page"
import { ListViewPanes } from "@/components/shared/list-toolbar"
import { Button } from "@/components/ui/button"
import { Pagination } from "@/components/ui/pagination"
import { resolveLocale } from "@/i18n/locale"
import { displayName } from "@/lib/format"
import { getOrgContext } from "@/lib/org"
import { hasProductRole, requireProductRole } from "@/lib/auth"
import { createServerSupabase } from "@/lib/supabase/server"

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("property.maintenance")
  return { title: t("title") }
}

/* ── paging ──────────────────────────────────────────────────────────────────
   Sizes the office actually asks for, and never more than 100 on one page. 50 is
   the default this list has always used, so a URL that names no size gets
   exactly the page it got before. */
const PAGE_SIZES = [25, 50, 100] as const
const DEFAULT_SIZE = 50

type BaseRow = {
  id: string
  unit_id: string
  title: string
  priority: MaintenancePriority
  status: MaintenanceStatus
  created_at: string
  units: {
    unit_number: string
    building_id: string
    buildings: { name_en: string; name_ar: string | null } | null
  } | null
  tenants: { name_en: string; name_ar: string | null } | null
}

/**
 * ONE ORDER PER COLUMN THIS TABLE SHOWS (founder item 6). The list draws the
 * request, the unit, the priority, the status, the tenant, the cost and when it
 * was raised; the four below are columns on the request row itself. The unit
 * and the tenant arrive through joins the query cannot order the PARENT
 * requests by, and the COST lives on the manager-gated internal view (R5-3)
 * that is read one page at a time after this query has already run — so none of
 * the three is offered rather than faked in the browser.
 *
 * Priority and status are Postgres enums, so their order is the sequence the
 * enum was declared in: priority runs low → normal → urgent (descending puts
 * the emergencies at the top, which is the order the office works in), and
 * status runs open → assigned → in progress → resolved → closed, which is a
 * request's own life.
 */
const SORT_COLUMN = {
  created: "created_at",
  priority: "priority",
  status: "status",
  title: "title",
} as const

type RequestSort = keyof typeof SORT_COLUMN

const REQUEST_SORTS: readonly string[] = Object.keys(SORT_COLUMN)

// Keyset, not OFFSET (§13). ONE CURSOR SHAPE FOR EVERY ORDER: the sorted
// column's own value plus the row id, so a row sorts after the cursor when its
// value is past it, or the value is equal and the id is past it. The legacy
// `{c, id}` shape this page issued when "raised" was its only order is still
// accepted below, so an old `after=` link opens the page it named.
type Cursor = { v: string | number | null; id: string }

const encodeCursor = (row: BaseRow, sort: RequestSort): string =>
  Buffer.from(JSON.stringify({ v: row[SORT_COLUMN[sort]], id: row.id })).toString(
    "base64url"
  )

const decodeCursor = (raw: string | undefined): Cursor | null => {
  if (!raw) return null
  try {
    const p = JSON.parse(Buffer.from(raw, "base64url").toString())
    // `c` is the created-at-only shape this page used to issue.
    const v = p?.v !== undefined ? p.v : p?.c
    if (
      typeof p?.id === "string" &&
      (v === null || typeof v === "string" || typeof v === "number")
    ) {
      return { v, id: p.id as string }
    }
  } catch {
    // A tampered cursor is a fresh first page, not an error.
  }
  return null
}

/** A cursor value as a PostgREST literal: a figure bare, text quoted with its
 *  own quotes doubled, which is the escape that grammar uses. */
const literal = (value: string | number): string =>
  typeof value === "number" ? String(value) : `"${value.replace(/"/g, '""')}"`

/**
 * The PostgREST predicate for "row sorts strictly after the cursor" under the
 * given direction, over whichever column the reader chose. Rows before a cursor
 * in one direction are the rows after it in the other, so the previous page is
 * this same predicate with the direction flipped, read in reverse. Ascending
 * puts nulls first and descending last, matching the ORDER BY exactly.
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

export default async function MaintenancePage({
  searchParams,
}: {
  searchParams: Promise<{
    q?: string
    status?: string
    priority?: string
    building?: string
    after?: string
    before?: string
    size?: string
    sort?: string
    dir?: string
  }>
}) {
  const user = await requireProductRole("property", "staff")
  const [org, locale, params] = await Promise.all([
    getOrgContext(),
    resolveLocale(),
    searchParams,
  ])
  const t = await getTranslations("property.maintenance")

  const canWrite = !org?.isReadOnly
  // §2: deleting a request is manager-and-up, the same gate the record page uses.
  const canDelete = hasProductRole(user, "property", "manager") && canWrite
  const pick = (en: string, ar: string | null) => (locale === "ar" ? ar || en : en)

  const search = cleanSearch(params.q ?? "")
  // "active" resolves to the three statuses the dashboard queue counts (0015), so
  // the queue's "maintenance open" row opens exactly the counted set.
  const statusParam = params.status ?? ""
  const isActive = statusParam === "active"
  const statusFilter =
    !isActive && (maintenanceStatuses as readonly string[]).includes(statusParam)
      ? (statusParam as MaintenanceStatus)
      : ""
  const priorityFilter =
    params.priority && (maintenancePriorities as readonly string[]).includes(params.priority)
      ? (params.priority as MaintenancePriority)
      : ""
  const buildingFilter = params.building ?? ""
  // Newest-first is the default; `dir=asc` walks oldest-first. Every other
  // order is one of the request's own columns, validated against what the
  // server can execute so a hand-edited param can only ever return the list's
  // own order.
  const sort: RequestSort = REQUEST_SORTS.includes(params.sort ?? "")
    ? (params.sort as RequestSort)
    : "created"
  const dir = params.dir === "asc" ? "asc" : "desc"
  const ascending = dir === "asc"
  const size = PAGE_SIZES.includes(Number(params.size) as (typeof PAGE_SIZES)[number])
    ? Number(params.size)
    : DEFAULT_SIZE
  // `before` walks the list backwards; `after` forwards. Only one can be in
  // play, and `after` wins if a URL somehow carries both.
  const forwardCursor = decodeCursor(params.after)
  const backCursor = forwardCursor ? null : decodeCursor(params.before)
  const filtered = Boolean(search || statusParam || priorityFilter || buildingFilter)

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

  /* The search's unit arm: the request's own title is a column here, but the
     unit number lives on the joined unit, and PostgREST cannot or() across the
     two tables. A typed number resolves to unit ids in one bounded round trip
     (§13), and the ids ride inside the one or() below. Capped at 200: a term
     matching more than that is not yet a search, and the title arm still
     answers exactly. */
  let searchUnitIds: string[] = []
  if (search) {
    const { data: unitRows } = await supabase
      .from("units")
      .select("id")
      .ilike("unit_number", `%${search}%`)
      .is("deleted_at", null)
      .limit(200)
    searchUnitIds = ((unitRows ?? []) as { id: string }[]).map((r) => r.id)
  }

  const cursor = forwardCursor ?? backCursor
  // Walking backwards means running the same query in the opposite direction
  // from the first row on screen, then reading the result in reverse.
  const walkAscending = backCursor ? !ascending : ascending

  // units!inner so a building filter narrows the parent rows, not just the embed.
  let query = supabase
    .from("maintenance_requests")
    .select(
      "id, unit_id, title, priority, status, created_at, units!inner(unit_number, building_id, buildings(name_en, name_ar)), tenants(name_en, name_ar)"
    )
    .is("deleted_at", null)

  // The search: the title directly, the unit number through the ids resolved
  // above. The same or() is applied to the count below, and it rides beside
  // the cursor's own; PostgREST ANDs the two together.
  const searchOr = search
    ? [
        `title.ilike.%${search}%`,
        ...(searchUnitIds.length > 0
          ? [`unit_id.in.(${searchUnitIds.join(",")})`]
          : []),
      ].join(",")
    : ""

  if (isActive) query = query.in("status", ACTIVE_STATUSES as unknown as string[])
  else if (statusFilter) query = query.eq("status", statusFilter)
  if (priorityFilter) query = query.eq("priority", priorityFilter)
  if (buildingFilter) query = query.eq("units.building_id", buildingFilter)
  if (searchOr) query = query.or(searchOr)
  if (cursor) query = query.or(afterCursor(cursor, SORT_COLUMN[sort], walkAscending))

  /* The page and its denominator, in parallel. The count is `head: true`, so it
     is a COUNT on the server and not a second set of rows on the wire, and it
     carries the SAME `units!inner` embed and the same three predicates as the row
     query — so the rows and the denominator can never disagree about what
     "of 24" means. */
  let countQuery = supabase
    .from("maintenance_requests")
    .select("id, units!inner(building_id)", { count: "exact", head: true })
    .is("deleted_at", null)
  if (isActive) countQuery = countQuery.in("status", ACTIVE_STATUSES as unknown as string[])
  else if (statusFilter) countQuery = countQuery.eq("status", statusFilter)
  if (priorityFilter) countQuery = countQuery.eq("priority", priorityFilter)
  if (buildingFilter) countQuery = countQuery.eq("units.building_id", buildingFilter)
  if (searchOr) countQuery = countQuery.or(searchOr)

  const [rowsRes, countRes] = await Promise.all([
    query
      .order(SORT_COLUMN[sort], {
        ascending: walkAscending,
        nullsFirst: walkAscending,
      })
      .order("id", { ascending: walkAscending })
      .limit(size + 1),
    countQuery,
  ])

  if (rowsRes.error) console.error("[maintenance:list]", rowsRes.error.message)
  if (countRes.error) console.error("[maintenance:count]", countRes.error.message)

  const allRows = (rowsRes.data ?? []) as unknown as BaseRow[]
  const total = countRes.count ?? 0
  /** One row more than a page was asked for: that row IS the "there is more". */
  const overflow = allRows.length > size
  const page = overflow ? allRows.slice(0, size) : allRows
  const pageRows = backCursor ? [...page].reverse() : page

  // Forwards: the extra row means a next page. Backwards: the extra row means
  // there is still something before this one, and a next page is where the
  // reader just came from.
  const hasNext = backCursor ? true : overflow
  const hasPrev = backCursor ? overflow : Boolean(forwardCursor)

  // Vendor and cost live on the internal view (withheld from the base grant,
  // R5-3). One round trip for the whole page, merged by id (§13, no N+1).
  const vendorByRequest = new Map<string, { vendor: string | null; cost: number }>()
  if (pageRows.length > 0) {
    const { data: internal } = await supabase
      .from("maintenance_requests_internal")
      .select("id, vendor_name, cost_baisa")
      .in("id", pageRows.map((r) => r.id))
    for (const row of internal ?? []) {
      vendorByRequest.set(row.id as string, {
        vendor: (row.vendor_name as string | null) ?? null,
        cost: Number(row.cost_baisa ?? 0),
      })
    }
  }

  const rows: MaintenanceTableRow[] = pageRows.map((r) => {
    const extra = vendorByRequest.get(r.id)
    return {
      id: r.id,
      title: r.title,
      unitNumber: r.units?.unit_number ?? null,
      buildingName: r.units?.buildings
        ? displayName(r.units.buildings.name_en, r.units.buildings.name_ar, locale)
        : null,
      tenantName: r.tenants ? displayName(r.tenants.name_en, r.tenants.name_ar, locale) : null,
      priority: r.priority,
      status: r.status,
      vendorName: extra?.vendor ?? null,
      costBaisa: extra?.cost ?? 0,
      createdAt: r.created_at,
    }
  })

  /* ── links ────────────────────────────────────────────────────────────────
     Every pager control is an <a href>, so the whole bar works without
     JavaScript, is middle-clickable and is bookmarkable (§13: a control rewrites
     the query string and the server re-fetches). The param names are the ones
     this page has always read, so an old bookmark still opens the same rows. */
  const baseParams = () => {
    const qs = new URLSearchParams()
    if (search) qs.set("q", search)
    if (statusParam) qs.set("status", statusParam)
    if (priorityFilter) qs.set("priority", priorityFilter)
    if (buildingFilter) qs.set("building", buildingFilter)
    if (sort !== "created") qs.set("sort", sort)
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
    return query ? `/maintenance?${query}` : "/maintenance"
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
    return query ? `/maintenance?${query}` : "/maintenance"
  }

  const addButton = canWrite ? (
    <Button asChild>
      <Link href="/maintenance/new">
        <PlusIcon aria-hidden />
        {t("add")}
      </Link>
    </Button>
  ) : undefined

  const clearFiltersButton = (
    <Button asChild variant="outline">
      <Link href="/maintenance">{t("clearFilters")}</Link>
    </Button>
  )

  const table = (
    <MaintenanceTable
      rows={rows}
      locale={locale}
      /* The "raised" heading IS the sort control while the list is ordered by
         when the request came in. Under any other order it goes back to being a
         plain heading, rather than flying a caret over a column nothing is
         sorted by. */
      dir={sort === "created" ? dir : undefined}
      canDelete={canDelete}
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
      action={addButton}
      secondaryActions={
        // §2/§8.10: staff raise and read requests but hold no export — the
        // sheet carries the manager-gated cost column, so the button follows
        // the same manager gate the export action enforces again underneath.
        // The file carries the reader's current status/priority/building
        // narrowing, "active" included, in raised order.
        hasProductRole(user, "property", "manager") ? (
          <ExportButton
            entity="maintenance"
            view={{
              status: isActive ? "active" : statusFilter || undefined,
              priority: priorityFilter || undefined,
              building: buildingFilter || undefined,
              dir,
            }}
          />
        ) : undefined
      }
      toolbar={
        <MaintenanceFilters
          buildings={filterOptions}
          status={statusParam}
          priority={priorityFilter}
          building={buildingFilter}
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
          listKey="maintenance"
          table={table}
          cards={<MaintenanceCards rows={rows} locale={locale} />}
        />
      )}
    </CollectionPage>
  )
}
