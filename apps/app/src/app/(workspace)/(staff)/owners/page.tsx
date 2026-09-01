import type { Metadata } from "next"
import Link from "next/link"
import { PlusIcon } from "lucide-react"
import { getTranslations } from "next-intl/server"

import { ExportButton } from "@/components/property/export/export-button"
import { OwnersFilterBar } from "@/components/property/owners/owners-filter-bar"
import {
  OwnersCards,
  OwnersTable,
  type OwnerSortField,
  type OwnerTableRow,
} from "@/components/property/owners/owners-table"
import { CollectionPage } from "@/components/shared/collection-page"
import { ListViewPanes } from "@/components/shared/list-toolbar"
import { Button } from "@/components/ui/button"
import { Pagination } from "@/components/ui/pagination"
import { resolveLocale } from "@/i18n/locale"
import { hasProductRole, requireProductRole } from "@/lib/auth"
import { formatPercent, displayName } from "@/lib/format"
import { getOrgContext } from "@/lib/org"
import { createServerSupabase } from "@/lib/supabase/server"

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("property.owners")
  return { title: t("title") }
}

type OwnerRow = {
  id: string
  name_en: string
  name_ar: string | null
  phone: string | null
  management_fee_percent: string | number | null
  /** Set once a landlord has redeemed a portal invitation; the office's own
   *  "has this owner signed in yet". 0006 keeps it on the select grant for
   *  exactly this question and off every write grant. */
  portal_user_id: string | null
}

type ShareRow = {
  owner_id: string
  share_percent: string | number
  buildings: { id: string; name_en: string; name_ar: string | null } | null
}

/** How much of a portfolio an owner holds — the count, not the value. */
type Holdings = "" | "none" | "one" | "many"

/**
 * ONE ORDER PER COLUMN THIS TABLE SHOWS (founder item 6). The roster draws the
 * name, whether the landlord can see their own portfolio, what they hold and
 * what the office charges them; the portal column was the one with no order
 * behind it. All four are sorted in the same in-memory pass beside the read —
 * this list is bounded and already fully in hand — so the wider menu costs no
 * extra query. The management fee is money and stays a manager-only EXPORT, but
 * it is a column on this table for everyone who reaches the page, so ordering
 * by it discloses nothing the row does not already print.
 */
type OwnersSort = "name" | "portal" | "buildings" | "fee"

const OWNERS_SORTS: readonly string[] = ["name", "portal", "buildings", "fee"]

/* ── paging ──────────────────────────────────────────────────────────────────
   This list is small, bounded and COUNTED — an office holds a modest roster of
   owners and the whole set is already read in one round trip to group the share
   rows — so it is the one list in the product that can honestly offer numbered
   pages rather than a cursor. Sizes the office actually asks for; never more
   than 100 on one page, past which a table wants virtualising. */
const PAGE_SIZES = [25, 50, 100] as const
const DEFAULT_SIZE = 25

