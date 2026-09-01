import type { Metadata } from "next"
import Link from "next/link"
import { PlusIcon } from "lucide-react"
import { getTranslations } from "next-intl/server"

import { contractStatuses } from "@/components/property/contracts/schema"
import { ExportButton } from "@/components/property/export/export-button"
import { TenantsFilterBar } from "@/components/property/tenants/tenants-filter-bar"
import {
  TenantsCards,
  TenantsTable,
  type TenantTableRow,
} from "@/components/property/tenants/tenants-table"
import type { TenancyState } from "@/components/property/tenants/tenancy-badge"
import { CollectionPage } from "@/components/shared/collection-page"
import { ListViewPanes } from "@/components/shared/list-toolbar"
import { Button } from "@/components/ui/button"
import { Pagination } from "@/components/ui/pagination"
import { resolveLocale } from "@/i18n/locale"
import { hasProductRole, requireProductRole } from "@/lib/auth"
import { LIVE_CONTRACT_STATUSES, displayName } from "@/lib/format"
import { getOrgContext } from "@/lib/org"
import { createServerSupabase } from "@/lib/supabase/server"

const PAGE_SIZE = 50

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("property.tenants")
  return { title: t("title") }
}

type TenantRow = {
  id: string
  name_en: string
  name_ar: string | null
  phone: string | null
  nationality: string | null
  /* Not a column this list draws: it is the value behind "Newest first", which
     the office asks for as often as it asks for the alphabet. One more field on
     a select that was already reading this row — no extra query. */
  created_at: string
}

/**
 * ONE ORDER PER COLUMN THIS TABLE SHOWS (founder item 6), plus the one the
 * office asks for that no column states. The list draws the name, the tenancy,
 * the unit, the building, the phone and the nationality; the name, the phone
 * and the nationality are columns on the tenant row and are offered here, and
 * so is when the tenant was added. The tenancy, the unit and the building are
 * read from the contracts looked up AFTER this page's own query, so ordering by
 * them would mean ordering by something the query never sees — they are not
 * offered rather than faked in the browser.
 */
const SORT_COLUMN = {
  name: "name_en",
  added: "created_at",
  nationality: "nationality",
  phone: "phone",
} as const

type TenantSort = keyof typeof SORT_COLUMN

const TENANT_SORTS: readonly string[] = Object.keys(SORT_COLUMN)

type Cursor = { v: string | null; id: string }

// The cap keeps a hand-edited URL from asking for the whole table at once.
const MAX_PAGE_SIZE = 500

/* ── paging ──────────────────────────────────────────────────────────────────
   `limit` is, and always was, HOW MANY ROWS THIS PAGE SHOWS: `pageSizeFrom` is
   untouched, so every URL that existed before this file was rewritten returns
   the same rows it did. What changed is the CONTROL in front of it — the sizes
   the office actually asks for, offered as a row of links, in place of a button
   that grew one list until the browser ran out of table. The three sizes all
   round-trip through the clamp below unchanged. */
const PAGE_SIZES = [50, 100, 200] as const

const pageSizeFrom = (raw: string | undefined): number => {
  const n = Number(raw)
  if (!Number.isInteger(n) || n <= PAGE_SIZE) return PAGE_SIZE
  return Math.min(n, MAX_PAGE_SIZE)
}

// Keyset, not OFFSET (§13): a real office has thousands of tenants and OFFSET
// degrades once the pages get deep. ONE CURSOR SHAPE FOR EVERY ORDER: the
// sorted column's own value plus the row id, base64 in the URL. The legacy
// `{name, id}` shape this list has always emitted is still accepted below, so
// an old link and an export view still open the same page.
const decodeCursor = (raw: string | undefined): Cursor | null => {
  if (!raw) return null
  try {
    const parsed = JSON.parse(Buffer.from(raw, "base64url").toString())
    // `name` is the name-only shape this list used to issue.
    const v = parsed?.v !== undefined ? parsed.v : parsed?.name
    if (typeof parsed?.id === "string" && (v === null || typeof v === "string")) {
      return { v, id: parsed.id as string }
    }
  } catch {
    // A tampered cursor is just a fresh first page, not an error.
  }
  return null
}

const encodeCursor = (row: TenantRow, sort: TenantSort): string =>
  Buffer.from(JSON.stringify({ v: row[SORT_COLUMN[sort]], id: row.id })).toString(
    "base64url"
  )

