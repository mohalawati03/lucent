import type { Metadata } from "next"
import { getTranslations } from "next-intl/server"

import { ChequeAlertsBand } from "@/components/property/cheques/list/alerts-band"
import { ChequesFilterBar } from "@/components/property/cheques/list/cheques-filter-bar"
import {
  ChequesCards,
  ChequesTable,
  type ChequeRow,
} from "@/components/property/cheques/list/cheques-table"
import { ChequeSelectionBar } from "@/components/property/cheques/list/selection-bar"
import { ChequeSelectionProvider } from "@/components/property/cheques/list/selection-context"
import { ChequeBulkToolbar } from "@/components/property/cheques/bulk/bulk-toolbar"
import { resolveContractScope } from "@/components/property/cheques/query"
import {
  chequeStatuses,
  isoDay,
  type DueBucket,
} from "@/components/property/cheques/status"
import { ChequeViewTabs } from "@/components/property/cheques/view-tabs"
import { ExportButton } from "@/components/property/export/export-button"
import { CollectionPage } from "@/components/shared/collection-page"
import { ListViewPanes } from "@/components/shared/list-toolbar"
import { Pagination } from "@/components/ui/pagination"
import { resolveLocale } from "@/i18n/locale"
import { requireProductRole } from "@/lib/auth"
import { displayName } from "@/lib/format"
import { getOrgContext } from "@/lib/org"
import { createServerSupabase } from "@/lib/supabase/server"
import { signChequeThumbs } from "@/lib/storage/cheque-images"

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("property.cheques")
  return { title: t("title") }
}

/* ── paging ──────────────────────────────────────────────────────────────────
   Sizes the office actually asks for, and never more than 100 on one page: past
   that a table wants virtualising, and this one is meant to stay a plain
   server-rendered table that prints. 50 is what this register has always shown,
   so an existing link opens exactly the page it opened before. */
const PAGE_SIZES = [25, 50, 100] as const
const DEFAULT_SIZE = 50

/**
 * ONE ORDER PER COLUMN THIS TABLE SHOWS (founder item 6). The register draws
 * the number, the bank, the amount, the due date, the status, the tenant and
 * the unit; the five below are columns on the cheque row itself. The tenant and
 * the unit reach the row through the contract join, which PostgREST cannot
 * order the PARENT cheques by, so neither is offered rather than faked in the
 * browser.
 *
 * Status is a Postgres enum, so its order is the sequence the enum was declared
 * in (pending → deposited → cleared → bounced → replaced → returned →
 * cancelled), which is a cheque's own life through the office.
 */
const SORT_COLUMN = {
  due: "due_date",
  amount: "amount_baisa",
  status: "status",
  bank: "bank_name",
  number: "cheque_number",
} as const

type ChequeSort = keyof typeof SORT_COLUMN

const CHEQUE_SORTS: readonly string[] = Object.keys(SORT_COLUMN)

/* Keyset, not OFFSET (§13): a busy office holds tens of thousands of cheques.
   ONE CURSOR SHAPE FOR EVERY ORDER — the sorted column's own value plus the row
   id. The legacy `{d, id}` shape this page issued when the due date was its
   only order is still accepted below, so an old `after=` link still opens the
   same page. */
type Cursor = { v: string | number | null; id: string }

const encodeCursor = (row: Row, sort: ChequeSort): string =>
  Buffer.from(JSON.stringify({ v: row[SORT_COLUMN[sort]], id: row.id })).toString(
    "base64url"
  )

