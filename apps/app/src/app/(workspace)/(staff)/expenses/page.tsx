import type { Metadata } from "next"
import Link from "next/link"
import { PlusIcon } from "lucide-react"
import { getTranslations } from "next-intl/server"

import { ExpensesFilters } from "@/components/property/expenses/expenses-filters"
import {
  ExpensesCards,
  ExpensesTable,
  type ExpenseRow,
} from "@/components/property/expenses/expenses-table"
import { expenseCategories, type ExpenseCategory } from "@/components/property/expenses/schema"
import { ExportButton } from "@/components/property/export/export-button"
import { ListStat, ListStatRow } from "@/components/property/list-surfaces"
import { CollectionPage } from "@/components/shared/collection-page"
import { ListViewPanes } from "@/components/shared/list-toolbar"
import { Button } from "@/components/ui/button"
import { Pagination } from "@/components/ui/pagination"
import { resolveLocale } from "@/i18n/locale"
import { requireProductRole } from "@/lib/auth"
import { getOrgContext } from "@/lib/org"
import { formatMoney } from "@/lib/format"
import { createServerSupabase } from "@/lib/supabase/server"

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("property.expenses")
  return { title: t("title") }
}

/* ── paging ──────────────────────────────────────────────────────────────────
   Sizes the office actually asks for, and never more than 100 on one page. 50 is
   the default this list has always used, so a URL that names no size gets
   exactly the page it got before. */
const PAGE_SIZES = [25, 50, 100] as const
const DEFAULT_SIZE = 50

// The totals band sums the filtered set in the request, not the browser (§13).
// Exact up to this cap; past it the count stands in with a pointer to the report
// (step 11) rather than an unbounded scan.
const TOTALS_CAP = 5000

/**
 * ONE ORDER PER COLUMN THIS TABLE SHOWS (founder item 6). The ledger draws the
 * date, the category, the amount, the building, the unit, the vendor, whether
 * it is billable and whether an invoice is attached; the five below are columns
 * on the expense row itself. The building and the unit are printed from a
 * lookup made after the page is read, so ordering by their NAMES would mean
 * ordering by something the query never sees — they are not offered rather than
 * faked in the browser.
 *
 * Category is a Postgres enum, so its order is the sequence the enum was
 * declared in (maintenance → utilities → municipality → … → other), which is
 * the order the office's own chart of costs runs in.
 */
const SORT_COLUMN = {
  date: "expense_date",
  amount: "amount_baisa",
  category: "category",
  vendor: "vendor",
  billable: "billable_to_owner",
} as const

type ExpenseSort = keyof typeof SORT_COLUMN

const EXPENSE_SORTS: readonly string[] = Object.keys(SORT_COLUMN)

/* ONE CURSOR SHAPE FOR EVERY ORDER: the sorted column's own value plus the row
   id. A value may be a date, a figure, an enum or the billable flag, so the
   shape carries all four. The legacy `{d, id}` shape this page issued when the
   expense date was its only order is still accepted below, so an old `after=`
   link opens the page it named. */
type Cursor = { v: string | number | boolean | null; id: string }

const encodeCursor = (row: Row, sort: ExpenseSort): string =>
  Buffer.from(JSON.stringify({ v: row[SORT_COLUMN[sort]], id: row.id })).toString(
    "base64url"
  )

const decodeCursor = (raw: string | undefined): Cursor | null => {
  if (!raw) return null
  try {
    const p = JSON.parse(Buffer.from(raw, "base64url").toString())
    // `d` is the expense-date-only shape this page used to issue.
    const v = p?.v !== undefined ? p.v : p?.d
    if (
      typeof p?.id === "string" &&
      (v === null ||
        typeof v === "string" ||
        typeof v === "number" ||
        typeof v === "boolean")
    ) {
      return { v, id: p.id as string }
    }
  } catch {
    // A tampered cursor is just a fresh first page, not an error.
  }
  return null
}

/** A cursor value as a PostgREST literal: a figure or a flag bare, text quoted
 *  with its own quotes doubled, which is the escape that grammar uses. */
const literal = (value: string | number | boolean): string =>
  typeof value === "string" ? `"${value.replace(/"/g, '""')}"` : String(value)

