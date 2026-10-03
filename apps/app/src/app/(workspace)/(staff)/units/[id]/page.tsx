import type { Metadata } from "next"
import Link from "next/link"
import { notFound } from "next/navigation"
import { getTranslations } from "next-intl/server"
import { BanknoteIcon, PencilIcon, ReceiptTextIcon, WrenchIcon } from "lucide-react"

import { ArchiveUnit, ArchiveUnitDialog } from "@/components/property/units/archive-unit"
import { DeleteUnit } from "@/components/property/units/delete-unit"
import { DocumentsCard } from "@/components/property/documents/documents-card"
import { PrintButton } from "@/components/property/units/print-button"
import { UnitUtilityBills } from "@/components/property/utilities/unit-utility-bills"
import { UnitMaintenanceSection } from "@/components/property/maintenance/unit-maintenance-section"
import { UnitStatusBadge } from "@/components/property/units/unit-status-badge"
import { UnitSalesSection } from "@/components/property/sales/unit-sales-section"
import { UnitOwnerDialog } from "@/components/property/units/unit-owner"
import { Badge } from "@/components/ui/badge"
import { StatusChip } from "@/components/ui/status-chip"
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
import { daysSince, daysUntil, formatDate, formatMoney } from "@/lib/format"
import { annualRentFromMonthly } from "@/lib/sales/pricing"
import { loadColleagues } from "@/lib/sales/colleagues"
import { loadUnitSales } from "@/lib/sales/data"
import { createServerSupabase } from "@/lib/supabase/server"
import type { UnitStatus, UnitType } from "@/components/property/units/schema"
import { isIncomeSource } from "@/lib/units"

type Params = { params: Promise<{ id: string }> }
type PageProps = Params & { searchParams: Promise<{ tab?: string }> }

type Unit = {
  id: string
  building_id: string
  unit_number: string
  floor: number | null
  type: UnitType
  bedrooms: number | null
  bathrooms: number | null
  area_sqm: number | null
  furnished: boolean
  status: UnitStatus
  market_rent_baisa: number
  vacant_since: string | null
  archived_at: string | null
  /** 0064: why the office archived it, or which automatic rule did */
  archive_reason: string | null
  archived_by_rule: string | null
  permit_number: string | null
  permit_expiry_date: string | null
}

/** 0064's unit_archive_outlook: when a sold unit will archive itself, and why. */
type ArchiveOutlook = { auto_archive_on: string | null; auto_archive_rule: string | null }

type Contract = {
  id: string
  contract_number: string
  start_date: string
  end_date: string
  rent_baisa: number
  deposit_baisa: number
  deposit_returned_baisa: number
  payment_frequency: string
  status: string
  tenants: { id: string; name_en: string; name_ar: string | null; phone: string | null } | null
}

type RentCharge = {
  id: string
  due_date: string
  amount_baisa: number
  amount_paid_baisa: number
  status: string
}

type Payment = {
  id: string
  amount_baisa: number
  method: string
  received_at: string
  receipt_number: string
}

