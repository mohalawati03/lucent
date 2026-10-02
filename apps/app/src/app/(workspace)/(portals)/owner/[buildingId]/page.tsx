import type { Metadata } from "next"
import { notFound } from "next/navigation"
import { getTranslations } from "next-intl/server"

import { BuildingSummary } from "@/components/portal/owner/building/building-summary"
import { loadOwnerBuilding } from "@/components/portal/owner/building/building-data"
import { ExpenseList } from "@/components/portal/owner/building/expense-list"
import { UnitList } from "@/components/portal/owner/building/unit-list"
import { StatementLauncher } from "@/components/portal/owner/statement/statement-launcher"
import { RecordPage, type RecordFact } from "@/components/shared/record-page"
import { Badge } from "@/components/ui/badge"
import { resolveLocale } from "@/i18n/locale"
import { displayName, formatPercent } from "@/lib/format"
import { requirePortalOwner } from "@/lib/portal/owner-context"

type Params = { params: Promise<{ buildingId: string }> }

export async function generateMetadata({ params }: Params): Promise<Metadata> {
  const { buildingId } = await params
  const [owner, locale, t] = await Promise.all([
    requirePortalOwner(),
    resolveLocale(),
    getTranslations("portal.owner.building"),
  ])
  const view = await loadOwnerBuilding(owner.id, buildingId)
  if (!view) return { title: t("title") }
  return { title: displayName(view.header.nameEn, view.header.nameAr, locale) }
}

/**
 * The single-building view (§9): one building the owner holds, read-only, every
 * money figure their share.
 *
 * ── authorisation is unchanged, and it is not this file ─────────────────────
 * The owner resolver plus the views' own scope predicate. The building id from
 * the URL is never trusted, so a building this owner does not hold resolves to
 * null and a 404 rather than another owner's money. Nothing about the dress
 * below widened a query.
 *
 * ── it is a RECORD PAGE, because that is what it is ─────────────────────────
 * The office reads one of something through `shared/record-page.tsx`: a back
 * link to the list it came from, an identity card carrying the name, its state
 * and the handful of facts read at a glance, a strip of key figures, then
 * content cards. This page was hand-drawing that shape — a bespoke breadcrumb,
 * an h1 with a badge row, a ledger rule, its own section labels — and drawing it
 * slightly differently. It now IS the shape, so a landlord's building and the
 * manager's building are one page in two permissions.
 *
 * The chrome above prints "Portfolio" over the office's name on this route
 * (components/portal/shell/nav.tsx routes a non-exact /owner here), which is
 * exactly what a record page wants above it: the section, while the page's own
 * <h1> carries the building.
 *
 * Mobile-first (§8.15) survives the move: the facts wrap to two columns, the
 * figures to two, and both registers below are three-column tables that fit a
 * 360px screen without panning.
 */
export default async function OwnerBuildingPage({ params }: Params) {
  const { buildingId } = await params
  const owner = await requirePortalOwner()

  const [locale, t] = await Promise.all([
    resolveLocale(),
    getTranslations("portal.owner.building"),
  ])

  const view = await loadOwnerBuilding(owner.id, buildingId)
  if (!view) notFound()

  const { header, units, expenses, summary } = view
  const name = displayName(header.nameEn, header.nameAr, locale)
  const address = displayName(header.addressEn, header.addressAr, locale)

  /* The facts a landlord checks at a glance. The share leads because it is the
     lens every money figure below was already multiplied through; units,
     occupied and vacant are facts about the BUILDING and stay whole (§9). */
  const facts: RecordFact[] = [
    header.unitsHeld != null
      ? { label: t("facts.yourUnits"), value: header.unitsHeld }
      : { label: t("facts.share"), value: formatPercent(header.sharePercent, locale, 2) },
    { label: t("facts.units"), value: header.totalUnits },
    { label: t("facts.occupied"), value: header.occupiedUnits },
    { label: t("facts.vacant"), value: header.vacantUnits },
  ]

  return (
    <RecordPage
      back={{ href: "/owner", label: t("backToPortfolio") }}
      title={name}
      description={address || undefined}
      status={header.isPrimary ? <Badge variant="outline">{t("primary")}</Badge> : undefined}
      facts={facts}
    >
      <BuildingSummary summary={summary} locale={locale} />

      {/* Statement for this building alone (§9). */}
      <StatementLauncher buildingId={header.buildingId} />

      {/* Unit register: who rents, at what rent, until when. */}
      <section className="flex min-w-0 flex-col gap-3">
        <h2 className="text-lg font-medium text-foreground">{t("units.heading")}</h2>
        <UnitList units={units} locale={locale} />
      </section>

      {/* Expenses charged against the building, their share. */}
      <section className="flex min-w-0 flex-col gap-3">
        <h2 className="text-lg font-medium text-foreground">{t("expenses.heading")}</h2>
        <ExpenseList expenses={expenses} locale={locale} />
      </section>
    </RecordPage>
  )
}
