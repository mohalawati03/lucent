import type { Metadata } from "next"
import Link from "next/link"
import { notFound } from "next/navigation"
import { PencilIcon } from "lucide-react"
import { getTranslations } from "next-intl/server"

import {
  deleteOwner,
  restoreOwner,
} from "@/app/(workspace)/(staff)/owners/actions"
import { OfficeInvite } from "@/components/portal/owner/invite/office-invite"
import { DeleteWithUndo } from "@/components/property/delete-with-undo"
import { FieldList, type Field } from "@/components/property/field-list"
import { OwnerPortalBadge } from "@/components/property/owners/portal-badge"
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
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table"
import { resolveLocale } from "@/i18n/locale"
import { hasProductRole, requireProductRole } from "@/lib/auth"
import {
  displayName,
  formatDate,
  formatMoney,
  formatPercent,
  occupancyPercent,
} from "@/lib/format"
import { getOrgContext } from "@/lib/org"
import { createServerSupabase } from "@/lib/supabase/server"

type Params = { params: Promise<{ id: string }> }
type PageProps = Params & { searchParams: Promise<{ tab?: string }> }

type OwnerRow = {
  id: string
  name_en: string
  name_ar: string | null
  phone: string | null
  email: string | null
  cr_number: string | null
  nationality: string | null
  bank_name: string | null
  management_fee_percent: string | number | null
  portal_user_id: string | null
}

type PortalInviteRow = { id: string; email: string; expires_at: string }

type ShareRow = {
  id: string
  share_percent: string | number
  is_primary: boolean
  started_at: string
  ended_at: string | null
  buildings: {
    id: string
    name_en: string
    name_ar: string | null
    total_units: number
    vacant_units: number
  } | null
}

/** `portal` exists for a manager only, exactly as the invitation panel did. */
const ALL_TABS = ["overview", "buildings", "portal"] as const
type Tab = (typeof ALL_TABS)[number]

export async function generateMetadata({ params }: Params): Promise<Metadata> {
  const { id } = await params
  const locale = await resolveLocale()
  const supabase = await createServerSupabase()
  const { data } = await supabase
    .from("owners")
    .select("name_en, name_ar")
    .eq("id", id)
    .is("deleted_at", null)
    .maybeSingle()
  if (!data) return {}
  return { title: displayName(data.name_en, data.name_ar, locale) }
}