type Cheque = {
  id: string
  cheque_number: string
  amount_baisa: number
  due_date: string
  status: string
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

const CHEQUE_TONE: Record<string, "cleared" | "pending" | "bounced" | "overdue" | "outline"> = {
  pending: "pending",
  deposited: "pending",
  cleared: "cleared",
  bounced: "bounced",
  replaced: "outline",
  returned: "overdue",
  cancelled: "outline",
}

const RENT_TONE: Record<string, "cleared" | "pending" | "overdue" | "outline"> = {
  upcoming: "outline",
  due: "pending",
  partially_paid: "pending",
  paid: "cleared",
  overdue: "overdue",
  waived: "outline",
}

/** The unit's sections. `money` exists only for a manager (§2), so the strip a
 *  staff member sees is five tabs, not six with one that refuses to open. */
const ALL_TABS = ["overview", "sale", "money", "history", "documents", "utilities", "maintenance"] as const
type Tab = (typeof ALL_TABS)[number]

const loadUnit = async (id: string) => {
  const supabase = await createServerSupabase()
  const { data } = await supabase
    .from("units")
    .select(
      "id, building_id, unit_number, floor, type, bedrooms, bathrooms, area_sqm, furnished, status, market_rent_baisa, vacant_since, archived_at, archive_reason, archived_by_rule, permit_number, permit_expiry_date"
    )
    .eq("id", id)
    .is("deleted_at", null)
    .maybeSingle()
  return { supabase, unit: (data as Unit | null) ?? null }
}

export async function generateMetadata({ params }: Params): Promise<Metadata> {
  const { id } = await params
  const { unit } = await loadUnit(id)
  return unit ? { title: unit.unit_number } : {}
}

export default async function UnitDetailPage({ params, searchParams }: PageProps) {
  const { id } = await params
  const { tab: tabParam } = await searchParams
  const user = await requireProductRole("property", "staff")
  const [org, locale] = await Promise.all([getOrgContext(), resolveLocale()])
  const t = await getTranslations("property.units")
  // contractStatus is shared across the property namespace (owners and tenants
  // read it too), so it is read from the parent rather than duplicated here.
  const tp = await getTranslations("property")

  const { supabase, unit } = await loadUnit(id)
  if (!unit) notFound()

  const pick = (en: string, ar: string | null) => (locale === "ar" ? ar || en : en)
  const canWrite = !org?.isReadOnly
  const isManager = hasProductRole(user, "property", "manager")
  const canManage = canWrite && isManager
  // §2: staff are data entry only. They see the unit's facts, its tenant and
  // contract, and its documents, but never the money AGGREGATES (charged, paid,
  // outstanding, and the rent-charge / payment / cheque tables). The single
  // contract's own rent stays: that is individual-record context, not a total.
  const canSeeMoney = isManager

  const [internalRes, buildingRes, contractsRes] = await Promise.all([
    supabase
      .from("units_internal")
      .select("electricity_account, water_account, notes")
      .eq("id", id)
      .maybeSingle(),
    supabase.from("buildings").select("id, name_en, name_ar").eq("id", unit.building_id).maybeSingle(),
    // Read-only: the contract module is step 3. This reads what already exists.
    supabase
      .from("contracts")
      .select(
        "id, contract_number, start_date, end_date, rent_baisa, deposit_baisa, deposit_returned_baisa, payment_frequency, status, tenants(id, name_en, name_ar, phone)"
      )
      .eq("unit_id", id)
      .is("deleted_at", null)
      .order("start_date", { ascending: false }),
  ])

  const internal = internalRes.data as {
    electricity_account: string | null
    water_account: string | null
    notes: string | null
  } | null
  const building = buildingRes.data as { id: string; name_en: string; name_ar: string | null } | null
  const contracts = (contractsRes.data ?? []) as unknown as Contract[]

  const current = contracts.find((c) => c.status === "active" || c.status === "expiring") ?? null
  const history = contracts.filter((c) => c.id !== current?.id)
  // contracts arrive newest-first (start_date desc); the timeline reads the
  // other way, oldest to newest (§8.4.2), without disturbing that query order.
  const historyTimeline = [...history].sort((a, z) =>
    a.start_date.localeCompare(z.start_date)
  )
  const contractIds = contracts.map((c) => c.id)

  const [chargesRes, paymentsRes, chequesRes, docsRes] = await Promise.all([
    contractIds.length
      ? supabase
          .from("rent_charges")
          .select("id, due_date, amount_baisa, amount_paid_baisa, status")
          .in("contract_id", contractIds)
          .is("deleted_at", null)
          .order("due_date", { ascending: false })
          .limit(12)
      : Promise.resolve({ data: [] as RentCharge[] }),
    contractIds.length
      ? supabase
          .from("payments")
          .select("id, amount_baisa, method, received_at, receipt_number")
          .in("contract_id", contractIds)
          .is("deleted_at", null)
          .order("received_at", { ascending: false })
          .limit(10)
      : Promise.resolve({ data: [] as Payment[] }),
    contractIds.length
      ? supabase
          .from("cheques")
          .select("id, cheque_number, amount_baisa, due_date, status")
          .in("contract_id", contractIds)
          .is("deleted_at", null)
          .order("due_date", { ascending: false })
          .limit(12)
      : Promise.resolve({ data: [] as Cheque[] }),
    supabase
      .from("documents")
      .select(
        "id, entity_type, file_name, file_size, mime_type, category, uploaded_at, visible_to_tenant, visible_to_owner, uploader:uploaded_by(name, avatar_url)"
      )
      .or(
        `and(entity_type.eq.unit,entity_id.eq.${id})${
          contractIds.length
            ? `,and(entity_type.eq.contract,entity_id.in.(${contractIds.join(",")}))`
            : ""
        }`
      )
      .is("deleted_at", null)
      .limit(30),
  ])

  const charges = (chargesRes.data ?? []) as RentCharge[]
  const payments = (paymentsRes.data ?? []) as Payment[]
  const cheques = (chequesRes.data ?? []) as Cheque[]
  const documents = (docsRes.data ?? []) as unknown as DocumentRow[]

  const charged = charges.reduce(
    (sum, c) => (c.status === "waived" ? sum : sum + c.amount_baisa),
    0
  )
  const paid = charges.reduce((sum, c) => sum + c.amount_paid_baisa, 0)
  const outstanding = Math.max(0, charged - paid)

  const daysLeft = current ? daysUntil(current.end_date) : null
  const depositHeld = current ? current.deposit_baisa - current.deposit_returned_baisa : 0
  const daysVacant = daysSince(unit.vacant_since)

  const floorText =
    unit.floor == null
      ? "–"
      : unit.floor === 0
        ? t("floorGround")
        : unit.floor < 0
          ? t("floorBasement", { n: Math.abs(unit.floor) })
          : String(unit.floor)

  // The sale side (step: unit sales). Read defensively: on a pre-0044 database
  // the columns, tables and RPCs are absent and this returns disabled, so the
  // tab and the sold marker simply do not appear — the page renders exactly as
  // it always did. The owners list (for the complete-sale buyer picker) is only
  // fetched when the sale side is actually on for this building.
  const sales = await loadUnitSales(supabase, id, unit.building_id)
  // 0064: a sold unit archives itself when its rule comes due — say when, and
  // why, so nobody is surprised to find it in the archive.
  const outlook: ArchiveOutlook | null =
    !unit.archived_at && sales.soldAt
      ? ((await supabase.rpc("unit_archive_outlook", { p_unit_id: id })).data as ArchiveOutlook | null)
      : null
  const archiveFact: RecordFact | null = unit.archived_at
    ? {
        label: t("archive.factArchived"),
        value: `${
          unit.archived_by_rule ? t(`archive.rules.${unit.archived_by_rule}`) : unit.archive_reason || "–"
        } · ${formatDate(unit.archived_at, locale)}`,
      }
    : outlook?.auto_archive_on && outlook.auto_archive_rule
      ? {
          label: t("archive.factAutoArchive"),
          value: `${formatDate(outlook.auto_archive_on, locale)} · ${t(`archive.rules.${outlook.auto_archive_rule}`)}`,
        }
      : null
  const showSales = sales.enabled
  // 0059: completing a sale names the agent who closed it, so a manager on an
  // open listing gets the team to pick from.
  const saleColleagues =
    showSales && canManage && sales.listing && !sales.listing.soldAt ? await loadColleagues(locale) : undefined
  // The owners list feeds the complete-sale buyer picker and, for a manager,
  // the "record a new owner" dialog (0057).
  const ownerRows =
    showSales || canManage
      ? ((
          await supabase.from("owners").select("id, name_en, name_ar").is("deleted_at", null)
        ).data ?? [])
      : []

  // Who holds this unit (0057): its own holders when it changed hands apart
  // from its building, else the building's owners. Read for the overview card.
  type HolderRow = {
    share_percent: number | string
    started_at: string
    ended_at: string | null
    sale_listing_id: string | null
    owners: { id: string; name_en: string; name_ar: string | null } | null
  }
  const [unitHoldersRes, buildingHoldersRes] = await Promise.all([
    supabase
      .from("unit_owners")
      .select("share_percent, started_at, ended_at, sale_listing_id, owners(id, name_en, name_ar)")
      .eq("unit_id", id)
      .order("started_at", { ascending: false }),
    supabase
      .from("building_owners")
      .select("share_percent, started_at, ended_at, owners(id, name_en, name_ar)")
      .eq("building_id", unit.building_id)
      .is("ended_at", null)
      .order("share_percent", { ascending: false }),
  ])
  const todayIso = new Date().toISOString().slice(0, 10)
  const unitHolders = (unitHoldersRes.data ?? []) as unknown as HolderRow[]
  const currentUnitHolders = unitHolders.filter(
    (h) => h.started_at <= todayIso && (h.ended_at == null || h.ended_at > todayIso)
  )
  const earlierUnitHolders = unitHolders.filter((h) => h.ended_at != null && h.ended_at <= todayIso)
  const buildingHolders = (buildingHoldersRes.data ?? []) as unknown as HolderRow[]
  const heldApart = currentUnitHolders.length > 0
  const saleOwners = (ownerRows as { id: string; name_en: string; name_ar: string | null }[]).map(
    (o) => ({ id: o.id, nameEn: o.name_en, nameAr: o.name_ar })
  )
  // rent_baisa is the MONTHLY rent (lib/contracts/generate.ts ground truth), so a
  // let unit's annual rent is its contract rent x 12; a vacant unit falls back to
  // its market rent. Both cancel the baisa exponent inside priceToRent.
  const annualRentBaisa = annualRentFromMonthly(current?.rent_baisa ?? unit.market_rent_baisa)

  const tabKeys = ALL_TABS.filter(
    (key) => (key !== "money" || canSeeMoney) && (key !== "sale" || showSales)
  )
  const tab: Tab = (tabKeys as readonly string[]).includes(tabParam ?? "")
    ? (tabParam as Tab)
    : "overview"
  const tabHref = (key: Tab) => (key === "overview" ? `/units/${id}` : `/units/${id}?tab=${key}`)
  const tabs: RecordTab[] = tabKeys.map((key) => ({
    key,
    label: t(`tabs.${key}`),
    href: tabHref(key),
    current: tab === key,
    count:
      key === "documents"
        ? documents.length
        : key === "history"
          ? history.length
          : undefined,
  }))

  // A billboard or a parking space (0056) has no bedrooms or meters to show;
  // it has a permit, and the note that it is income rather than a unit.
  const incomeSource = isIncomeSource(unit.type)
  const permitFacts: RecordFact[] =
    unit.permit_number || unit.permit_expiry_date || incomeSource
      ? [
          { label: t("form.permitNumber"), value: unit.permit_number || "–" },
          {
            label: t("form.permitExpiry"),
            value: unit.permit_expiry_date ? formatDate(unit.permit_expiry_date, locale) : "–",
          },
        ]
      : []

  const facts: RecordFact[] = [
    {
      label: t("columns.building"),
      value: building ? (
        <Link href={`/buildings/${building.id}`} className="text-brand-ink hover:underline">
          {pick(building.name_en, building.name_ar)}
        </Link>
      ) : (
        "–"
      ),
    },
    { label: t("columns.floor"), value: floorText },
    { label: t("columns.type"), value: t(`type.${unit.type}`) },
    {
      label: t("columns.area"),
      value: unit.area_sqm != null ? t("areaValue", { n: unit.area_sqm }) : "–",
    },
    ...(incomeSource
      ? permitFacts
      : [
          { label: t("bedsBaths"), value: `${unit.bedrooms ?? "–"} / ${unit.bathrooms ?? "–"}` },
          { label: t("form.furnished"), value: unit.furnished ? t("yes") : t("no") },
          { label: t("form.electricityAccount"), value: internal?.electricity_account || "–" },
          { label: t("form.waterAccount"), value: internal?.water_account || "–" },
          ...permitFacts,
        ]),
    ...(archiveFact ? [archiveFact] : []),
  ]

  // Three figures, not four: the outstanding balance is the Money section own
  // headline (charged / paid / outstanding) and printing it twice on one screen
  // is how two numbers eventually disagree. Nothing here is coloured either — a
  // vacant unit is not a fault (§6).
  const stats: RecordStat[] = [
    { label: t("columns.rent"), value: formatMoney(unit.market_rent_baisa, locale) },
    ...(current
      ? [{ label: t("depositHeld"), value: formatMoney(depositHeld, locale) } satisfies RecordStat]
      : []),
    current
      ? {
          label: t("daysRemaining"),
          value:
            daysLeft != null && daysLeft >= 0 ? t("daysLeft", { days: daysLeft }) : t("expired"),
        }
      : {
          label: t("columns.status"),
          value: t(`status.${unit.status}`),
          hint:
            daysVacant != null && daysVacant >= 0 ? t("vacantFor", { days: daysVacant }) : undefined,
        },
  ]

  return (
    <RecordPage
      back={{ href: "/units", label: t("back") }}
      title={<span className="numeric">{unit.unit_number}</span>}
      status={
        <span className="flex flex-wrap items-center gap-2">
          {unit.archived_at ? (
            <StatusChip status="neutral" label={t("archivedChip")} />
          ) : (
            <UnitStatusBadge status={unit.status} label={t(`status.${unit.status}`)} />
          )}
          {sales.soldAt && <StatusChip status="cleared" label={t("soldMarker")} />}
        </span>
      }
      facts={facts}
      stats={stats}
      tabs={<RecordTabs label={t("sections")} tabs={tabs} />}
      actions={
        <>
          {canWrite && current && (
            <Button asChild>
              <Link href={`/payments/new?unit=${id}`}>
                <BanknoteIcon aria-hidden />
                {t("recordPayment")}
              </Link>
            </Button>
          )}
          {canWrite && (
            <Button asChild variant="outline">
              <Link href={`/units/${id}/edit`}>
                <PencilIcon aria-hidden />
                {t("edit")}
              </Link>
            </Button>
          )}
        </>
      }
      menu={
        <>
          <PrintButton asMenuItem />
          {/* Record an expense against this unit (§8.6). Manager+, mirroring the
              manager-only expenses surface (0006, §2). */}
          {canManage && (
            <DropdownMenuItem asChild icon={<ReceiptTextIcon aria-hidden />}>
              <Link href={`/expenses/new?unit=${id}`}>{t("addExpense")}</Link>
            </DropdownMenuItem>
          )}
          {/* Raise a maintenance request for this unit (§8.8). Staff-visible data
              entry (§2); the tenant is resolved from the unit's live lease. */}
          {canWrite && (
            <DropdownMenuItem asChild icon={<WrenchIcon aria-hidden />}>
              <Link href={`/maintenance/new?unit=${id}`}>{t("raiseMaintenance")}</Link>
            </DropdownMenuItem>
          )}
          {canManage && canWrite && (
            <>
              <DropdownMenuSeparator />
              {/* 0051/0064: archive (nothing happening in it: history kept,
                  never billed) or bring it back into the active count. */}
              <ArchiveUnit id={id} archived={Boolean(unit.archived_at)} />
            </>
          )}
          {canManage && (
            <>
              <DropdownMenuSeparator />
              <DeleteUnit id={id} redirectTo="/units" asMenuItem />
            </>
          )}
        </>
      }
    >
      {/* 0064: the archive's reason dialog, outside the actions menu so it
          outlives the menu closing; the menu item only asks it to open. */}
      {canManage && canWrite && !unit.archived_at && <ArchiveUnitDialog id={id} />}
      {/* A permanent, printable page (§8.4.2, §8.16): the office chrome falls
          away and the unit fills the sheet, every section of it — see
          RecordPanel, which prints the ones the screen is hiding. Scoped to this
          page so it touches no other route. */}
      <style
        dangerouslySetInnerHTML={{
          __html:
            "@media print{aside[aria-label]{display:none!important}" +
            "footer{display:none!important}" +
            "main{padding:0!important}" +
            "[role=status]{display:none!important}}",
        }}
      />

      {/* ── OVERVIEW ─────────────────────────────────────────────────────── */}
      <RecordPanel active={tab === "overview"}>
        {/* Current tenant and contract (§8.4.2). */}
        <div className="grid gap-3 lg:grid-cols-2">
          <RecordCard as="section">
            <RecordCardHeader title={t("tenantTitle")} />
            {current?.tenants ? (
              <dl className="flex flex-col text-sm">
                <div className="flex justify-between gap-4 border-t border-hairline py-2.5 first:border-0 first:pt-0">
                  <dt className="text-tertiary-foreground">{t("tenantName")}</dt>
                  <dd className="font-medium">
                    <Link
                      href={`/tenants/${current.tenants.id}`}
                      className="text-brand-ink hover:underline"
                    >
                      {pick(current.tenants.name_en, current.tenants.name_ar)}
                    </Link>
                  </dd>
                </div>
                {current.tenants.phone && (
                  <div className="flex justify-between gap-4 border-t border-hairline py-2.5">
                    <dt className="text-tertiary-foreground">{t("tenantPhone")}</dt>
                    <dd className="numeric" dir="ltr">
                      {current.tenants.phone}
                    </dd>
                  </div>
                )}
              </dl>
            ) : (
              <p className="text-sm text-muted-foreground">{t("noTenant")}</p>
            )}
          </RecordCard>

          <RecordCard as="section">
            <RecordCardHeader
              title={t("contractTitle")}
              action={
                current ? (
                  <Button asChild variant="ghost" size="sm">
                    <Link href={`/contracts/${current.id}`}>{t("open")}</Link>
                  </Button>
                ) : undefined
              }
            />
            {current ? (
              <dl className="flex flex-col text-sm">
                {(
                  [
                    [t("contractNumber"), <span key="n" className="numeric">{current.contract_number}</span>],
                    [t("rent"), <span key="r" className="numeric font-medium">{formatMoney(current.rent_baisa, locale)}</span>],
                    [
                      t("term"),
                      <span key="t" className="numeric">
                        {formatDate(current.start_date, locale)} – {formatDate(current.end_date, locale)}
                      </span>,
                    ],
                    [
                      t("daysRemaining"),
                      <span key="d" className="numeric">
                        {daysLeft != null && daysLeft >= 0
                          ? t("daysLeft", { days: daysLeft })
                          : t("expired")}
                      </span>,
                    ],
                    [t("depositHeld"), <span key="p" className="numeric">{formatMoney(depositHeld, locale)}</span>],
                  ] as const
                ).map(([label, value]) => (
                  <div
                    key={label}
                    className="flex justify-between gap-4 border-t border-hairline py-2.5 first:border-0 first:pt-0"
                  >
                    <dt className="text-tertiary-foreground">{label}</dt>
                    <dd>{value}</dd>
                  </div>
                ))}
              </dl>
            ) : (
              <div className="flex flex-col items-start gap-3">
                <p className="text-sm text-muted-foreground">{t("noContract")}</p>
                {/* Contract creation is live (step 3): the unit is carried through
                    so the new contract is anchored to it. */}
                {canWrite && (
                  <Button asChild size="sm" variant="outline">
                    <Link href={`/contracts/new?unit=${id}`}>{t("addContract")}</Link>
                  </Button>
                )}
              </div>
            )}
          </RecordCard>
        </div>

        {/* Who holds the unit (0057). */}
        <RecordCard as="section">
          <RecordCardHeader
            title={t("ownerTitle")}
            description={heldApart ? undefined : t("ownerWithBuilding")}
            action={
              canManage ? (
                <UnitOwnerDialog unitId={id} owners={saleOwners} locale={locale} heldApart={heldApart} />
              ) : undefined
            }
          />
          <ul className="flex flex-col text-sm">
            {(heldApart ? currentUnitHolders : buildingHolders).map((h, i) => (
              <li
                key={h.owners?.id ?? i}
                className="flex flex-wrap items-center justify-between gap-2 border-t border-hairline py-2.5 first:border-0 first:pt-0"
              >
                {h.owners ? (
                  <Link href={`/owners/${h.owners.id}`} className="font-medium text-brand-ink hover:underline">
                    {pick(h.owners.name_en, h.owners.name_ar)}
                  </Link>
                ) : (
                  <span>–</span>
                )}
                <span className="numeric text-muted-foreground">
                  {heldApart
                    ? h.sale_listing_id
                      ? t("ownerBoughtOn", { date: formatDate(h.started_at, locale) })
                      : t("ownerSince", { date: formatDate(h.started_at, locale) })
                    : `${Number(h.share_percent)}%`}
                </span>
              </li>
            ))}
            {!heldApart && buildingHolders.length === 0 && (
              <li className="text-muted-foreground">{t("ownerNone")}</li>
            )}
          </ul>
          {earlierUnitHolders.length > 0 && (
            <p className="text-xs text-muted-foreground">
              {earlierUnitHolders
                .map((h) =>
                  t("ownerEarlier", {
                    name: h.owners ? pick(h.owners.name_en, h.owners.name_ar) : "–",
                    date: formatDate(h.ended_at ?? "", locale),
                  })
                )
                .join(" · ")}
            </p>
          )}
        </RecordCard>
      </RecordPanel>

      {/* ── SALE (step: unit sales) ── office side only, shown when the building
          allows selling and the sale side is deployed. Never rendered in the
          tenant or owner portal (this page is staff-only); the owner-portal read
          of a sold unit is a deliberate later follow-up. */}
      {showSales && (
        <RecordPanel active={tab === "sale"}>
          <UnitSalesSection
            unitId={id}
            locale={locale}
            canManage={canManage}
            canWrite={canWrite}
            listing={sales.listing}
            offers={sales.offers}
            installments={sales.installments}
            owners={saleOwners}
            annualRentBaisa={annualRentBaisa}
            colleagues={saleColleagues}
            askKeepManaging={contracts.length > 0}
            listingHref={sales.listing ? `/sales/${sales.listing.id}` : undefined}
          />
        </RecordPanel>
      )}

      {/* ── MONEY ── rent charges, payments and cheques. Manager+ only (§2). */}
      {canSeeMoney && (
        <RecordPanel active={tab === "money"}>
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-3">
            {(
              [
                [t("charged"), charged],
                [t("paid"), paid],
                [t("outstanding"), outstanding],
              ] as const
            ).map(([label, value]) => (
              <RecordCard as="div" key={label} className="gap-1">
                <span className="text-2xs text-tertiary-foreground">{label}</span>
                <span className="numeric text-xl font-semibold tabular-nums">
                  {formatMoney(value, locale)}
                </span>
              </RecordCard>
            ))}
          </div>

          {charges.length > 0 && (
            <Table label={t("moneyTitle")} minWidth="36rem" surface="plane">
              <TableHeader>
                <TableRow interactive={false}>
                  <TableHead>{t("chargeDue")}</TableHead>
                  <TableHead money>{t("chargeAmount")}</TableHead>
                  <TableHead money>{t("chargePaid")}</TableHead>
                  <TableHead>{t("columns.status")}</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {charges.map((c) => (
                  <TableRow key={c.id} interactive={false}>
                    <TableCell numeric>{formatDate(c.due_date, locale)}</TableCell>
                    <TableCell money>{formatMoney(c.amount_baisa, locale)}</TableCell>
                    <TableCell money>{formatMoney(c.amount_paid_baisa, locale)}</TableCell>
                    <TableCell>
                      <Badge variant={RENT_TONE[c.status] ?? "outline"}>
                        {t(`rentStatus.${c.status}`)}
                      </Badge>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}

          <div className="grid gap-3 lg:grid-cols-2">
            <RecordCard as="section">
              <RecordCardHeader title={t("paymentsTitle")} />
              {payments.length === 0 ? (
                <p className="text-sm text-muted-foreground">{t("paymentsEmpty")}</p>
              ) : (
                <ul className="flex flex-col">
                  {payments.map((p) => (
                    <li
                      key={p.id}
                      className="flex items-center justify-between gap-3 border-t border-hairline py-2.5 text-sm first:border-0 first:pt-0 last:pb-0"
                    >
                      <span className="flex min-w-0 flex-wrap items-center gap-x-2">
                        {/* The receipt links to the payment, where its numbered
                            PDF downloads (§8.4.2, §8.5). */}
                        <Link
                          href={`/payments/${p.id}`}
                          className="numeric font-medium text-brand-ink hover:underline"
                        >
                          {p.receipt_number}
                        </Link>
                        <span className="numeric text-2xs text-tertiary-foreground">
                          {formatDate(p.received_at, locale)} · {t(`method.${p.method}`)}
                        </span>
                      </span>
                      <span className="numeric shrink-0 font-medium">
                        {formatMoney(p.amount_baisa, locale)}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </RecordCard>

            <RecordCard as="section">
              <RecordCardHeader title={t("chequesTitle")} />
              {cheques.length === 0 ? (
                <p className="text-sm text-muted-foreground">{t("chequesEmpty")}</p>
              ) : (
                <ul className="flex flex-col">
                  {cheques.map((c) => (
                    <li
                      key={c.id}
                      className="flex items-center justify-between gap-3 border-t border-hairline py-2.5 text-sm first:border-0 first:pt-0 last:pb-0"
                    >
                      <span className="numeric min-w-0 truncate text-tertiary-foreground">
                        {c.cheque_number} · {formatDate(c.due_date, locale)}
                      </span>
                      <span className="flex shrink-0 items-center gap-2">
                        <span className="numeric">{formatMoney(c.amount_baisa, locale)}</span>
                        <Badge variant={CHEQUE_TONE[c.status] ?? "outline"}>
                          {t(`chequeStatus.${c.status}`)}
                        </Badge>
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </RecordCard>
          </div>
        </RecordPanel>
      )}

      {/* ── HISTORY ── every past contract and tenant, oldest to newest
          (§8.4.2), so the unit reads down the page in the order it happened. */}
      <RecordPanel active={tab === "history"}>
        <RecordCard as="section">
          <RecordCardHeader title={t("historyTitle")} />
          {history.length === 0 ? (
            <p className="text-sm text-muted-foreground">{t("historyEmpty")}</p>
          ) : (
            <ol className="flex flex-col gap-4 border-s border-border ps-4">
              {historyTimeline.map((c) => (
                <li key={c.id} className="flex flex-col gap-0.5 text-sm">
                  <span className="numeric text-2xs text-tertiary-foreground">
                    {formatDate(c.start_date, locale)} – {formatDate(c.end_date, locale)}
                  </span>
                  <span>
                    {c.tenants ? pick(c.tenants.name_en, c.tenants.name_ar) : "–"}
                    <span className="numeric text-tertiary-foreground">
                      {" · "}
                      {formatMoney(c.rent_baisa, locale)} · {tp(`contractStatus.${c.status}`)}
                    </span>
                  </span>
                </li>
              ))}
            </ol>
          )}
        </RecordCard>
      </RecordPanel>

      {/* ── DOCUMENTS ── this unit and its contracts: upload, download through
          the signed-URL hop (§15), and manager-only share/delete mirroring
          0006. Uploads from here attach to the unit itself. */}
      <RecordPanel active={tab === "documents"}>
        <DocumentsCard
          entityType="unit"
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

      {/* ── UTILITIES (§8.7) ── this unit's real bills and readings, with an add
          affordance. Staff-visible: recording is data entry (§2). */}
      <RecordPanel active={tab === "utilities"}>
        <UnitUtilityBills unitId={id} locale={locale} canWrite={canWrite} canManage={canManage} />
      </RecordPanel>

      {/* ── MAINTENANCE (§8.8) ── every request raised on this unit, with its
          status and cost. Staff-visible; managing happens on the request. */}
      <RecordPanel active={tab === "maintenance"}>
        <UnitMaintenanceSection unitId={id} />
      </RecordPanel>
    </RecordPage>
  )
}
