import type { Metadata } from "next"
import Link from "next/link"
import { notFound } from "next/navigation"
import { getTranslations } from "next-intl/server"
import {
  BanknoteIcon,
  PencilIcon,
  PlusIcon,
  ReceiptTextIcon,
  WrenchIcon,
} from "lucide-react"

import { BuildingCover } from "@/components/property/buildings/detail/building-cover"
import { DeleteBuilding } from "@/components/property/buildings/delete-building"
import { DocumentsCard } from "@/components/property/documents/documents-card"
import { FloorPlan, type FloorPlanView } from "@/components/property/buildings/floor-plan/floor-plan"
import { loadFloorPlanUnits } from "@/components/property/buildings/floor-plan/floor-plan-data"
import { UnitsTable, type UnitTableRow } from "@/components/property/units/units-table"
import { AvailabilityGrid } from "@/components/sales/availability-grid"
import { loadGrid } from "@/components/sales/grid-actions"
import { Badge } from "@/components/ui/badge"
import { isIncomeSource } from "@/lib/units"
import { Button } from "@/components/ui/button"
import { DropdownMenuItem, DropdownMenuSeparator } from "@/components/ui/dropdown"
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table"
import { EmptyState } from "@/components/shared/empty-state"
import {
  RecordCard,
  RecordCardHeader,
  RecordPage,
  RecordPanel,
  RecordTabs,
  type RecordFact,
  type RecordStat,
  type RecordTab,
} from "@/components/shared/record-page"
import { resolveLocale } from "@/i18n/locale"
import { hasProductRole, requireProductRole } from "@/lib/auth"
import { getOrgContext } from "@/lib/org"
import { localiseGovernorate } from "@/lib/onboarding/governorates"
import { displayName, formatDate, formatMoney, formatPercent, occupancyPercent } from "@/lib/format"
import { createServerSupabase } from "@/lib/supabase/server"
import type { UnitStatus } from "@/components/property/units/schema"

type Params = { params: Promise<{ id: string }> }
type PageProps = Params & {
  searchParams: Promise<{ tab?: string; view?: string; floor?: string }>
}

type Building = {
  id: string
  name_en: string
  name_ar: string | null
  address_en: string | null
  address_ar: string | null
  area: string | null
  governorate: string | null
  year_built: number | null
  total_units: number
  vacant_units: number
  /** 0044: the office sells units here, so the availability grid applies. */
  sale_enabled: boolean
}

type OwnerShare = {
  share_percent: number
  is_primary: boolean
  owners: { id: string; name_en: string; name_ar: string | null } | null
}

type DocumentRow = {
  id: string
  entity_type: string
  file_name: string
  file_size: number | null
  mime_type: string | null
  category: string
  uploaded_at: string
  visible_to_tenant: boolean
  visible_to_owner: boolean
  uploader: { name: string | null; avatar_url: string | null } | null
}

type UnitRow = {
  id: string
  unit_number: string
  floor: number | null
  type: UnitTableRow["type"]
  bedrooms: number | null
  bathrooms: number | null
  area_sqm: number | null
  status: UnitStatus
  market_rent_baisa: number
}

/** The record's sections (§6.2, §9). Overview is the default and stays out of
 *  the URL, so `/buildings/{id}` is still the page it always was. */
const TABS = ["overview", "units", "tenants", "availability", "documents"] as const
type Tab = (typeof TABS)[number]

const loadBuilding = async (id: string) => {
  const supabase = await createServerSupabase()
  const { data } = await supabase
    .from("buildings")
    .select(
      "id, name_en, name_ar, address_en, address_ar, area, governorate, year_built, total_units, vacant_units, sale_enabled"
    )
    .eq("id", id)
    .is("deleted_at", null)
    .maybeSingle()
  return { supabase, building: (data as Building | null) ?? null }
}

export async function generateMetadata({ params }: Params): Promise<Metadata> {
  const { id } = await params
  const locale = await resolveLocale()
  const { building } = await loadBuilding(id)
  if (!building) return {}
  /* displayName falls back BOTH directions (tenants/owners already use it):
     a building imported with only an Arabic name must not leave an empty %s
     in the tab title under an English locale. */
  return { title: displayName(building.name_en, building.name_ar, locale) }
}