/**
 * The PostgREST predicate for "row sorts strictly after the cursor" under the
 * given direction, over whichever column the reader chose. Rows before a cursor
 * in one direction are the rows after it in the other, so the previous page is
 * this same predicate with the direction flipped, read in reverse. Ascending
 * puts nulls first and descending last — an expense with no vendor named leads
 * the ascending list — matching the ORDER BY exactly.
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

type Row = {
  id: string
  expense_date: string
  category: ExpenseCategory
  building_id: string
  unit_id: string | null
  vendor: string | null
  amount_baisa: number
  tax_baisa: number
  billable_to_owner: boolean
  recurrence: string
  recurrence_parent_id: string | null
}

type Search = {
  q?: string
  category?: string
  building?: string
  from?: string
  to?: string
  billable?: string
  after?: string
  before?: string
  size?: string
  sort?: string
  dir?: string
}

export default async function ExpensesPage({
  searchParams,
}: {
  searchParams: Promise<Search>
}) {
  // Expenses are manager+ everywhere (0006, §2): the whole surface, list and
  // totals, is money, so a staff session never reaches it.
  await requireProductRole("property", "manager")
  const [org, locale, params, t] = await Promise.all([
    getOrgContext(),
    resolveLocale(),
    searchParams,
    getTranslations("property.expenses"),
  ])
  const pick = (en: string, ar: string | null) => (locale === "ar" ? ar || en : en)
  const canWrite = !org?.isReadOnly

  const search = cleanSearch(params.q ?? "")
  const categoryFilter =
    params.category && (expenseCategories as readonly string[]).includes(params.category)
      ? params.category
      : ""
  const buildingFilter = params.building ?? ""
  const fromFilter = params.from ?? ""
  const toFilter = params.to ?? ""
  const billableFilter = params.billable === "1" ? "1" : params.billable === "0" ? "0" : ""
  // Newest-first is the default (§12); `dir=asc` walks the ledger oldest-first.
  // Every other order is one of the expense's own columns, validated against
  // what the server can execute so a hand-edited param can only ever return the
  // ledger's own order.
  const sort: ExpenseSort = EXPENSE_SORTS.includes(params.sort ?? "")
    ? (params.sort as ExpenseSort)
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
  const filtered = Boolean(
    search || categoryFilter || buildingFilter || fromFilter || toFilter || billableFilter
  )

  // The search: vendor, invoice number and notes — the text this table
  // actually holds (category is an enum, not a text column). One or() string,
  // applied identically to the row query, the totals sum and the capped count
  // below, so the rows, the sums and the denominator can never disagree.
  const searchOr = search
    ? `vendor.ilike.%${search}%,invoice_number.ilike.%${search}%,notes.ilike.%${search}%`
    : ""

  const supabase = await createServerSupabase()

  const buildingsRes = await supabase
    .from("buildings")
    .select("id, name_en, name_ar")
    .is("deleted_at", null)
  const buildings = ((buildingsRes.data ?? []) as {
    id: string
    name_en: string
    name_ar: string | null
  }[]).map((b) => ({ id: b.id, name: pick(b.name_en, b.name_ar) }))
  buildings.sort((a, b) => a.name.localeCompare(b.name))
  const buildingName = new Map(buildings.map((b) => [b.id, b.name]))

  // The same category/building/date/billable predicates apply to the row query,
  // the totals sum and the capped count. Each builder carries a different row
  // type, so the chain is applied inline three times (as payments does) rather
  // than through one shared helper that would need one row shape.

  const cursor = forwardCursor ?? backCursor
  // Walking backwards means running the same query in the opposite direction
  // from the first row on screen, then reading the result in reverse.
  const walkAscending = backCursor ? !ascending : ascending

  let query = supabase
    .from("expenses")
    .select(
      "id, expense_date, category, building_id, unit_id, vendor, amount_baisa, tax_baisa, billable_to_owner, recurrence, recurrence_parent_id"
    )
    .is("deleted_at", null)
  if (categoryFilter) query = query.eq("category", categoryFilter)
  if (buildingFilter) query = query.eq("building_id", buildingFilter)
  if (fromFilter) query = query.gte("expense_date", fromFilter)
  if (toFilter) query = query.lte("expense_date", toFilter)
  if (billableFilter) query = query.eq("billable_to_owner", billableFilter === "1")
  // The search's or() rides beside the cursor's own; PostgREST ANDs the two.
  if (searchOr) query = query.or(searchOr)
  if (cursor) query = query.or(afterCursor(cursor, SORT_COLUMN[sort], walkAscending))

  const { data, error } = await query
    .order(SORT_COLUMN[sort], {
      ascending: walkAscending,
      nullsFirst: walkAscending,
    })
    .order("id", { ascending: walkAscending })
    .limit(size + 1)

  if (error) console.error("[expenses:list]", error.message)

  const all = (data ?? []) as Row[]
  /** One row more than a page was asked for: that row IS the "there is more". */
  const overflow = all.length > size
  const page = overflow ? all.slice(0, size) : all
  const pageRows = backCursor ? [...page].reverse() : page

  // Forwards: the extra row means a next page. Backwards: the extra row means
  // there is still something before this one, and a next page is where the
  // reader just came from.
  const hasNext = backCursor ? true : overflow
  const hasPrev = backCursor ? overflow : Boolean(forwardCursor)

  // Unit numbers for the rows that carry a unit, and which of the page's expenses
  // hold an attached invoice — two bounded lookups, no per-row query (§13).
  const unitIds = [...new Set(pageRows.map((e) => e.unit_id).filter((v): v is string => !!v))]
  const expenseIds = pageRows.map((e) => e.id)
  const [unitsRes, invoiceRes] = await Promise.all([
    unitIds.length
      ? supabase.from("units").select("id, unit_number").in("id", unitIds)
      : Promise.resolve({ data: [] as { id: string; unit_number: string }[] }),
    expenseIds.length
      ? supabase
          .from("documents")
          .select("entity_id")
          .eq("entity_type", "expense")
          .eq("category", "invoice")
          .in("entity_id", expenseIds)
          .is("deleted_at", null)
      : Promise.resolve({ data: [] as { entity_id: string }[] }),
  ])
  const unitNumber = new Map(
    ((unitsRes.data ?? []) as { id: string; unit_number: string }[]).map((u) => [u.id, u.unit_number])
  )
  const withInvoice = new Set(
    ((invoiceRes.data ?? []) as { entity_id: string }[]).map((d) => d.entity_id)
  )

  // Manager totals (§2): count, the exact spend (amount + tax) up to the cap, and
  // the billable-to-owner slice — the part that flows to the owner statement.
  let sumQuery = supabase
    .from("expenses")
    .select("amount_baisa, tax_baisa, billable_to_owner")
    .is("deleted_at", null)
  if (categoryFilter) sumQuery = sumQuery.eq("category", categoryFilter)
  if (buildingFilter) sumQuery = sumQuery.eq("building_id", buildingFilter)
  if (fromFilter) sumQuery = sumQuery.gte("expense_date", fromFilter)
  if (toFilter) sumQuery = sumQuery.lte("expense_date", toFilter)
  if (billableFilter) sumQuery = sumQuery.eq("billable_to_owner", billableFilter === "1")
  if (searchOr) sumQuery = sumQuery.or(searchOr)
  const { data: sumData } = await sumQuery.limit(TOTALS_CAP + 1)
  const amounts = (sumData ?? []) as {
    amount_baisa: number
    tax_baisa: number
    billable_to_owner: boolean
  }[]
  const capped = amounts.length > TOTALS_CAP
  let totalBaisa = 0
  let billableBaisa = 0
  if (!capped) {
    for (const a of amounts) {
      const gross = Number(a.amount_baisa) + Number(a.tax_baisa)
      totalBaisa += gross
      if (a.billable_to_owner) billableBaisa += gross
    }
  }
  let totalCount = amounts.length
  if (capped) {
    let countQuery = supabase
      .from("expenses")
      .select("id", { count: "exact", head: true })
      .is("deleted_at", null)
    if (categoryFilter) countQuery = countQuery.eq("category", categoryFilter)
    if (buildingFilter) countQuery = countQuery.eq("building_id", buildingFilter)
    if (fromFilter) countQuery = countQuery.gte("expense_date", fromFilter)
    if (toFilter) countQuery = countQuery.lte("expense_date", toFilter)
    if (billableFilter) countQuery = countQuery.eq("billable_to_owner", billableFilter === "1")
    if (searchOr) countQuery = countQuery.or(searchOr)
    const { count } = await countQuery
    totalCount = count ?? amounts.length
  }

  const rows: ExpenseRow[] = pageRows.map((e) => ({
    id: e.id,
    expense_date: e.expense_date,
    category: e.category,
    buildingName: buildingName.get(e.building_id) ?? "–",
    unitNumber: e.unit_id ? unitNumber.get(e.unit_id) ?? null : null,
    vendor: e.vendor,
    amount_baisa: Number(e.amount_baisa),
    tax_baisa: Number(e.tax_baisa),
    billable_to_owner: e.billable_to_owner,
    hasInvoice: withInvoice.has(e.id),
    recurring: e.recurrence !== "none" || e.recurrence_parent_id != null,
  }))

  /* ── links ────────────────────────────────────────────────────────────────
     Every pager control is an <a href>, so the whole bar works without
     JavaScript, is middle-clickable and is bookmarkable (§13: a control rewrites
     the query string and the server re-fetches). The param names are the ones
     this page has always read, so an old bookmark still opens the same rows. */
  const baseParams = () => {
    const qs = new URLSearchParams()
    if (search) qs.set("q", search)
    if (categoryFilter) qs.set("category", categoryFilter)
    if (buildingFilter) qs.set("building", buildingFilter)
    if (fromFilter) qs.set("from", fromFilter)
    if (toFilter) qs.set("to", toFilter)
    if (billableFilter) qs.set("billable", billableFilter)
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
    return query ? `/expenses?${query}` : "/expenses"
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
    return query ? `/expenses?${query}` : "/expenses"
  }

  const addButton = canWrite ? (
    <Button asChild>
      <Link href="/expenses/new">
        <PlusIcon aria-hidden />
        {t("record")}
      </Link>
    </Button>
  ) : undefined

  const clearFiltersButton = (
    <Button asChild variant="outline">
      <Link href="/expenses">{t("filters.clear")}</Link>
    </Button>
  )

  const table = (
    <ExpensesTable
      rows={rows}
      locale={locale}
      /* The date heading IS the sort control while the ledger is ordered by
         date. Under any other order it goes back to being a plain heading,
         rather than flying a caret over a column nothing is sorted by. */
      dir={sort === "date" ? dir : undefined}
      canWrite={canWrite}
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
        // Expenses are manager+ from the top of this page (0006, §2), the same
        // gate the export action enforces again; the file carries the reader's
        // current category/building/date/billable narrowing in ledger order.
        <ExportButton
          entity="expenses"
          view={{
            category: categoryFilter || undefined,
            building: buildingFilter || undefined,
            from: fromFilter || undefined,
            to: toFilter || undefined,
            billable: billableFilter || undefined,
            dir,
          }}
        />
      }
      toolbar={
        <>
          {/* Manager totals band (§2): expenses are manager-only, so this always
              shows here; billable is the slice that reaches the owner statement.
              It sits ABOVE the filter bar, where this page has always put it, so
              the reader meets the figures before the controls that narrow them. */}
          {/* The same three facts, in the dashboard's pill rather than the
              retired skin's bordered strip: the figure over the word for what it
              counts. No copy changed — the existing `totals.*` labels moved from
              in front of their numbers to under them. */}
          <ListStatRow>
            <ListStat figure={totalCount} label={t("totals.count")} />
            {capped ? (
              /* self-center: the row is a grid of stretched cells now (note
                 63), and a note should sit on the pills' midline, not hang
                 from the cell's top edge. */
              <p className="max-w-prose self-center text-2xs text-tertiary-foreground">
                {t("totals.capped")}
              </p>
            ) : (
              <>
                <ListStat
                  figure={formatMoney(totalBaisa, locale)}
                  label={t("totals.sum")}
                />
                <ListStat
                  figure={formatMoney(billableBaisa, locale)}
                  label={t("totals.billable")}
                />
              </>
            )}
          </ListStatRow>
          <ExpensesFilters
            buildings={buildings}
            category={categoryFilter}
            building={buildingFilter}
            from={fromFilter}
            to={toFilter}
            billable={billableFilter}
            q={search}
            sort={sort}
            dir={dir}
            shown={rows.length}
            total={totalCount}
          />
        </>
      }
      pagination={
        rows.length > 0 ? (
          <Pagination
            className="w-full"
            shown={rows.length}
            total={totalCount}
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
          listKey="expenses"
          table={table}
          cards={<ExpensesCards rows={rows} locale={locale} />}
        />
      )}
    </CollectionPage>
  )
}
