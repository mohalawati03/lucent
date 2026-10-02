import type { Metadata } from "next"
import Link from "next/link"
import { getTranslations } from "next-intl/server"
import { PlusIcon } from "lucide-react"

import { BuildingsFilterBar } from "@/components/property/buildings/buildings-filter-bar"
import {
  BuildingsCards,
  BuildingsTable,
  type BuildingSortField,
  type BuildingTableRow,
} from "@/components/property/buildings/buildings-table"
import { CollectionPage } from "@/components/shared/collection-page"
import { ListViewPanes } from "@/components/shared/list-toolbar"
import { ExportButton } from "@/components/property/export/export-button"
import { Button } from "@/components/ui/button"
import { resolveLocale } from "@/i18n/locale"
import { hasProductRole, requireProductRole } from "@/lib/auth"
import { getOrgContext } from "@/lib/org"
import { localiseGovernorate } from "@/lib/onboarding/governorates"
import { LIVE_CONTRACT_STATUSES, occupancyPercent } from "@/lib/format"
import { createServerSupabase } from "@/lib/supabase/server"

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("property.buildings")
  return { title: t("title") }
}

type BuildingRow = {
  id: string
  name_en: string
  name_ar: string | null
  area: string | null
  governorate: string | null
  total_units: number
}

type OwnerLink = {
  building_id: string
  share_percent: number
  is_primary: boolean
  owners: { name_en: string; name_ar: string | null } | null
}

/** Occupancy is a derived figure, so its filter is a state, not a threshold. */
type OccupancyFilter = "" | "vacancy" | "full"

/**
 * ONE ORDER PER COLUMN THIS TABLE SHOWS (founder item 6). The list draws five
 * columns — the building, where it is, how many units, how full, and whose it
 * is — and until now only three of them could be ordered by, which is the
 * inconsistency the founder read across the register. All five are sorted in
 * the same in-memory pass beside the read (this is a bounded set: every
 * building the caller may see is already in hand for the menus and the
 * denominator), so widening the menu costs no extra query.
 */
type BuildingSort = "name" | "location" | "owner" | "units" | "occupancy"

const BUILDING_SORTS: readonly string[] = [
  "name",
  "location",
  "owner",
  "units",
  "occupancy",
]

/** "North Batinah", "north batinah" and "northBatinah" are one governorate. */
const fold = (value: string) => value.replace(/\s+/g, "").toLowerCase()