/** A search term, reduced to what may safely ride inside a PostgREST filter. */
const cleanSearch = (raw: string): string =>
  raw
    .replace(/[%_,()"'\\*]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 40)

export default async function OwnersList({
  searchParams,
}: {
  searchParams: Promise<{
    q?: string
    sort?: string
    dir?: string
    building?: string
    holdings?: string
    page?: string
    size?: string
  }>
}) {
  const user = await requireProductRole("property", "staff")
  const [t, locale, org, params] = await Promise.all([
    getTranslations("property.owners"),
    resolveLocale(),
    getOrgContext(),
    searchParams,
  ])

  const search = cleanSearch(params.q ?? "")
  const sort: OwnersSort = OWNERS_SORTS.includes(params.sort ?? "")
    ? (params.sort as OwnersSort)
    : "name"
  const dir = params.dir === "desc" ? "desc" : "asc"
  const buildingFilter = params.building ?? ""
  const holdingsFilter: Holdings =
    params.holdings === "none" || params.holdings === "one" || params.holdings === "many"
      ? params.holdings
      : ""
  const filtered = Boolean(search || buildingFilter || holdingsFilter)
  const size = PAGE_SIZES.includes(Number(params.size) as (typeof PAGE_SIZES)[number])
    ? Number(params.size)
    : DEFAULT_SIZE
  const canWrite = !org?.isReadOnly
  // §2/§8.10: staff hold no export and no delete; a manager gets both.
  const canManage = hasProductRole(user, "property", "manager")

  const supabase = await createServerSupabase()
  // The search narrows the owners read itself — ilike over the columns the
  // office knows an owner by — exactly the way units narrows its own read.
  // The share rows stay unnarrowed: the building menu and the holdings counts
  // describe the office, not the current search.
  let ownersQuery = supabase
    .from("owners")
    .select("id, name_en, name_ar, phone, management_fee_percent, portal_user_id")
    .is("deleted_at", null)
  if (search) {
    ownersQuery = ownersQuery.or(
      `name_en.ilike.%${search}%,name_ar.ilike.%${search}%,phone.ilike.%${search}%,email.ilike.%${search}%`
    )
  }
  const [ownersResult, sharesResult] = await Promise.all([
    ownersQuery,
    supabase
      .from("building_owners")
      .select("owner_id, share_percent, buildings(id, name_en, name_ar)")
      .is("ended_at", null),
  ])

  const owners = (ownersResult.data ?? []) as OwnerRow[]
  const shares = (sharesResult.data ?? []) as unknown as ShareRow[]

  // One pass, grouped in memory: the shares query is a single round trip rather
  // than one per owner (§13, no N+1). The building id rides along so the
  // building filter can narrow on the very rows this column is drawn from.
  const holdings = new Map<string, { id: string; name: string; share: number }[]>()
  for (const share of shares) {
    if (!share.buildings) continue
    const list = holdings.get(share.owner_id) ?? []
    list.push({
      id: share.buildings.id,
      name: displayName(share.buildings.name_en, share.buildings.name_ar, locale),
      share: Number(share.share_percent),
    })
    holdings.set(share.owner_id, list)
  }

  // The filter menu names only buildings the caller's own share rows point at,
  // so it can never disclose a building outside their office.
  const buildingOptions = [
    ...new Map(
      shares
        .filter((s) => s.buildings)
        .map((s) => [
          (s.buildings as NonNullable<ShareRow["buildings"]>).id,
          displayName(
            (s.buildings as NonNullable<ShareRow["buildings"]>).name_en,
            (s.buildings as NonNullable<ShareRow["buildings"]>).name_ar,
            locale
          ),
        ])
    ),
  ]
    .map(([value, label]) => ({ value, label }))
    .sort((a, z) => a.label.localeCompare(z.label, locale))

  // Bounded set, so the narrowing and the sort both run in memory here — on the
  // server, beside the read (§13) — including building-count, which has no
  // column to order by (§12).
  const matched = owners
    .map((owner) => ({ owner, held: holdings.get(owner.id) ?? [] }))
    .filter(({ held }) => {
      if (buildingFilter && !held.some((h) => h.id === buildingFilter)) return false
      if (holdingsFilter === "none") return held.length === 0
      if (holdingsFilter === "one") return held.length === 1
      if (holdingsFilter === "many") return held.length > 1
      return true
    })
    .sort((a, z) => {
      const factor = dir === "desc" ? -1 : 1
      const nameOf = (o: OwnerRow) => displayName(o.name_en, o.name_ar, locale)
      if (sort === "buildings") return (a.held.length - z.held.length) * factor
      if (sort === "fee") {
        return (
          (Number(a.owner.management_fee_percent) -
            Number(z.owner.management_fee_percent)) *
          factor
        )
      }
      if (sort === "portal") {
        // A redeemed invitation is a 1 and nothing is a 0, so descending puts
        // the landlords who can already see their portfolio first. Ties fall
        // back to the name: a block that reshuffles on every render is a list
        // nobody can keep their place in.
        const active = (o: OwnerRow) => (o.portal_user_id ? 1 : 0)
        const byPortal = active(a.owner) - active(z.owner)
        return byPortal !== 0
          ? byPortal * factor
          : nameOf(a.owner).localeCompare(nameOf(z.owner), locale)
      }
      return nameOf(a.owner).localeCompare(nameOf(z.owner)) * factor
    })

  /* The page position. Clamped to a page that exists, so a hand-edited ?page=99
     lands on the last page rather than on an empty table that claims there are
     rows. */
  const total = matched.length
  const pageCount = Math.max(1, Math.ceil(total / size))
  const requested = Number(params.page)
  const page = Number.isInteger(requested) && requested > 1 ? Math.min(requested, pageCount) : 1
  const visible = matched.slice((page - 1) * size, page * size)

  const rows: OwnerTableRow[] = visible.map(({ owner, held }) => ({
    id: owner.id,
    name: displayName(owner.name_en, owner.name_ar, locale),
    phone: owner.phone,
    // Money and percentages are formatted on the SERVER, in the reader's
    // locale, with Western digits (§5/§7) — never in the browser.
    fee: formatPercent(owner.management_fee_percent, locale, 2),
    portalActive: !!owner.portal_user_id,
    held: held.map((h) => ({
      name: h.name,
      share: formatPercent(h.share, locale),
    })),
  }))

  /* ── links ────────────────────────────────────────────────────────────────
     Every pager control is an <a href>, so the whole bar works without
     JavaScript, is middle-clickable and is bookmarkable (§13: a control
     rewrites the query string and the server re-fetches). */
  const baseParams = () => {
    const qs = new URLSearchParams()
    if (search) qs.set("q", search)
    if (buildingFilter) qs.set("building", buildingFilter)
    if (holdingsFilter) qs.set("holdings", holdingsFilter)
    if (sort !== "name") qs.set("sort", sort)
    if (dir === "desc") qs.set("dir", "desc")
    if (size !== DEFAULT_SIZE) qs.set("size", String(size))
    return qs
  }

  const hrefForPage = (next: number) => {
    const qs = baseParams()
    if (next > 1) qs.set("page", String(next))
    const query = qs.toString()
    return query ? `/owners?${query}` : "/owners"
  }

  const sizeHref = (next: number) => {
    const qs = baseParams()
    qs.delete("size")
    if (next !== DEFAULT_SIZE) qs.set("size", String(next))
    // A new page size re-cuts the list, so the old page number means nothing.
    const query = qs.toString()
    return query ? `/owners?${query}` : "/owners"
  }

  const addButton = canWrite ? (
    <Button asChild>
      <Link href="/owners/new">
        <PlusIcon aria-hidden />
        {t("add")}
      </Link>
    </Button>
  ) : undefined

  const clearFiltersButton = (
    <Button asChild variant="outline">
      <Link href="/owners">{t("clearFilters")}</Link>
    </Button>
  )

  const table = (
    <OwnersTable
      rows={rows}
      /* The table puts a caret on the three columns its own union names. An
         order over the portal column simply lights none of them, which is
         honest — folding it back to "name" would draw a caret on a column the
         list is NOT ordered by. */
      sort={sort as OwnerSortField}
      dir={dir}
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
        canManage ? <ExportButton entity="owners" view={{ sort, dir }} /> : undefined
      }
      toolbar={
        <OwnersFilterBar
          buildings={buildingOptions}
          building={buildingFilter}
          holdings={holdingsFilter}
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
            page={page}
            pageCount={pageCount}
            hrefForPage={hrefForPage}
            prevHref={page > 1 ? hrefForPage(page - 1) : null}
            nextHref={page < pageCount ? hrefForPage(page + 1) : null}
            pageSize={{ value: size, options: [...PAGE_SIZES], href: sizeHref }}
          />
        ) : undefined
      }
    >
      {rows.length === 0 ? (
        table
      ) : (
        <ListViewPanes
          listKey="owners"
          table={table}
          cards={<OwnersCards rows={rows} />}
        />
      )}
    </CollectionPage>
  )
}