/**
 * The PostgREST predicate for "row sorts strictly after the cursor" under the
 * given direction: a value past it, or the same value with an id past it — the
 * stable tiebreak that keeps a page boundary from splitting two identical
 * names, of which this office has several.
 *
 * It is also how the list goes BACKWARDS: the rows before a cursor in one
 * direction are the rows after it in the other, so the previous page is this
 * same predicate with the direction flipped, read in reverse (see below).
 * Ascending puts nulls first and descending last — a tenant with no phone on
 * file leads the ascending list — matching the ORDER BY exactly.
 */
const afterCursor = (cursor: Cursor, column: string, ascending: boolean): string => {
  const id = cursor.id
  if (cursor.v === null) {
    return ascending
      ? [`${column}.not.is.null`, `and(${column}.is.null,id.gt.${id})`].join(",")
      : `and(${column}.is.null,id.lt.${id})`
  }
  const value = `"${cursor.v.replace(/"/g, '""')}"`
  return ascending
    ? `${column}.gt.${value},and(${column}.eq.${value},id.gt.${id})`
    : [
        `${column}.lt.${value}`,
        `${column}.is.null`,
        `and(${column}.eq.${value},id.lt.${id})`,
      ].join(",")
}

/** A search term, reduced to what may safely ride inside a PostgREST filter. */
const cleanSearch = (raw: string): string =>
  raw
    .replace(/[%_,()"'\\*]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 40)

export default async function TenantsList({
  searchParams,
}: {
  searchParams: Promise<{
    q?: string
    after?: string
    before?: string
    sort?: string
    dir?: string
    limit?: string
    building?: string
    status?: string
  }>
}) {
  const user = await requireProductRole("property", "staff")
  const [t, locale, org, params] = await Promise.all([
    getTranslations("property.tenants"),
    resolveLocale(),
    getOrgContext(),
    searchParams,
  ])
  // `before` walks the list backwards; `after` forwards. Only one can be in
  // play, and `after` wins if a URL somehow carries both.
  const forwardCursor = decodeCursor(params.after)
  const backCursor = forwardCursor ? null : decodeCursor(params.before)
  // The alphabet is where this list opens; every other order is one of the
  // tenant's own columns, validated against what the server can execute so a
  // hand-edited param can only ever return the roster's own order. Whichever is
  // chosen flows into both the ORDER BY and the cursor comparison (§12).
  const sort: TenantSort = TENANT_SORTS.includes(params.sort ?? "")
    ? (params.sort as TenantSort)
    : "name"
  const dir = params.dir === "desc" ? "desc" : "asc"
  const ascending = dir === "asc"
  const pageSize = pageSizeFrom(params.limit)
  const canWrite = !org?.isReadOnly
  // §2/§8.10: staff hold no export and no delete; a manager gets both.
  const canManage = hasProductRole(user, "property", "manager")

  const search = cleanSearch(params.q ?? "")
  const buildingFilter = params.building ?? ""
  const statusFilter =
    params.status && (contractStatuses as readonly string[]).includes(params.status)
      ? params.status
      : ""
  const filtered = Boolean(search || buildingFilter || statusFilter)

  const supabase = await createServerSupabase()

  // The building menu, read under the caller's own session exactly as the
  // housing columns' buildings are, so a filter can only ever name a building
  // this reader may already see.
  const { data: buildingRows } = await supabase
    .from("buildings")
    .select("id, name_en, name_ar")
    .is("deleted_at", null)
  const buildingOptions = ((buildingRows ?? []) as {
    id: string
    name_en: string
    name_ar: string | null
  }[])
    .map((b) => ({ value: b.id, label: displayName(b.name_en, b.name_ar, locale) }))
    .sort((a, z) => a.label.localeCompare(z.label, locale))

  /* Both filters narrow through ONE inner-joined embed on contracts rather than
     an id list built in a first round trip: PostgREST returns only the tenants
     that have a contract satisfying every embedded predicate, so the keyset
     page stays a keyset page (§13) and no filter is applied in the browser.
     With no contract status named, "in this building" means the live tenancy
     the unit column itself shows (LIVE_CONTRACT_STATUSES, lib/format), so the
     filter and the column can never disagree. */
  const joinContracts = Boolean(buildingFilter || statusFilter)
  const embed = buildingFilter
    ? ", contracts!inner(id, units!inner(id))"
    : statusFilter
      ? ", contracts!inner(id)"
      : ""
  const selectClause = `id, name_en, name_ar, phone, nationality, created_at${embed}`

  /** The three builder methods the narrowing uses, and nothing else. Naming the
   *  real PostgREST builder here instead sends the compiler into supabase's own
   *  generics (TS2589) for no gain: the contract is "a filter returns itself". */
  type Filterable = {
    is: (column: string, value: null) => Filterable
    eq: (column: string, value: string) => Filterable
    in: (column: string, values: string[]) => Filterable
    or: (filter: string) => Filterable
  }

  /**
   * WHAT THE READER IS ASKING FOR, declared once and applied to BOTH queries
   * below, so the rows and the denominator can never disagree about what
   * "of 155" means.
   */
  const applyFilters = <T,>(query: T): T => {
    let q = query as unknown as Filterable
    q = q.is("deleted_at", null)
    if (search) {
      // One term over the columns the office knows a tenant by — the two
      // names, the phone, the email — ilike'd the way units searches its
      // number. This or() rides beside the cursor's own; PostgREST ANDs them.
      q = q.or(
        `name_en.ilike.%${search}%,name_ar.ilike.%${search}%,phone.ilike.%${search}%,email.ilike.%${search}%`
      )
    }
    if (joinContracts) {
      q = q.is("contracts.deleted_at", null)
      q = statusFilter
        ? q.eq("contracts.status", statusFilter)
        : q.in("contracts.status", [...LIVE_CONTRACT_STATUSES])
      if (buildingFilter) {
        q = q
          .eq("contracts.units.building_id", buildingFilter)
          .is("contracts.units.deleted_at", null)
      }
    }
    return q as unknown as T
  }

  // Walking backwards means running the same query in the opposite direction
  // from the first row on screen, then reading the result in reverse.
  const cursor = forwardCursor ?? backCursor
  const walkAscending = backCursor ? !ascending : ascending

  let rowsQuery = applyFilters(supabase.from("tenants").select(selectClause))
  if (cursor) {
    rowsQuery = rowsQuery.or(afterCursor(cursor, SORT_COLUMN[sort], walkAscending))
  }

  /* The page and its denominator, in parallel. The count is `head: true`, so it
     is a COUNT on the server and not a second set of rows on the wire; the
     embed is a nested resource rather than a join product, so it counts tenants
     and not tenancies. */
  const [rowsResult, countResult] = await Promise.all([
    rowsQuery
      .order(SORT_COLUMN[sort], {
        ascending: walkAscending,
        nullsFirst: walkAscending,
      })
      .order("id", { ascending: walkAscending })
      .limit(pageSize + 1),
    applyFilters(
      supabase
        .from("tenants")
        .select(`id${embed}`, { count: "exact", head: true })
    ),
  ])

  if (rowsResult.error) console.error("[tenants:list]", rowsResult.error.message)
  if (countResult.error) console.error("[tenants:count]", countResult.error.message)

  // The embed is a JOIN, not a disclosure: only the tenant columns above are
  // read out of it.
  const fetched = (rowsResult.data ?? []) as unknown as TenantRow[]
  const total = countResult.count ?? 0
  /** One row more than a page was asked for: that row IS the "there is more". */
  const overflow = fetched.length > pageSize
  const page = overflow ? fetched.slice(0, pageSize) : fetched
  const tenants = backCursor ? [...page].reverse() : page

  // Forwards: the extra row means a next page. Backwards: the extra row means
  // there is still something before this one, and a next page is where the
  // reader just came from.
  const hasNext = backCursor ? true : overflow
  const hasPrev = backCursor ? overflow : Boolean(forwardCursor)

  // Current housing in two more round trips, not one per tenant (§13). A tenant
  // in force has an active or expiring contract; contracts are read-only here.
  const housing = new Map<
    string,
    { unit: string; building: string; status: string }
  >()
  if (tenants.length > 0) {
    const ids = tenants.map((tenant) => tenant.id)
    const { data: contractRows } = await supabase
      .from("contracts")
      .select("tenant_id, unit_id, status")
      .in("tenant_id", ids)
      .in("status", ["active", "expiring"])
      .is("deleted_at", null)

    const contracts = (contractRows ?? []) as {
      tenant_id: string
      unit_id: string
      status: string
    }[]
    const unitIds = [...new Set(contracts.map((c) => c.unit_id))]

    if (unitIds.length > 0) {
      const { data: unitRows } = await supabase
        .from("units")
        .select("id, unit_number, building_id")
        .in("id", unitIds)
      const units = new Map(
        ((unitRows ?? []) as {
          id: string
          unit_number: string
          building_id: string
        }[]).map((u) => [u.id, u])
      )
      const buildingIds = [
        ...new Set([...units.values()].map((u) => u.building_id)),
      ]
      const { data: housedIn } = await supabase
        .from("buildings")
        .select("id, name_en, name_ar")
        .in("id", buildingIds)
      const buildings = new Map(
        ((housedIn ?? []) as {
          id: string
          name_en: string
          name_ar: string | null
        }[]).map((b) => [b.id, b])
      )

      for (const contract of contracts) {
        if (housing.has(contract.tenant_id)) continue
        const unit = units.get(contract.unit_id)
        if (!unit) continue
        const building = buildings.get(unit.building_id)
        housing.set(contract.tenant_id, {
          unit: unit.unit_number,
          building: building
            ? displayName(building.name_en, building.name_ar, locale)
            : "",
          status: contract.status,
        })
      }
    }
  }

  const rows: TenantTableRow[] = tenants.map((tenant) => {
    const housed = housing.get(tenant.id)
    /* The status column is a READ of the housing the two columns beside it
       already show — no extra query, and no state the row does not carry. */
    const tenancy: TenancyState = !housed
      ? "none"
      : housed.status === "expiring"
        ? "expiring"
        : "housed"
    return {
      id: tenant.id,
      name: displayName(tenant.name_en, tenant.name_ar, locale),
      phone: tenant.phone,
      nationality: tenant.nationality,
      unit: housed?.unit ?? null,
      building: housed?.building || null,
      tenancy,
    }
  })

  /* ── links ────────────────────────────────────────────────────────────────
     Every pager control is an <a href>, so the whole bar works without
     JavaScript, is middle-clickable and is bookmarkable (§13: a control
     rewrites the query string and the server re-fetches). */
  const baseParams = () => {
    const qs = new URLSearchParams()
    if (search) qs.set("q", search)
    if (buildingFilter) qs.set("building", buildingFilter)
    if (statusFilter) qs.set("status", statusFilter)
    if (sort !== "name") qs.set("sort", sort)
    if (dir === "desc") qs.set("dir", "desc")
    return qs
  }

  const hrefWith = (entries: Record<string, string>) => {
    const qs = baseParams()
    if (pageSize !== PAGE_SIZE) qs.set("limit", String(pageSize))
    for (const [key, value] of Object.entries(entries)) {
      if (value) qs.set(key, value)
      else qs.delete(key)
    }
    const query = qs.toString()
    return query ? `/tenants?${query}` : "/tenants"
  }

  const nextHref =
    hasNext && tenants.length > 0
      ? hrefWith({ after: encodeCursor(tenants[tenants.length - 1], sort) })
      : null
  const prevHref =
    hasPrev && tenants.length > 0
      ? hrefWith({ before: encodeCursor(tenants[0], sort) })
      : null
  const sizeHref = (next: number) => {
    const qs = baseParams()
    if (next !== PAGE_SIZE) qs.set("limit", String(next))
    const query = qs.toString()
    return query ? `/tenants?${query}` : "/tenants"
  }

  const addButton = canWrite ? (
    <Button asChild>
      <Link href="/tenants/new">
        <PlusIcon aria-hidden />
        {t("add")}
      </Link>
    </Button>
  ) : undefined

  const clearFiltersButton = (
    <Button asChild variant="outline">
      <Link href="/tenants">{t("clearFilters")}</Link>
    </Button>
  )

  const table = (
    <TenantsTable
      rows={rows}
      /* The Name heading's arrow, and only while Name is the field being
         ordered by — the same gate /expenses, /payments, /maintenance and
         /utilities pass. Under any other order the heading falls silent and
         the sort menu is the sole description of it. */
      dir={sort === "name" ? dir : undefined}
      canWrite={canWrite}
      canManage={canManage && canWrite}
      empty={{
        variant: filtered ? "filtered" : "empty",
        title: filtered ? t("noMatchesTitle") : t("empty.title"),
        body: filtered ? t("noMatchesBody") : t("empty.body"),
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
          <ExportButton entity="tenants" view={{ sort, dir }} />
        ) : undefined
      }
      toolbar={
        <TenantsFilterBar
          buildings={buildingOptions}
          building={buildingFilter}
          status={statusFilter}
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
            pageSize={{ value: pageSize, options: [...PAGE_SIZES], href: sizeHref }}
          />
        ) : undefined
      }
    >
      {rows.length === 0 ? (
        table
      ) : (
        <ListViewPanes
          listKey="tenants"
          table={table}
          cards={<TenantsCards rows={rows} />}
        />
      )}
    </CollectionPage>
  )
}
