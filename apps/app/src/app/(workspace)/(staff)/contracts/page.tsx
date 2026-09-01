import type { Metadata } from "next"
import Link from "next/link"
import { PlusIcon } from "lucide-react"
import { getTranslations } from "next-intl/server"

import { ContractsFilterBar } from "@/components/property/contracts/contracts-filter-bar"
import {
  ContractsCards,
  ContractsTable,
  type ContractTableRow,
} from "@/components/property/contracts/contracts-table"
import { contractStatuses } from "@/components/property/contracts/schema"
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
  const t = await getTranslations("property.contracts")
  return { title: t("title") }
}

/* ── paging ──────────────────────────────────────────────────────────────────
   Sizes the office actually asks for, and never more than 100 on one page: past
   that a table wants virtualising, and this one is meant to stay a plain
   server-rendered table that prints. 50 is what this list has always shown, so
   an existing link opens exactly the page it opened before. */
const PAGE_SIZES = [25, 50, 100] as const
const DEFAULT_SIZE = 50

/**
 * ONE ORDER PER COLUMN THIS TABLE SHOWS (founder item 6). The register draws
 * the number, the unit, the tenant, the term, the end date, the frequency, the
 * rent, the balance and the status; every column below is on the contract row
 * itself, so the ORDER BY is the only thing that changes. The unit and the
 * tenant reach the row through a join, which PostgREST cannot order the PARENT
 * contracts by, so neither is offered rather than faked in the browser.
 *
 * Status is a Postgres enum, so its order is the sequence the enum was declared
 * in (draft → active → expiring → expired → terminated → renewed), which is a
 * contract's own life rather than alphabetical noise.
 */
const SORT_COLUMN = {
  end: "end_date",
  start: "start_date",
  status: "status",
  number: "contract_number",
  rent: "rent_baisa",
  balance: "balance_baisa",
} as const

type ContractSort = keyof typeof SORT_COLUMN

const CONTRACT_SORTS: readonly string[] = Object.keys(SORT_COLUMN)

/** Rent and balance are the two financial columns (§2). They are money, so
 *  they are also orders only a manager may execute — see the parse below. */
const FINANCIAL_SORTS: readonly string[] = ["rent", "balance"]

/* Keyset, not OFFSET (§13): a real office holds thousands of contracts. ONE
   SHAPE FOR EVERY ORDER — the sorted column's own value plus the row id, base64
   in the URL so the key never has to be re-derived. The legacy `{e, id}` shape
   this page issued when the end date was its only order is still accepted
   below, so an old `after=` link still opens the same page. */
type Cursor = { v: string | number | null; id: string }

const encodeCursor = (row: Row, sort: ContractSort): string =>
  Buffer.from(JSON.stringify({ v: row[SORT_COLUMN[sort]], id: row.id })).toString(
    "base64url"
  )