export default async function BuildingsPage({
  searchParams,
}: {
  searchParams: Promise<{
    q?: string
    sort?: string
    dir?: string
    governorate?: string
    area?: string
    occupancy?: string
  }>
}) {
  const user = await requireProductRole("property", "staff")
  const [org, locale, params] = await Promise.all([
    getOrgContext(),
    resolveLocale(),
    searchParams,
  ])
  const t = await getTranslations("property.buildings")
  const tGov = await getTranslations("property.onboarding")

  /* ── what the URL is asking for ───────────────────────────────────────────
     The params this list has always read — sort, dir, governorate, area,
     occupancy — plus `q`, the search every list now carries. Every one is
     validated against what the server can actually answer, so a hand-edited
     param can only ever produce the default view. */
  const sort: BuildingSort = BUILDING_SORTS.includes(params.sort ?? "")
    ? (params.sort as BuildingSort)
    : "name"
  const dir = params.dir === "desc" ? "desc" : "asc"
  const governorateFilter = params.governorate ?? ""
  const areaFilter = params.area ?? ""
  const occupancyFilter: OccupancyFilter =
    params.occupancy === "vacancy" || params.occupancy === "full" ? params.occupancy : ""
  // The search term, capped the way every list caps one. It narrows in the
  // same in-memory pass as the other filters below: this is a bounded read
  // (every building is already here for the menus and the denominator), so a
  // second trip to the database would buy nothing.
  const search = (params.q ?? "").trim().slice(0, 40)
  const needle = search.toLowerCase()
  const filtered = Boolean(search || governorateFilter || areaFilter || occupancyFilter)

  const canWrite = !org?.isReadOnly
  // §2/§8.10: staff hold no export; a manager exports the current sorted view.
  const canExport = hasProductRole(user, "property", "manager")
  const pick = (en: string, ar: string | null) => (locale === "ar" ? ar || en : en)

  const supabase = await createServerSupabase()
  // Occupancy follows the one canonical rule (LIVE_CONTRACT_STATUSES, lib/format):
  // occupied = holds a live contract. The trigger-maintained vacant_units counter
  // tracks the status column, which is workflow, not occupancy — so the occupied
  // set is read from contracts here, the same fact the dashboard KPI, floor plan
  // and both exportable reports use, and the surfaces can never disagree.
  const [buildingsRes, ownersRes, contractsRes] = await Promise.all([
    supabase
      .from("buildings")
      .select("id, name_en, name_ar, area, governorate, total_units")
      .is("deleted_at", null)
      // 0063: a property listed on its own is a sale site, found from its
      // listing — not a building in the rental book.
      .neq("kind", "standalone"),
    supabase
      .from("building_owners")
      .select("building_id, share_percent, is_primary, owners(name_en, name_ar)")
      .is("ended_at", null),
    supabase
      .from("contracts")
      .select("unit_id, units!inner(building_id)")
      .in("status", [...LIVE_CONTRACT_STATUSES])
      .is("deleted_at", null)
      .is("units.deleted_at", null),
  ])

  if (buildingsRes.error) console.error("[buildings:list]", buildingsRes.error.message)
  if (contractsRes.error) console.error("[buildings:occupancy]", contractsRes.error.message)

  const buildings = (buildingsRes.data ?? []) as BuildingRow[]
  const ownerLinks = (ownersRes.data ?? []) as unknown as OwnerLink[]
  const liveContracts = (contractsRes.data ?? []) as unknown as {
    unit_id: string
    units: { building_id: string } | null
  }[]

  // Distinct occupied units per building (a unit with two live contracts still
  // counts once). One pass, no per-row query (§13).
  const occupiedByBuilding = new Map<string, Set<string>>()
  for (const c of liveContracts) {
    const buildingId = c.units?.building_id
    if (!buildingId) continue
    const set = occupiedByBuilding.get(buildingId) ?? new Set<string>()
    set.add(c.unit_id)
    occupiedByBuilding.set(buildingId, set)
  }

  // Group active owners per building, primary first. One pass, no per-row query.
  const ownersByBuilding = new Map<string, OwnerLink[]>()
  for (const link of ownerLinks) {
    const list = ownersByBuilding.get(link.building_id) ?? []
    list.push(link)
    ownersByBuilding.set(link.building_id, list)
  }

  // The filter menus are built from the buildings this caller actually read, so
  // the bar can never offer a governorate or an area outside their own office.
  // Governorates fold to one key per place (the column is free text) and carry
  // the reader's own label; areas are shown exactly as the office typed them.
  const governorateOptions = [
    ...new Map(
      buildings
        .filter((b) => b.governorate?.trim())
        .map((b) => [
          fold(b.governorate as string),
          localiseGovernorate(b.governorate, tGov) ?? (b.governorate as string),
        ])
    ),
  ]
    .map(([value, label]) => ({ value, label }))
    .sort((a, z) => a.label.localeCompare(z.label, locale))

  const areaOptions = [
    ...new Set(
      buildings
        .map((b) => b.area?.trim())
        .filter((area): area is string => Boolean(area))
    ),
  ]
    .map((area) => ({ value: area, label: area }))
    .sort((a, z) => a.label.localeCompare(z.label, locale))

  // Bounded set (an office holds a handful of buildings), so every figure with
  // no column to order by — occupancy, the location line, the primary owner —
  // is narrowed and sorted in memory here, on the server beside the read and
  // never in the browser (§13). The PREDICATE is byte-for-byte the one this
  // page shipped, so every filter returns exactly the rows it returned before;
  // the comparator gained the two orders the table's other two columns had been
  // missing (founder item 6).
  const narrowed = buildings
    .map((b) => {
      const occupied = occupiedByBuilding.get(b.id)?.size ?? 0
      /* The two columns that are not on the building row — where it is, and
         whose it is — are derived ONCE here, so the order and the printed cell
         are the same string and can never disagree. */
      const owners = ownersByBuilding.get(b.id) ?? []
      const primary = owners.find((o) => o.is_primary) ?? owners[0]
      return {
        ...b,
        occupancy: occupancyPercent(b.total_units, b.total_units - occupied),
        location: [b.area, localiseGovernorate(b.governorate, tGov)]
          .filter(Boolean)
          .join(" · "),
        ownerName: primary
          ? pick(primary.owners?.name_en ?? "", primary.owners?.name_ar ?? null)
          : null,
        ownerExtra: owners.length - (primary ? 1 : 0),
      }
    })
    .filter((b) => {
      // Case-folded contains over what a person actually types from memory:
      // the building's two names and its area.
      if (
        needle &&
        !`${b.name_en} ${b.name_ar ?? ""} ${b.area ?? ""}`.toLowerCase().includes(needle)
      ) {
        return false
      }
      if (governorateFilter && fold(b.governorate ?? "") !== governorateFilter) return false
      if (areaFilter && (b.area?.trim() ?? "") !== areaFilter) return false
      // A building with no units has no occupancy to speak of (it prints an en
      // dash), so it answers neither state rather than being quietly counted
      // as full.
      if (occupancyFilter === "vacancy") return b.total_units > 0 && b.occupancy < 100
      if (occupancyFilter === "full") return b.total_units > 0 && b.occupancy === 100
      return true
    })
    .sort((a, z) => {
      const factor = dir === "desc" ? -1 : 1
      if (sort === "units") return (a.total_units - z.total_units) * factor
      if (sort === "occupancy") return (a.occupancy - z.occupancy) * factor
      // Both of the text orders fall back to the building's own name when they
      // tie: an office in one area is one block of rows, and inside that block
      // the alphabet is the only order a reader can keep their place in.
      const byName = () =>
        pick(a.name_en, a.name_ar).localeCompare(pick(z.name_en, z.name_ar))
      if (sort === "location") {
        const byLocation = a.location.localeCompare(z.location, locale)
        return byLocation !== 0 ? byLocation * factor : byName()
      }
      if (sort === "owner") {
        // A building with nobody on file sorts to the END in either direction:
        // a blank cell leading the list is not an answer to "whose is it".
        if (!a.ownerName || !z.ownerName) return a.ownerName ? -1 : z.ownerName ? 1 : 0
        const byOwner = a.ownerName.localeCompare(z.ownerName, locale)
        return byOwner !== 0 ? byOwner * factor : byName()
      }
      return pick(a.name_en, a.name_ar).localeCompare(pick(z.name_en, z.name_ar)) * factor
    })

  /** The table's own row shape: everything joined, localised and counted on the
   *  server, so the client component renders and never derives. */
  const rows: BuildingTableRow[] = narrowed.map((b) => ({
    id: b.id,
    name: pick(b.name_en, b.name_ar),
    location: b.location || "–",
    totalUnits: b.total_units,
    // No units, no occupancy: the figure the whole page turns on is never
    // invented for a building that cannot have one.
    occupancy: b.total_units > 0 ? b.occupancy : null,
    ownerName: b.ownerName,
    ownerExtra: b.ownerExtra,
  }))

  const addButton = canWrite ? (
    <Button asChild>
      <Link href="/buildings/new">
        <PlusIcon aria-hidden />
        {t("add")}
      </Link>
    </Button>
  ) : undefined

  const clearFiltersButton = (
    <Button asChild variant="outline">
      <Link href="/buildings">{t("clearFilters")}</Link>
    </Button>
  )

  const table = (
    <BuildingsTable
      rows={rows}
      locale={locale}
      /* The table puts a caret on the three columns its own union names. An
         order over location or owner simply lights none of them, which is
         honest — folding it back to "name" would draw a caret on a column the
         list is NOT ordered by. */
      sort={sort as BuildingSortField}
      dir={dir}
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
        canExport ? <ExportButton entity="buildings" view={{ sort, dir }} /> : undefined
      }
      toolbar={
        <BuildingsFilterBar
          governorates={governorateOptions}
          areas={areaOptions}
          governorate={governorateFilter}
          area={areaFilter}
          q={search}
          occupancy={occupancyFilter}
          sort={sort}
          dir={dir}
          // Nothing is paged here, so the denominator that carries information
          // is the office's whole portfolio: "Showing 5 of 6" says the filter
          // is doing something, where "6 of 6" would say nothing at all.
          shown={rows.length}
          total={buildings.length}
        />
      }
      /* No pager: this is a bounded read with no cursor and no page size — every
         building the caller may see is already on screen, and the count in the
         bar says so. A control that never pages is one nobody trusts. */
    >
      {rows.length === 0 ? (
        table
      ) : (
        <ListViewPanes
          listKey="buildings"
          table={table}
          cards={<BuildingsCards rows={rows} locale={locale} />}
        />
      )}
    </CollectionPage>
  )
}