const decodeCursor = (raw: string | undefined): Cursor | null => {
  if (!raw) return null
  try {
    const p = JSON.parse(Buffer.from(raw, "base64url").toString())
    // `d` is the due-date-only shape this page used to issue.
    const v = p?.v !== undefined ? p.v : p?.d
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
 *  Ascending puts nulls first and descending last — a cheque with no bank named
 *  leads the ascending list — matching the ORDER BY exactly. */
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
  cheque_number: string
  bank_name: string | null
  amount_baisa: number
  due_date: string
  status: string
  image_url: string | null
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
  status?: string
  bank?: string
  building?: string
  owner?: string
  from?: string
  to?: string
  due?: string
  ready?: string
  contract?: string
  size?: string
  after?: string
  before?: string
  sort?: string
  dir?: string
}

const OPEN = ["pending", "deposited"]

export default async function ChequesPage({
  searchParams,
}: {
  searchParams: Promise<Search>
}) {
  await requireProductRole("property", "manager")
  const [org, locale, params, t] = await Promise.all([
    getOrgContext(),
    resolveLocale(),
    searchParams,
    getTranslations("property.cheques"),
  ])
  const pick = (en: string, ar: string | null) => (locale === "ar" ? ar || en : en)

  // A read-only org may look at the register but may not move a cheque through
  // it, so the row menu is not offered at all rather than offered and refused.
  const canAct = !org?.isReadOnly

  const search = cleanSearch(params.q ?? "")
  const statusFilter =
    params.status && (chequeStatuses as readonly string[]).includes(params.status)
      ? params.status
      : ""
  const bankFilter = params.bank ?? ""
  const buildingFilter = params.building ?? ""
  const ownerFilter = params.owner ?? ""
  const fromFilter = params.from ?? ""
  const toFilter = params.to ?? ""
  const contractFilter = params.contract ?? ""
  const due: DueBucket =
    params.due === "overdue" || params.due === "tomorrow" || params.due === "week"
      ? params.due
      : null
  // "Ready to deposit" (dashboard Band 2): pending cheques already due today or
  // earlier. It is the counted set behind the queue's ready_to_deposit row, so the
  // link opens exactly it rather than every pending cheque (post-dated included).
  const ready = params.ready === "1" && !due
  // Due soonest first is the register's default; every other order is one of
  // the cheque's own columns, validated against what the server can execute so
  // a hand-edited param can only ever return the register's own order.
  const sort: ChequeSort = CHEQUE_SORTS.includes(params.sort ?? "")
    ? (params.sort as ChequeSort)
    : "due"
  const dir = params.dir === "desc" ? "desc" : "asc"
  const ascending = dir === "asc"
  const size = PAGE_SIZES.includes(Number(params.size) as (typeof PAGE_SIZES)[number])
    ? Number(params.size)
    : DEFAULT_SIZE
  // `before` walks the register backwards; `after` forwards. Only one can be in
  // play, and `after` wins if a URL somehow carries both.
  const forwardCursor = decodeCursor(params.after)
  const backCursor = forwardCursor ? null : decodeCursor(params.before)
  const filtered = Boolean(
    search ||
      statusFilter ||
      bankFilter ||
      buildingFilter ||
      ownerFilter ||
      fromFilter ||
      toFilter ||
      due ||
      ready ||
      contractFilter
  )

  const supabase = await createServerSupabase()

  // Filter option lists and the building/owner → contract scope, in parallel.
  // The bank list is a DB-side distinct, capped (public.cheque_bank_names, 0012):
  // an office grows its cheque table without bound, so pulling every bank_name to
  // de-duplicate in memory was an unbounded scan (§13). The RPC pushes the
  // DISTINCT down and returns only the handful of short strings the dropdown needs.
  const [banksRes, buildingsRes, ownersRes, scope] = await Promise.all([
    supabase.rpc("cheque_bank_names", { p_limit: 200 }),
    supabase.from("buildings").select("id, name_en, name_ar").is("deleted_at", null),
    supabase.from("owners").select("id, name_en, name_ar").is("deleted_at", null),
    resolveContractScope(supabase, {
      building: buildingFilter,
      owner: ownerFilter,
      contract: contractFilter,
    }),
  ])

  const banks = ((banksRes.data ?? []) as string[])
    .filter((b): b is string => Boolean(b))
    .sort((a, b) => a.localeCompare(b))

  const buildings = (
    (buildingsRes.data ?? []) as {
      id: string
      name_en: string
      name_ar: string | null
    }[]
  ).map((b) => ({ id: b.id, name: pick(b.name_en, b.name_ar) }))
  buildings.sort((a, b) => a.name.localeCompare(b.name))

  const owners = (
    (ownersRes.data ?? []) as {
      id: string
      name_en: string
      name_ar: string | null
    }[]
  ).map((o) => ({ id: o.id, name: displayName(o.name_en, o.name_ar, locale) }))
  owners.sort((a, b) => a.name.localeCompare(b.name))

  /* The search's tenant arm: a cheque row carries no tenant of its own, so a
     typed name resolves tenant → contracts in two bounded round trips — the
     same walk resolveContractScope makes for the building and owner scopes
     (§13) — and the contract ids ride inside the one or() below. Capped at
     200: a term matching more than that is not yet a search, and the
     cheque-number and payer arms still answer exactly. */
  let searchContractIds: string[] = []
  if (search) {
    const { data: tenantRows } = await supabase
      .from("tenants")
      .select("id")
      .or(`name_en.ilike.%${search}%,name_ar.ilike.%${search}%`)
      .is("deleted_at", null)
      .limit(200)
    const tenantIds = ((tenantRows ?? []) as { id: string }[]).map((r) => r.id)
    if (tenantIds.length > 0) {
      const { data: contractRows } = await supabase
        .from("contracts")
        .select("id")
        .in("tenant_id", tenantIds)
        .is("deleted_at", null)
        .limit(200)
      searchContractIds = ((contractRows ?? []) as { id: string }[]).map((r) => r.id)
    }
  }

  const today = isoDay(new Date())
  const inDays = (n: number) => {
    const d = new Date()
    d.setDate(d.getDate() + n)
    return isoDay(d)
  }

  // The alert counts run over open cheques within the current building/owner/
  // contract scope, independent of the status and due filters (an alert is about
  // open, dated cheques by definition). Three head:count queries, no rows pulled.
  const openBase = () => {
    let q = supabase
      .from("cheques")
      .select("id", { count: "exact", head: true })
      .is("deleted_at", null)
      .in("status", OPEN)
    if (scope) q = q.in("contract_id", scope)
    return q
  }
  const [overdueCount, tomorrowCount, weekCount] = await Promise.all([
    openBase().lt("due_date", today),
    openBase().gte("due_date", today).lte("due_date", inDays(1)),
    openBase().gte("due_date", today).lte("due_date", inDays(7)),
  ])
  const counts = {
    overdue: overdueCount.count ?? 0,
    tomorrow: tomorrowCount.count ?? 0,
    week: weekCount.count ?? 0,
  }

  /**
   * WHAT THE READER IS ASKING FOR, declared once and applied to BOTH queries
   * below, so the rows and the denominator can never disagree about what
   * "of 312" means. The builder methods it uses are named structurally rather
   * than as PostgREST's own type: reaching for that sends the compiler into
   * supabase's generics (TS2589) for no gain — the contract is "a filter
   * returns itself".
   */
  type Filterable = {
    is: (column: string, value: null) => Filterable
    eq: (column: string, value: string) => Filterable
    in: (column: string, value: string[]) => Filterable
    lt: (column: string, value: string) => Filterable
    lte: (column: string, value: string) => Filterable
    gte: (column: string, value: string) => Filterable
    or: (filter: string) => Filterable
  }

  const applyFilters = <T,>(query: T): T => {
    let q = (query as unknown as Filterable).is("deleted_at", null)
    if (scope) q = q.in("contract_id", scope)
    if (bankFilter) q = q.eq("bank_name", bankFilter)
    if (search) {
      // The number on the cheque, the payer written on it (account_name), and
      // the tenant behind the contract through the ids resolved above. This
      // or() rides beside the cursor's own; PostgREST ANDs the two.
      const arms = [
        `cheque_number.ilike.%${search}%`,
        `account_name.ilike.%${search}%`,
      ]
      if (searchContractIds.length > 0) {
        arms.push(`contract_id.in.(${searchContractIds.join(",")})`)
      }
      q = q.or(arms.join(","))
    }

    if (due) {
      // A due bucket is inherently about open cheques; it overrides an explicit
      // status pick (the two never coexist in the UI) and defines its own window.
      q = q.in("status", OPEN)
      if (due === "overdue") q = q.lt("due_date", today)
      if (due === "tomorrow") q = q.gte("due_date", today).lte("due_date", inDays(1))
      if (due === "week") q = q.gte("due_date", today).lte("due_date", inDays(7))
    } else if (ready) {
      // pending AND due_date <= today — the exact predicate dashboard_queue_counts
      // (0015) uses for ready_to_deposit, so count and list agree.
      q = q.eq("status", "pending").lte("due_date", today)
    } else {
      if (statusFilter) q = q.eq("status", statusFilter)
      if (fromFilter) q = q.gte("due_date", fromFilter)
      if (toFilter) q = q.lte("due_date", toFilter)
    }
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
      .from("cheques")
      .select(
        "id, cheque_number, bank_name, amount_baisa, due_date, status, image_url, contract_id, contracts(contract_number, units(unit_number, buildings(name_en, name_ar)), tenants(name_en, name_ar))"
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
    applyFilters(supabase.from("cheques").select("id", { count: "exact", head: true })),
  ])

  if (rowsRes.error) console.error("[cheques:list]", rowsRes.error.message)
  // a head:true count carries no body, so a failure has no message: the
  // status is what says why
  if (countRes.error)
    console.error("[cheques:count]", countRes.status, countRes.error.code, countRes.error.message)

  const fetched = (rowsRes.data ?? []) as unknown as Row[]
  const total = countRes.count ?? 0
  /** One row more than a page was asked for: that row IS the "there is more". */
  const overflow = fetched.length > size
  const page = overflow ? fetched.slice(0, size) : fetched
  const pageRows = backCursor ? [...page].reverse() : page

  // Forwards: the extra row means a next page. Backwards: the extra row means
  // there is still something before this one, and a next page is where the
  // reader just came from.
  const hasNext = backCursor ? true : overflow
  const hasPrev = backCursor ? overflow : Boolean(forwardCursor)

  // Thumbnail signing in ONE round trip for the whole page (§13, no N+1): map
  // each row's stored full-image key to a short-lived signed URL for its thumb.
  // Rows without an image, or (if 0013's bucket is unapplied) all rows, simply
  // get no entry and render a placeholder box.
  const thumbUrls = await signChequeThumbs(pageRows.map((c) => c.image_url))

  const rows: ChequeRow[] = pageRows.map((c) => ({
    id: c.id,
    cheque_number: c.cheque_number,
    bank_name: c.bank_name,
    amount_baisa: c.amount_baisa,
    due_date: c.due_date,
    status: c.status,
    thumbUrl: c.image_url ? thumbUrls.get(c.image_url) ?? null : null,
    contract_id: c.contract_id,
    contract_number: c.contracts?.contract_number ?? "",
    unit_number: c.contracts?.units?.unit_number ?? "",
    buildingName: c.contracts?.units?.buildings
      ? pick(c.contracts.units.buildings.name_en, c.contracts.units.buildings.name_ar)
      : "",
    tenantName: c.contracts?.tenants
      ? displayName(c.contracts.tenants.name_en, c.contracts.tenants.name_ar, locale)
      : "",
  }))

  /* ── links ────────────────────────────────────────────────────────────────
     Every pager control is an <a href>, so the whole bar works without
     JavaScript, is middle-clickable and is bookmarkable: a control rewrites the
     query string and the server re-fetches. */
  const baseParams = () => {
    const qs = new URLSearchParams()
    if (search) qs.set("q", search)
    if (statusFilter) qs.set("status", statusFilter)
    if (bankFilter) qs.set("bank", bankFilter)
    if (buildingFilter) qs.set("building", buildingFilter)
    if (ownerFilter) qs.set("owner", ownerFilter)
    if (fromFilter) qs.set("from", fromFilter)
    if (toFilter) qs.set("to", toFilter)
    if (ready) qs.set("ready", "1")
    if (contractFilter) qs.set("contract", contractFilter)
    if (due) qs.set("due", due)
    if (sort !== "due") qs.set("sort", sort)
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
    return query ? `/cheques?${query}` : "/cheques"
  }

  // The alert chips keep every filter but the cursor and the status, since a
  // bucket sets its own status window.
  const alertHref = (bucket: DueBucket) => {
    const qs = new URLSearchParams()
    if (bankFilter) qs.set("bank", bankFilter)
    if (buildingFilter) qs.set("building", buildingFilter)
    if (ownerFilter) qs.set("owner", ownerFilter)
    if (contractFilter) qs.set("contract", contractFilter)
    // The reader's chosen ORDER survives an alert chip: a bucket narrows what
    // is listed, it does not decide how the list is read.
    if (sort !== "due") qs.set("sort", sort)
    if (dir === "desc") qs.set("dir", "desc")
    if (bucket) qs.set("due", bucket)
    const s = qs.toString()
    return s ? `/cheques?${s}` : "/cheques"
  }

  const nextHref =
    hasNext && rows.length > 0
      ? hrefWith({ after: encodeCursor(pageRows[pageRows.length - 1], sort) })
      : null
  const prevHref =
    hasPrev && rows.length > 0
      ? hrefWith({ before: encodeCursor(pageRows[0], sort) })
      : null
  const sizeHref = (next: number) => {
    const qs = baseParams()
    if (next !== DEFAULT_SIZE) qs.set("size", String(next))
    const query = qs.toString()
    return query ? `/cheques?${query}` : "/cheques"
  }

  const table = (
    <ChequesTable
      rows={rows}
      locale={locale}
      dir={dir}
      /* The due heading IS the sort control while the register is ordered by
         due date. Under any other order it goes back to being a plain heading,
         rather than flying a caret over a column nothing is sorted by. */
      sortable={sort === "due"}
      canAct={canAct}
      empty={{
        variant: filtered ? "filtered" : "empty",
        title: filtered ? t("noMatchesTitle") : t("emptyTitle"),
        body: filtered ? t("noMatchesBody") : t("emptyBody"),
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
      secondaryActions={
        <>
          <ChequeViewTabs active="list" />
          {/* The register is manager-only from the top of this page, the same
              gate the export action enforces again (§2/§8.10). The file carries
              the reader's current status/bank/building/due narrowing in due
              order; the due-bucket chips and owner scope are derived views with
              no export dimension, so they fall back to the base register. */}
          <ExportButton
            entity="cheques"
            view={{
              status: statusFilter || undefined,
              bank: bankFilter || undefined,
              building: buildingFilter || undefined,
              from: fromFilter || undefined,
              to: toFilter || undefined,
              dir,
            }}
          />
        </>
      }
      toolbar={
        <>
          <ChequeAlertsBand counts={counts} active={due} hrefFor={alertHref} />
          <ChequesFilterBar
            banks={banks}
            buildings={buildings}
            owners={owners}
            q={search}
            status={statusFilter}
            bank={bankFilter}
            building={buildingFilter}
            owner={ownerFilter}
            from={fromFilter}
            to={toFilter}
            due={due}
            ready={ready}
            contract={Boolean(contractFilter)}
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
      {/* The selection store wraps BOTH panes and the pill: the checkboxes write
          to it, the bulk toolbar reads it, and switching between table and cards
          must not silently drop a selection the office has already made. */}
      <ChequeSelectionProvider>
        {rows.length === 0 ? (
          table
        ) : (
          <ListViewPanes
            listKey="cheques"
            table={table}
            cards={<ChequesCards rows={rows} locale={locale} />}
          />
        )}
        {/* The floating bulk pill: it states the count and the running total,
            and its actions are the existing one-round-trip batches, each landing
            in an Undo toast rather than behind a confirm dialog. */}
        <ChequeSelectionBar locale={locale}>
          <ChequeBulkToolbar />
        </ChequeSelectionBar>
      </ChequeSelectionProvider>
    </CollectionPage>
  )
}