const decodeCursor = (raw: string | undefined): Cursor | null => {
  if (!raw) return null
  try {
    const p = JSON.parse(Buffer.from(raw, "base64url").toString())
    // `e` is the end-date-only shape this page used to issue.
    const v = p?.v !== undefined ? p.v : p?.e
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

/** "Row sorts strictly after the cursor" under the given direction. Reversing
 *  the direction is also how the list walks BACKWARDS (see the query below).
 *  Ascending puts nulls first and descending last, exactly as the ORDER BY
 *  below does, so the predicate and the order can never disagree. */
const afterCursor = (cursor: Cursor, column: string, ascending: boolean): string => {
  if (ascending) {
    if (cursor.v === null) {
      return [
        `${column}.not.is.null`,
        `and(${column}.is.null,id.gt.${cursor.id})`,
      ].join(",")
    }
    return [
      `${column}.gt.${literal(cursor.v)}`,
      `and(${column}.eq.${literal(cursor.v)},id.gt.${cursor.id})`,
    ].join(",")
  }
  if (cursor.v === null) return `and(${column}.is.null,id.lt.${cursor.id})`
  return [
    `${column}.lt.${literal(cursor.v)}`,
    `${column}.is.null`,
    `and(${column}.eq.${literal(cursor.v)},id.lt.${cursor.id})`,
  ].join(",")
}

/** A search term, reduced to what may safely ride inside a PostgREST filter. */
const cleanSearch = (raw: string): string =>
  raw
    .replace(/[%_,()"'\\*]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 40)

type Row = {
  id: string
  contract_number: string
  start_date: string
  end_date: string
  rent_baisa: number
  balance_baisa: number
  payment_frequency: ContractTableRow["payment_frequency"]
  status: ContractTableRow["status"]
  unit_id: string
  units: {
    unit_number: string
    building_id: string
    buildings: { name_en: string; name_ar: string | null } | null
  } | null
  tenants: { name_en: string; name_ar: string | null } | null
}

export default async function ContractsPage({
  searchParams,
}: {
  searchParams: Promise<{
    q?: string
    status?: string
    building?: string
    expiring?: string
    overdue?: string
    sort?: string
    size?: string
    after?: string
    before?: string
    dir?: string
  }>
}) {
  const user = await requireProductRole("property", "staff")
  const [org, locale, params] = await Promise.all([
    getOrgContext(),
    resolveLocale(),
    searchParams,
  ])
  const t = await getTranslations("property.contracts")
  const pick = (en: string, ar: string | null) => (locale === "ar" ? ar || en : en)

  const canWrite = !org?.isReadOnly
  // §2: rent and balance are financial columns, managers and owners only.
  const showFinancial = hasProductRole(user, "property", "manager")

  /* ── what the URL is asking for ───────────────────────────────────────────
     Every value is validated against what the SERVER can actually answer, so a
     hand-edited param can only ever produce the default view. */
  const search = cleanSearch(params.q ?? "")
  const statusFilter =
    params.status && (contractStatuses as readonly string[]).includes(params.status)
      ? params.status
      : ""
  const buildingFilter = params.building ?? ""
  // "Expiring soon" (dashboard Band 2): the counted set behind the queue's
  // contracts_expiring row is status='expiring' OR a still-active contract ending
  // within 30 days. The count deliberately leads the daily transition job (which
  // flips 'active' → 'expiring'), so this list applies the SAME union rather than
  // a plain status='expiring' that would show fewer rows whenever the job lags.
  const expiringSoon = params.expiring === "soon"
  // "Overdue rent" (dashboard Band 2): contracts holding at least one rent
  // charge in status 'overdue' — the exact set behind the queue's overdue_rent
  // count (0015). rent_charges is manager-read under RLS (0011), which is the
  // honesty gate itself: the dashboard only links managers here, and a staff
  // session opening the URL by hand resolves an empty charge set and sees "no
  // matches", never a financial signal it was denied.
  const overdueOnly = params.overdue === "1"
  const iso = (d: Date) =>
    `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(
      d.getDate()
    ).padStart(2, "0")}`
  const today = iso(new Date())
  const plus30 = iso(
    (() => {
      const d = new Date()
      d.setDate(d.getDate() + 30)
      return d
    })()
  )
  /* THE ORDER. Every value is checked against what the server can execute, and
     the two financial columns are checked against WHO is asking: rent and
     balance are manager-only columns (§2), so a staff session that hand-edits
     the URL to rank contracts by money gets the register's own end-date order
     back rather than a ranking of figures it may not read. */
  const requestedSort = params.sort ?? ""
  const sort: ContractSort =
    CONTRACT_SORTS.includes(requestedSort) &&
    (showFinancial || !FINANCIAL_SORTS.includes(requestedSort))
      ? (requestedSort as ContractSort)
      : "end"
  const dir = params.dir === "desc" ? "desc" : "asc"
  const ascending = dir === "asc"
  const size = PAGE_SIZES.includes(Number(params.size) as (typeof PAGE_SIZES)[number])
    ? Number(params.size)
    : DEFAULT_SIZE
  // `before` walks the list backwards; `after` forwards. Only one can be in
  // play, and `after` wins if a URL somehow carries both.
  const forwardCursor = decodeCursor(params.after)
  const backCursor = forwardCursor ? null : decodeCursor(params.before)
  const filtered = Boolean(
    search || statusFilter || buildingFilter || expiringSoon || overdueOnly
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
  const filterOptions = buildings.map((b) => ({
    id: b.id,
    name: pick(b.name_en, b.name_ar),
  }))

  // A building filter resolves to that building's units, then contracts scope by
  // unit (one extra round trip, never a per-row query, §13).
  let unitIds: string[] | null = null
  if (buildingFilter) {
    const { data: unitRows } = await supabase
      .from("units")
      .select("id")
      .eq("building_id", buildingFilter)
      .is("deleted_at", null)
    unitIds = ((unitRows ?? []) as { id: string }[]).map((u) => u.id)
    if (unitIds.length === 0) unitIds = ["00000000-0000-0000-0000-000000000000"]
  }

  // The overdue scope resolves to contract ids in one bounded round trip (§13).
  // Deduplicated in memory (a contract can hold several overdue charges); RLS
  // returns no rows to a staff caller, so the sentinel keeps the list honest.
  let overdueContractIds: string[] | null = null
  if (overdueOnly) {
    const { data: chargeRows } = await supabase
      .from("rent_charges")
      .select("contract_id")
      .eq("status", "overdue")
      .is("deleted_at", null)
      .limit(5000)
    overdueContractIds = [
      ...new Set(
        ((chargeRows ?? []) as { contract_id: string }[]).map((r) => r.contract_id)
      ),
    ]
    if (overdueContractIds.length === 0) {
      overdueContractIds = ["00000000-0000-0000-0000-000000000000"]
    }
  }

  /* The search reaches past the contract row itself: an office types a tenant's
     name or a unit number as readily as a contract number, and PostgREST cannot
     or() across joined tables. Names resolve to ids in two bounded round trips
     — the same shape the building filter uses above, never a per-row query
     (§13) — and the ids ride inside the one or() below. Capped at 200: a term
     matching more than that is not yet a search, and the contract-number arm
     still answers exactly. */
  let searchTenantIds: string[] = []
  let searchUnitIds: string[] = []
  if (search) {
    const [tenantRows, unitRows] = await Promise.all([
      supabase
        .from("tenants")
        .select("id")
        .or(`name_en.ilike.%${search}%,name_ar.ilike.%${search}%`)
        .is("deleted_at", null)
        .limit(200),
      supabase
        .from("units")
        .select("id")
        .ilike("unit_number", `%${search}%`)
        .is("deleted_at", null)
        .limit(200),
    ])
    searchTenantIds = ((tenantRows.data ?? []) as { id: string }[]).map((r) => r.id)
    searchUnitIds = ((unitRows.data ?? []) as { id: string }[]).map((r) => r.id)
  }

  /**
   * WHAT THE READER IS ASKING FOR, applied to BOTH queries below, so the rows
   * and the denominator can never disagree about what "of 312" means. The four
   * builder methods it uses are named structurally rather than as PostgREST's
   * own type: reaching for that sends the compiler into supabase's generics
   * (TS2589) for no gain — the contract is "a filter returns itself".
   */
  type Filterable = {
    is: (column: string, value: null) => Filterable
    eq: (column: string, value: string) => Filterable
    in: (column: string, value: string[]) => Filterable
    or: (filter: string) => Filterable
  }

  const applyFilters = <T,>(query: T): T => {
    let q = (query as unknown as Filterable).is("deleted_at", null)
    if (search) {
      // The contract number directly; the tenant and the unit through the ids
      // resolved above. This or() rides beside the cursor's and the expiring
      // window's own or()s; PostgREST ANDs the three together.
      const arms = [`contract_number.ilike.%${search}%`]
      if (searchTenantIds.length > 0) {
        arms.push(`tenant_id.in.(${searchTenantIds.join(",")})`)
      }
      if (searchUnitIds.length > 0) {
        arms.push(`unit_id.in.(${searchUnitIds.join(",")})`)
      }
      q = q.or(arms.join(","))
    }
    if (expiringSoon) {
      q = q.or(
        `status.eq.expiring,and(status.eq.active,end_date.gte.${today},end_date.lte.${plus30})`
      )
    } else if (statusFilter) {
      q = q.eq("status", statusFilter)
    }
    if (unitIds) q = q.in("unit_id", unitIds)
    if (overdueContractIds) q = q.in("id", overdueContractIds)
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
      .from("contracts")
      .select(
        "id, contract_number, start_date, end_date, rent_baisa, balance_baisa, payment_frequency, status, unit_id, units(unit_number, building_id, buildings(name_en, name_ar)), tenants(name_en, name_ar)"
      )
  )
  if (cursor) {
    rowsQuery = rowsQuery.or(afterCursor(cursor, SORT_COLUMN[sort], walkAscending))
  }

  const [rowsRes, countRes] = await Promise.all([
    rowsQuery
      .order(SORT_COLUMN[sort], {
        ascending: walkAscending,
        nullsFirst: walkAscending,
      })
      .order("id", { ascending: walkAscending })
      .limit(size + 1),
    applyFilters(
      supabase.from("contracts").select("id", { count: "exact", head: true })
    ),
  ])

  if (rowsRes.error) console.error("[contracts:list]", rowsRes.error.message)
  if (countRes.error) console.error("[contracts:count]", countRes.error.message)

  const fetched = (rowsRes.data ?? []) as unknown as Row[]
  const total = countRes.count ?? 0
  /** One row more than a page was asked for: that row IS the "there is more". */
  const overflow = fetched.length > size
  const page = overflow ? fetched.slice(0, size) : fetched
  const contracts = backCursor ? [...page].reverse() : page

  // Forwards: the extra row means a next page. Backwards: the extra row means
  // there is still something before this one, and a next page is where the
  // reader just came from.
  const hasNext = backCursor ? true : overflow
  const hasPrev = backCursor ? overflow : Boolean(forwardCursor)

  const rows: ContractTableRow[] = contracts.map((c) => ({
    id: c.id,
    contract_number: c.contract_number,
    unit_number: c.units?.unit_number ?? "–",
    buildingName: c.units?.buildings
      ? pick(c.units.buildings.name_en, c.units.buildings.name_ar)
      : "",
    tenantName: c.tenants ? pick(c.tenants.name_en, c.tenants.name_ar) : "",
    start_date: c.start_date,
    end_date: c.end_date,
    rent_baisa: c.rent_baisa,
    balance_baisa: c.balance_baisa,
    payment_frequency: c.payment_frequency,
    status: c.status,
  }))

  /* ── links ────────────────────────────────────────────────────────────────
     Every pager control is an <a href>, so the whole bar works without
     JavaScript, is middle-clickable and is bookmarkable: a control rewrites the
     query string and the server re-fetches. */
  const baseParams = () => {
    const qs = new URLSearchParams()
    if (search) qs.set("q", search)
    if (statusFilter) qs.set("status", statusFilter)
    if (buildingFilter) qs.set("building", buildingFilter)
    if (expiringSoon) qs.set("expiring", "soon")
    if (overdueOnly) qs.set("overdue", "1")
    if (sort !== "end") qs.set("sort", sort)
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
    return query ? `/contracts?${query}` : "/contracts"
  }

  const nextHref =
    hasNext && rows.length > 0
      ? hrefWith({ after: encodeCursor(contracts[contracts.length - 1], sort) })
      : null
  const prevHref =
    hasPrev && rows.length > 0
      ? hrefWith({ before: encodeCursor(contracts[0], sort) })
      : null
  const sizeHref = (next: number) => {
    const qs = baseParams()
    if (next !== DEFAULT_SIZE) qs.set("size", String(next))
    const query = qs.toString()
    return query ? `/contracts?${query}` : "/contracts"
  }

  const addButton = canWrite ? (
    <Button asChild>
      <Link href="/contracts/new">
        <PlusIcon aria-hidden />
        {t("add")}
      </Link>
    </Button>
  ) : undefined

  const clearFiltersButton = (
    <Button asChild variant="outline">
      <Link href="/contracts">{t("clearFilters")}</Link>
    </Button>
  )

  const table = (
    <ContractsTable
      rows={rows}
      locale={locale}
      showFinancial={showFinancial}
      canWrite={canWrite}
      canManage={showFinancial}
      dir={dir}
      /* The end-date heading IS the sort control while the list is ordered by
         end date. Under any other order it goes back to being a plain heading,
         rather than flying a caret over a column nothing is sorted by. */
      sortable={sort === "end"}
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
        // §2/§8.10: staff hold no export, the same gate as the financial
        // columns; the file carries the reader's current building/status
        // narrowing and end-date order. The expiring/overdue quick views are
        // derived sets with no export dimension, so they fall back to the base
        // register.
        showFinancial ? (
          <ExportButton
            entity="contracts"
            view={{
              building: buildingFilter || undefined,
              status: statusFilter || undefined,
              dir,
            }}
          />
        ) : undefined
      }
      toolbar={
        <ContractsFilterBar
          buildings={filterOptions}
          building={buildingFilter}
          status={statusFilter}
          expiring={expiringSoon}
          overdue={overdueOnly}
          q={search}
          sort={sort}
          dir={dir}
          showFinancial={showFinancial}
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
          listKey="contracts"
          table={table}
          cards={
            <ContractsCards rows={rows} locale={locale} showFinancial={showFinancial} />
          }
        />
      )}
    </CollectionPage>
  )
}