/**
 * THE BUILDING — the most polished page in the app (§9), and the one a client
 * is shown across a desk.
 *
 *   the cover · the identity card · the sections · four figures · the content
 *
 * ── what changed, and what did not ──────────────────────────────────────────
 * NOT ONE QUERY, ACTION OR PERMISSION MOVED. The same four reads run in the
 * same Promise.all, the floor plan's payments state is still fetched for a
 * manager alone, and the same four things the office can do to a building —
 * edit it, add a unit, record an expense against it, delete it — are all still
 * here, redistributed between the header's primary action and its menu (§6.2).
 * The page's five bands became four sections, and the sections are URL
 * parameters, so every one of them is a link a person can send to a colleague.
 *
 * ── the sections the brief names that are NOT here ──────────────────────────
 * §9 asks for Payments, Expenses and Maintenance beside these four. This
 * building's page holds no payment, expense or maintenance row today and
 * fetching them would be three new queries against three financial surfaces —
 * exactly what this pass is not allowed to add. An empty room with a tab on it
 * is worse than no room, so instead the Overview carries a REGISTERS card that
 * opens each of those three lists already narrowed to this building (`?building=`
 * is a filter all three pages have shipped for months), each behind the role
 * that guards the list itself: expenses are manager+, payments and maintenance
 * are staff-visible.
 */