export default async function OwnerDetail({ params, searchParams }: PageProps) {
  const { id } = await params
  const { tab: tabParam } = await searchParams
  const user = await requireProductRole("property", "staff")
  const [t, tProp, locale, org] = await Promise.all([
    getTranslations("property.owners.detail"),
    getTranslations("property"),
    resolveLocale(),
    getOrgContext(),
  ])
  const canSeePii = hasProductRole(user, "property", "manager")
  const canWrite = !org?.isReadOnly

  const supabase = await createServerSupabase()

  // Base facts on the base table; the sensitive columns come only through the
  // manager-gated view, which returns a staff caller no row at all (§15). We
  // never select civil_id/iban/bank_account from `owners`, they are off the
  // base grant and would come back empty regardless.
  const [ownerResult, sensitiveResult, internalResult, sharesResult, inviteResult] =
    await Promise.all([
      supabase
        .from("owners")
        .select(
          "id, name_en, name_ar, phone, email, cr_number, nationality, bank_name, management_fee_percent, portal_user_id"
        )
        .eq("id", id)
        .is("deleted_at", null)
        .maybeSingle(),
      supabase
        .from("owners_sensitive")
        .select("civil_id, bank_account, iban")
        .eq("id", id)
        .maybeSingle(),
      supabase
        .from("owners_internal")
        .select("notes")
        .eq("id", id)
        .maybeSingle(),
      supabase
        .from("building_owners")
        .select(
          "id, share_percent, is_primary, started_at, ended_at, buildings(id, name_en, name_ar, total_units, vacant_units)"
        )
        .eq("owner_id", id)
        .order("ended_at", { nullsFirst: true })
        .order("started_at", { ascending: false }),
      // The outstanding portal invitation for this owner, if any.
      // invitations_manager_select admits an owner_portal row to a property
      // manager; a non-manager reads nothing here and the panel is not rendered.
      supabase
        .from("invitations")
        .select("id, email, expires_at")
        .eq("linked_entity_id", id)
        .eq("role", "owner_portal")
        .is("accepted_at", null)
        .is("revoked_at", null)
        .gt("expires_at", new Date().toISOString())
        .order("created_at", { ascending: false })
        .limit(1)
        .maybeSingle(),
    ])

  const owner = ownerResult.data as OwnerRow | null
  if (ownerResult.error) console.error("[owners:detail]", ownerResult.error.message)
  if (!owner) notFound()

  const sensitive = sensitiveResult.data as {
    civil_id: string | null
    bank_account: string | null
    iban: string | null
  } | null
  const notes = (internalResult.data as { notes: string | null } | null)?.notes
  const shares = (sharesResult.data ?? []) as unknown as ShareRow[]
  const activeShares = shares.filter((s) => s.ended_at === null)
  const pendingInvite = inviteResult.data as PortalInviteRow | null

  // Share-adjusted sense of income: the current rent on each occupied unit in
  // the buildings held, multiplied by this owner's share. A read-only summary,
  // the period-correct owner statement is step 11.
  const activeBuildingIds = activeShares
    .map((s) => s.buildings?.id)
    .filter((v): v is string => Boolean(v))

  let monthlyIncome = 0
  // §2: the income card is a financial total, so it is computed and shown for
  // manager+ only. Staff never see it, so a staff request does not run the query.
  if (canSeePii && activeBuildingIds.length > 0) {
    const { data: unitRows } = await supabase
      .from("units")
      .select("building_id, market_rent_baisa")
      .in("building_id", activeBuildingIds)
      .eq("status", "occupied")
      .is("deleted_at", null)
    const rentByBuilding = new Map<string, number>()
    for (const unit of (unitRows ?? []) as {
      building_id: string
      market_rent_baisa: string | number | null
    }[]) {
      rentByBuilding.set(
        unit.building_id,
        (rentByBuilding.get(unit.building_id) ?? 0) +
          Number(unit.market_rent_baisa ?? 0)
      )
    }
    for (const share of activeShares) {
      if (!share.buildings) continue
      const buildingRent = rentByBuilding.get(share.buildings.id) ?? 0
      monthlyIncome += (buildingRent * Number(share.share_percent)) / 100
    }
  }

  // The portfolio behind the shares this page already reads: no extra query,
  // and no money in it, so staff see it too.
  const unitsHeld = activeShares.reduce((sum, s) => sum + (s.buildings?.total_units ?? 0), 0)
  const vacantHeld = activeShares.reduce((sum, s) => sum + (s.buildings?.vacant_units ?? 0), 0)

  const piiValue = (value: string | null | undefined): Field["value"] =>
    canSeePii ? value || tProp("notSet") : tProp("piiHidden")

  const identityFields: Field[] = [
    { label: t("nameAr"), value: owner.name_ar || tProp("notSet"), muted: !owner.name_ar },
    { label: t("civilId"), value: piiValue(sensitive?.civil_id), numeric: canSeePii, muted: !canSeePii },
    { label: t("crNumber"), value: owner.cr_number || tProp("notSet"), numeric: !!owner.cr_number, muted: !owner.cr_number },
    { label: t("nationality"), value: owner.nationality || tProp("notSet"), muted: !owner.nationality },
  ]

  const contactFields: Field[] = [
    { label: t("phone"), value: owner.phone || tProp("notSet"), numeric: !!owner.phone, ltr: !!owner.phone, muted: !owner.phone },
    { label: t("email"), value: owner.email || tProp("notSet"), muted: !owner.email },
    { label: t("fee"), value: formatPercent(owner.management_fee_percent, locale, 2), numeric: true },
  ]

  const bankFields: Field[] = [
    { label: t("bankName"), value: owner.bank_name || tProp("notSet"), muted: !owner.bank_name },
    { label: t("bankAccount"), value: piiValue(sensitive?.bank_account), numeric: canSeePii, muted: !canSeePii },
    { label: t("iban"), value: piiValue(sensitive?.iban), numeric: canSeePii, muted: !canSeePii },
  ]

  const tabKeys = ALL_TABS.filter((key) => key !== "portal" || canSeePii)
  const tab: Tab = (tabKeys as readonly string[]).includes(tabParam ?? "")
    ? (tabParam as Tab)
    : "overview"
  const tabHref = (key: Tab) => (key === "overview" ? `/owners/${id}` : `/owners/${id}?tab=${key}`)
  const tabs: RecordTab[] = tabKeys.map((key) => ({
    key,
    label: t(`tabs.${key}`),
    href: tabHref(key),
    current: tab === key,
    count: key === "buildings" ? shares.length : undefined,
  }))

  const facts: RecordFact[] = [
    {
      label: t("phone"),
      value: owner.phone ? <bdi dir="ltr">{owner.phone}</bdi> : "–",
    },
    { label: t("email"), value: owner.email || "–" },
    { label: t("crNumber"), value: owner.cr_number || "–" },
    { label: t("nationality"), value: owner.nationality || "–" },
    { label: t("fee"), value: formatPercent(owner.management_fee_percent, locale, 2) },
    { label: t("bankName"), value: owner.bank_name || "–" },
  ]

  const stats: RecordStat[] = [
    // §2: a financial total, manager+ only. A staff session gets the three
    // colourless portfolio figures and no money at all.
    ...(canSeePii
      ? [
          {
            label: t("income"),
            value: formatMoney(monthlyIncome, locale),
          } satisfies RecordStat,
        ]
      : []),
    { label: t("buildings"), value: activeShares.length },
    { label: t("units"), value: unitsHeld },
    {
      label: t("occupancy"),
      value: unitsHeld > 0 ? `${occupancyPercent(unitsHeld, vacantHeld)}%` : "–",
    },
  ]

  return (
    <RecordPage
      back={{ href: "/owners", label: tProp("owners.backToList") }}
      title={displayName(owner.name_en, owner.name_ar, locale)}
      status={
        <OwnerPortalBadge
          active={!!owner.portal_user_id}
          label={tProp(owner.portal_user_id ? "owners.portalActive" : "owners.portalNone")}
        />
      }
      facts={facts}
      stats={stats}
      tabs={<RecordTabs label={tProp("owners.sections")} tabs={tabs} />}
      actions={
        canWrite ? (
          <Button asChild variant="outline">
            <Link href={`/owners/${owner.id}/edit`}>
              <PencilIcon aria-hidden />
              {t("edit")}
            </Link>
          </Button>
        ) : undefined
      }
      menu={
        canWrite && canSeePii ? (
          <DeleteWithUndo
            id={owner.id}
            remove={deleteOwner}
            restore={restoreOwner}
            redirectTo="/owners"
            asMenuItem
            labels={{
              delete: t("delete"),
              deleted: tProp("owners.toast.deleted"),
              restored: tProp("owners.toast.restored"),
              undo: tProp("owners.toast.undo"),
              failed: tProp("owners.form.errors.server"),
            }}
          />
        ) : undefined
      }
    >
      {/* ── OVERVIEW ─────────────────────────────────────────────────────── */}
      <RecordPanel active={tab === "overview"}>
        {/* What the income figure above is and is not. It is a caption on the
            canvas rather than a fifth line inside the stat tile: at the tile
            width this sentence runs to five lines and drags the whole row of
            four to twice its height. The dashboard states its own scope note
            exactly this way. */}
        {canSeePii && (
          <p className="-mt-1 text-2xs text-tertiary-foreground">{t("incomeNote")}</p>
        )}

        <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
          <RecordCard as="section">
            <RecordCardHeader title={t("identity")} />
            <FieldList fields={identityFields} className="sm:grid-cols-1" />
          </RecordCard>

          <RecordCard as="section">
            <RecordCardHeader title={t("contact")} />
            <FieldList fields={contactFields} className="sm:grid-cols-1" />
          </RecordCard>
        </div>

        <RecordCard as="section">
          <RecordCardHeader title={t("bank")} />
          <FieldList fields={bankFields} />
        </RecordCard>

        {notes && (
          <RecordCard as="section">
            <RecordCardHeader title={tProp("owners.form.notes")} />
            <p className="max-w-prose text-sm whitespace-pre-wrap">{notes}</p>
          </RecordCard>
        )}
      </RecordPanel>

      {/* ── BUILDINGS ── every share, held and ended. */}
      <RecordPanel active={tab === "buildings"}>
        {shares.length === 0 ? (
          <RecordCard as="section">
            <RecordCardHeader title={t("buildings")} />
            <p className="text-sm text-muted-foreground">{t("noBuildings")}</p>
          </RecordCard>
        ) : (
          <Table label={t("buildings")} minWidth="32rem" surface="plane">
            <TableHeader>
              <TableRow interactive={false}>
                <TableHead>{tProp("owners.cols.buildings")}</TableHead>
                <TableHead money>{t("share")}</TableHead>
                <TableHead money>{t("occupancy")}</TableHead>
                <TableHead money>{t("since")}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {shares.map((share) => {
                const building = share.buildings
                const occupied = building ? building.total_units - building.vacant_units : 0
                return (
                  <TableRow key={share.id} className={share.ended_at ? "text-muted-foreground" : undefined}>
                    <TableCell>
                      <div className="flex flex-wrap items-center gap-1.5">
                        {building ? (
                          <Link
                            href={`/buildings/${building.id}`}
                            className="font-medium text-brand-ink hover:underline"
                          >
                            {displayName(building.name_en, building.name_ar, locale)}
                          </Link>
                        ) : (
                          <span>–</span>
                        )}
                        {share.is_primary && !share.ended_at && (
                          <Badge variant="outline">{t("primary")}</Badge>
                        )}
                      </div>
                    </TableCell>
                    <TableCell money>{formatPercent(share.share_percent, locale)}</TableCell>
                    <TableCell money>
                      {building ? `${occupied}/${building.total_units}` : "–"}
                    </TableCell>
                    <TableCell money>
                      {share.ended_at
                        ? `${formatDate(share.started_at, locale)} – ${formatDate(share.ended_at, locale)}`
                        : formatDate(share.started_at, locale)}
                    </TableCell>
                  </TableRow>
                )
              })}
            </TableBody>
          </Table>
        )}
      </RecordPanel>

      {/* ── PORTAL ── manager only, exactly as the panel always was. */}
      {canSeePii && (
        <RecordPanel active={tab === "portal"}>
          <OfficeInvite
            ownerId={owner.id}
            canWrite={canWrite}
            hasEmail={!!owner.email}
            // #8: self-managed buildings — this owner record is the office itself
            // (matched on the office's own public email or name), so the portal
            // copy reads naturally: no invite is needed for yourself.
            isSelf={
              !!org &&
              ((!!owner.email &&
                !!org.email &&
                owner.email.toLowerCase() === org.email.toLowerCase()) ||
                owner.name_en.trim().toLowerCase() === org.nameEn.trim().toLowerCase())
            }
            portalActive={!!owner.portal_user_id}
            pending={
              pendingInvite
                ? {
                    id: pendingInvite.id,
                    email: pendingInvite.email,
                    expiresLabel: formatDate(pendingInvite.expires_at, locale),
                  }
                : null
            }
          />
        </RecordPanel>
      )}
    </RecordPage>
  )
}