export default async function BuildingDetailPage({ params, searchParams }: PageProps) {
  const { id } = await params
  const { tab: tabParam, view: viewParam, floor: floorParam } = await searchParams
  const user = await requireProductRole("property", "staff")
  const [org, locale] = await Promise.all([getOrgContext(), resolveLocale()])
  const t = await getTranslations("property.buildings")
  const tUnitType = await getTranslations("property.units.type")
  const tGov = await getTranslations("property.onboarding")

  const { supabase, building } = await loadBuilding(id)
  if (!building) notFound()

  const pick = (en: string, ar: string | null) => (locale === "ar" ? ar || en : en)
  const canWrite = !org?.isReadOnly
  const canManage = canWrite && hasProductRole(user, "property", "manager")
  // Seeing the Payments floor-plan view is a read, not a write, so it is gated on
  // role alone. A read-only org (§11: "data fully visible, nothing editable") must
  // not lose a view its manager could see the day before it went past due.
  const canSeePayments = hasProductRole(user, "property", "manager")

  const [internalRes, ownersRes, unitsRes, docsRes] = await Promise.all([
    // Staff-gated view: municipality/plot numbers and notes are withheld from the
    // base table and returned only here, for office staff, never a portal.
    supabase
      .from("buildings_internal")
      .select("municipality_number, plot_number, notes")
      .eq("id", id)
      .maybeSingle(),
    supabase
      .from("building_owners")
      .select("share_percent, is_primary, owners(id, name_en, name_ar)")
      .eq("building_id", id)
      .is("ended_at", null)
      .order("is_primary", { ascending: false })
      .order("share_percent", { ascending: false }),
    supabase
      .from("units")
      .select(
        "id, unit_number, floor, type, bedrooms, bathrooms, area_sqm, status, market_rent_baisa"
      )
      .eq("building_id", id)
      .is("deleted_at", null)
      .order("floor", { ascending: true, nullsFirst: true })
      .order("unit_number", { ascending: true }),
    supabase
      .from("documents")
      .select(
        "id, entity_type, file_name, file_size, mime_type, category, uploaded_at, visible_to_tenant, visible_to_owner, uploader:uploaded_by(name, avatar_url)"
      )
      .eq("entity_type", "building")
      .eq("entity_id", id)
      .is("deleted_at", null)
      .order("uploaded_at", { ascending: false }),
  ])

  const internal = internalRes.data as {
    municipality_number: string | null
    plot_number: string | null
    notes: string | null
  } | null
  const owners = (ownersRes.data ?? []) as unknown as OwnerShare[]
  const units = (unitsRes.data ?? []) as UnitRow[]
  const documents = (docsRes.data ?? []) as unknown as DocumentRow[]

  // The floor plan (§8.4.1). The Payments view is a financial surface, so its
  // state is fetched only for a manager (canSeePayments) and never loaded for,
  // nor shipped to, a staff viewer (§2, 0011). The same read yields the
  // tenant-name map the units table and the Tenants section below reuse, so no
  // second contracts query is issued.
  const { units: planUnits, tenantNames } = await loadFloorPlanUnits(
    supabase,
    units,
    canSeePayments,
    locale
  )
  // 0056: a billboard, a parking space or an antenna earns money but is not a
  // unit on a floor. The plan shows the building's homes and shops; the income
  // sources get their own list, with whoever is renting each one.
  const unitType = new Map(units.map((u) => [u.id, u.type as string]))
  const floorPlanUnits = planUnits.filter((u) => !isIncomeSource(unitType.get(u.id)))
  const incomeUnits = planUnits.filter((u) => isIncomeSource(unitType.get(u.id)))

  const view: FloorPlanView = viewParam === "payments" && canSeePayments ? "payments" : "occupancy"
  const activeFloorRaw = floorParam != null ? Number(floorParam) : NaN
  const activeFloor = Number.isInteger(activeFloorRaw) ? activeFloorRaw : null
  const requested: Tab = (TABS as readonly string[]).includes(tabParam ?? "")
    ? (tabParam as Tab)
    : "overview"
  // The availability grid is a sales view (0059): it exists only for a building
  // the office sells units in, and its read runs only when it is open.
  const tab: Tab = requested === "availability" && !building.sale_enabled ? "overview" : requested
  const gridSnapshot = tab === "availability" ? await loadGrid(id, "office") : null

  const allUnitRows: UnitTableRow[] = units.map((u) => ({
    ...u,
    tenantName: tenantNames.get(u.id) ?? null,
  }))
  // The floor number on the plan filters this list to that floor.
  const unitRows =
    activeFloor === null ? allUnitRows : allUnitRows.filter((u) => u.floor === activeFloor)

  // Everyone living in the building right now, straight off the floor plan's own
  // rows — the live contract per unit, which is the read that already ran.
  const tenantRows = floorPlanUnits.filter((u) => u.tenantName !== null)

  const address = pick(building.address_en ?? "", building.address_ar ?? "")
  const occupancy = occupancyPercent(building.total_units, building.vacant_units)
  const occupied = Math.max(0, building.total_units - building.vacant_units)

  /** Sections keep the plan's own state — the view it is in and the floor it has
   *  picked — so switching to Units and back does not reset the reader's place. */
  const tabHref = (key: Tab, opts: { floor?: number | null } = {}) => {
    const floor = "floor" in opts ? (opts.floor ?? null) : activeFloor
    const qs = new URLSearchParams()
    if (key !== "overview") qs.set("tab", key)
    if (view === "payments") qs.set("view", "payments")
    if (floor !== null) qs.set("floor", String(floor))
    const query = qs.toString()
    return `/buildings/${id}${query ? `?${query}` : ""}`
  }

  const tabs: RecordTab[] = [
    { key: "overview", label: t("tabs.overview"), href: tabHref("overview"), current: tab === "overview" },
    {
      key: "units",
      label: t("tabs.units"),
      href: tabHref("units"),
      current: tab === "units",
      count: allUnitRows.length,
    },
    {
      key: "tenants",
      label: t("tabs.tenants"),
      href: tabHref("tenants"),
      current: tab === "tenants",
      count: tenantRows.length,
    },
    ...(building.sale_enabled
      ? [
          {
            key: "availability",
            label: t("tabs.availability"),
            href: tabHref("availability"),
            current: tab === "availability",
          },
        ]
      : []),
    {
      key: "documents",
      label: t("tabs.documents"),
      href: tabHref("documents"),
      current: tab === "documents",
      count: documents.length,
    },
  ]

  const facts: RecordFact[] = [
    { label: t("area"), value: building.area || "–" },
    { label: t("governorate"), value: localiseGovernorate(building.governorate, tGov) || "–" },
    { label: t("yearBuilt"), value: building.year_built ? String(building.year_built) : "–" },
    { label: t("plotNumber"), value: internal?.plot_number || "–" },
    { label: t("municipalityNumber"), value: internal?.municipality_number || "–" },
    { label: t("ownersTitle"), value: owners.length > 0 ? String(owners.length) : "–" },
  ]

  // Four figures, and not one of them coloured: a building with vacancies is not
  // a building with a problem (§6, only problems get colour).
  const stats: RecordStat[] = [
    { label: t("stats.units"), value: building.total_units },
    { label: t("stats.occupied"), value: occupied },
    { label: t("stats.vacant"), value: building.vacant_units },
    {
      label: t("stats.occupancy"),
      value: building.total_units > 0 ? `${occupancy}%` : "–",
      hint: building.total_units > 0 ? t("stats.occupancyHint", { n: occupied, of: building.total_units }) : undefined,
    },
  ]

  const addUnit = canWrite ? (
    <Button asChild size="sm">
      <Link href={`/units/new?building=${id}`}>
        <PlusIcon aria-hidden />
        {t("addUnit")}
      </Link>
    </Button>
  ) : undefined

  return (
    <RecordPage
      back={{ href: "/buildings", label: t("back") }}
      cover={<BuildingCover />}
      title={pick(building.name_en, building.name_ar)}
      description={address || undefined}
      facts={facts}
      stats={stats}
      tabs={<RecordTabs label={t("sections")} tabs={tabs} />}
      actions={
        canWrite ? (
          <Button asChild variant="outline">
            <Link href={`/buildings/${id}/edit`}>
              <PencilIcon aria-hidden />
              {t("edit")}
            </Link>
          </Button>
        ) : undefined
      }
      menu={
        canWrite ? (
          <>
            <DropdownMenuItem asChild icon={<PlusIcon aria-hidden />}>
              <Link href={`/units/new?building=${id}`}>{t("addUnit")}</Link>
            </DropdownMenuItem>
            {/* Record an expense against this building (§8.6). Manager+,
                mirroring the manager-only expenses surface (0006, §2). */}
            {canManage && (
              <DropdownMenuItem asChild icon={<ReceiptTextIcon aria-hidden />}>
                <Link href={`/expenses/new?building=${id}`}>{t("addExpense")}</Link>
              </DropdownMenuItem>
            )}
            {canManage && (
              <>
                <DropdownMenuSeparator />
                <DeleteBuilding id={id} redirectTo="/buildings" asMenuItem />
              </>
            )}
          </>
        ) : undefined
      }
    >
      {/* ── OVERVIEW ─────────────────────────────────────────────────────── */}
      <RecordPanel active={tab === "overview"}>
        {floorPlanUnits.length > 0 && (
          <FloorPlan
            buildingId={id}
            units={floorPlanUnits}
            locale={locale}
            view={view}
            canSeePayments={canSeePayments}
            activeFloor={activeFloor}
          />
        )}

        {incomeUnits.length > 0 && (
          <RecordCard as="section">
            <RecordCardHeader title={t("incomeTitle")} description={t("incomeBody")} />
            <ul className="flex flex-col">
              {incomeUnits.map((u) => (
                <li
                  key={u.id}
                  className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 gap-y-1 border-t border-hairline py-3 text-sm first:border-0 first:pt-0 last:pb-0 sm:grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)_auto]"
                >
                  <Link
                    href={`/units/${u.id}`}
                    className="truncate font-medium text-brand-ink hover:underline"
                  >
                    {tUnitType(unitType.get(u.id) ?? "billboard")}
                    {" · "}
                    <span className="numeric">{u.unit_number}</span>
                  </Link>
                  <span className="order-3 col-span-2 truncate text-muted-foreground sm:order-none sm:col-span-1">
                    {u.tenantName ?? t("incomeUnlet")}
                  </span>
                  <span className="numeric text-end font-medium">
                    {u.rentBaisa != null ? t("incomePerMonth", { amount: formatMoney(u.rentBaisa, locale) }) : "–"}
                  </span>
                </li>
              ))}
            </ul>
          </RecordCard>
        )}

        <div className="grid items-start gap-3 lg:grid-cols-2">
          <RecordCard as="section">
            <RecordCardHeader title={t("ownersTitle")} />
            {owners.length === 0 ? (
              <p className="text-sm text-muted-foreground">{t("ownersNone")}</p>
            ) : (
              <ul className="flex flex-col">
                {owners.map((o, i) => (
                  <li
                    key={o.owners?.id ?? i}
                    className="flex flex-wrap items-center justify-between gap-2 border-t border-hairline py-3 text-sm first:border-0 first:pt-0 last:pb-0"
                  >
                    <span className="flex min-w-0 items-center gap-2">
                      {o.owners ? (
                        <Link
                          href={`/owners/${o.owners.id}`}
                          className="truncate font-medium text-brand-ink hover:underline"
                        >
                          {pick(o.owners.name_en, o.owners.name_ar)}
                        </Link>
                      ) : (
                        <span className="truncate">–</span>
                      )}
                      {o.is_primary && <Badge variant="outline">{t("primary")}</Badge>}
                    </span>
                    <span className="numeric font-medium">
                      {formatPercent(o.share_percent, locale, 3)}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </RecordCard>

          {/* The three registers this building's money and work live in, each
              already narrowed to it. No new query, no new route: `?building=`
              is a filter all three lists have always had. */}
          <RecordCard as="section">
            <RecordCardHeader title={t("registersTitle")} description={t("registersBody")} />
            <div className="flex flex-wrap gap-2">
              <Button asChild variant="outline" size="sm">
                <Link href={`/payments?building=${id}`}>
                  <BanknoteIcon aria-hidden />
                  {t("registerPayments")}
                </Link>
              </Button>
              {/* Manager+, because the expenses register itself is (0006, §2). */}
              {hasProductRole(user, "property", "manager") && (
                <Button asChild variant="outline" size="sm">
                  <Link href={`/expenses?building=${id}`}>
                    <ReceiptTextIcon aria-hidden />
                    {t("registerExpenses")}
                  </Link>
                </Button>
              )}
              <Button asChild variant="outline" size="sm">
                <Link href={`/maintenance?building=${id}`}>
                  <WrenchIcon aria-hidden />
                  {t("registerMaintenance")}
                </Link>
              </Button>
            </div>
          </RecordCard>
        </div>

        {internal?.notes && (
          <RecordCard as="section">
            <RecordCardHeader title={t("notes")} />
            <p className="max-w-prose text-sm whitespace-pre-line text-muted-foreground">
              {internal.notes}
            </p>
          </RecordCard>
        )}
      </RecordPanel>

      {/* ── UNITS ────────────────────────────────────────────────────────── */}
      <RecordPanel active={tab === "units"} id="units">
        {(activeFloor !== null || addUnit) && (
          <div className="no-print flex flex-wrap items-center justify-between gap-2">
            {/* The floor the plan picked, and the way back to every unit. */}
            {activeFloor !== null ? (
              <Link
                href={tabHref("units", { floor: null })}
                className="text-2xs text-brand-ink hover:underline"
              >
                {t("floorPlan.clearFloor")}
              </Link>
            ) : (
              <span />
            )}
            {addUnit}
          </div>
        )}
        {unitRows.length === 0 ? (
          <EmptyState title={t("unitsEmptyTitle")} body={t("unitsEmptyBody")} action={addUnit} />
        ) : (
          <UnitsTable rows={unitRows} locale={locale} />
        )}
      </RecordPanel>

      {/* ── TENANTS ──────────────────────────────────────────────────────── */}
      <RecordPanel active={tab === "tenants"}>
        {tenantRows.length === 0 ? (
          <EmptyState title={t("tenantsEmptyTitle")} body={t("tenantsEmptyBody")} />
        ) : (
          <Table label={t("tabs.tenants")} minWidth="40rem" surface="plane">
            <TableHeader>
              <TableRow interactive={false}>
                <TableHead>{t("tenantColumns.tenant")}</TableHead>
                <TableHead>{t("tenantColumns.unit")}</TableHead>
                <TableHead money>{t("tenantColumns.rent")}</TableHead>
                <TableHead>{t("tenantColumns.until")}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {tenantRows.map((u) => (
                <TableRow key={u.id}>
                  <TableCell className="font-medium">{u.tenantName}</TableCell>
                  <TableCell numeric>
                    <Link
                      href={`/units/${u.id}`}
                      className="text-brand-ink hover:underline"
                    >
                      {u.unit_number}
                    </Link>
                  </TableCell>
                  <TableCell money>
                    {u.rentBaisa != null ? formatMoney(u.rentBaisa, locale) : "–"}
                  </TableCell>
                  <TableCell numeric muted={!u.contractEndDate}>
                    {u.contractEndDate ? formatDate(u.contractEndDate, locale) : "–"}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </RecordPanel>

      {/* ── AVAILABILITY (0059) ──────────────────────────────────────────── */}
      {building.sale_enabled && (
        <RecordPanel active={tab === "availability"}>
          <div className="flex flex-col gap-3">
            <p className="text-sm text-muted-foreground">{t("availabilityHint")}</p>
            {gridSnapshot ? (
              <AvailabilityGrid buildingId={id} side="office" initial={gridSnapshot} canEdit={canWrite} locale={locale} />
            ) : (
              tab === "availability" && <p className="text-sm text-muted-foreground">{t("availabilityFailed")}</p>
            )}
          </div>
        </RecordPanel>
      )}

      {/* ── DOCUMENTS ────────────────────────────────────────────────────── */}
      <RecordPanel active={tab === "documents"}>
        {/* Building documents: upload, download through the signed-URL hop
            (§15), and manager-only share/delete mirroring 0006. */}
        <DocumentsCard
          entityType="building"
          entityId={id}
          documents={documents.map((d) => ({
            id: d.id,
            entityType: d.entity_type,
            fileName: d.file_name,
            fileSize: d.file_size,
            mimeType: d.mime_type,
            category: d.category,
            uploadedAtLabel: formatDate(d.uploaded_at, locale),
            uploader: d.uploader?.name ?? null,
            uploaderAvatarUrl: d.uploader?.avatar_url ?? null,
            visibleToTenant: d.visible_to_tenant,
            visibleToOwner: d.visible_to_owner,
          }))}
          canUpload={canWrite}
          canManage={canManage}
        />
      </RecordPanel>
    </RecordPage>
  )
}
