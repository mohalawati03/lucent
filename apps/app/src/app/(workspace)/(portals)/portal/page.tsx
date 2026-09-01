import type { Metadata } from "next"
import { BanknoteIcon, WalletIcon } from "lucide-react"
import { getTranslations } from "next-intl/server"

import { StatChip } from "@/components/portal/stat-chip"
import { contractVariant } from "@/components/portal/tenant/portal-status"
import { FieldList, type Field } from "@/components/property/field-list"
import { EmptyState } from "@/components/shared/empty-state"
import { RecordCard, RecordCardHeader } from "@/components/shared/record-card"
import { Badge } from "@/components/ui/badge"
import { resolveLocale } from "@/i18n/locale"
import { daysUntil, displayName, formatDate, formatMoney } from "@/lib/format"
import { requirePortalContext } from "@/lib/portal/tenant-context"

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("portal.tenant")
  return { title: t("overview.title") }
}

const frequencyKey: Record<string, string> = {
  monthly: "monthly",
  quarterly: "quarterly",
  semi_annual: "semiAnnual",
  annual: "annual",
  hourly: "hourly",
  daily: "daily",
  weekly: "weekly",
}

/**
 * THE TENANT'S LANDING — the workspace dashboard's own shape, at the portal's
 * measure.
 *
 * ── it does not say hello twice ─────────────────────────────────────────────
 * The page opened with its own "Hello, {name}" under a ledger rule. The shared
 * portal chrome now prints exactly that greeting at 32px over a subtitle, the
 * same way the staff dashboard's chrome does, so the page's own greeting block
 * is gone and this file starts where the staff dashboard starts: at the
 * figures. There is no PageHeader either — a dashboard is named by its chrome,
 * not by a second heading forty pixels lower.
 *
 * ── the dress ───────────────────────────────────────────────────────────────
 * Two figure chips, then one record card, on the 12px gutter every workspace
 * page parts its bands with. The tenancy card is `RecordCard` — the office's
 * own borderless 27px plane at its 24px padding — carrying the record page's
 * title row and `FieldList`, rather than the 20px ui/card with a ledger-ruled
 * header this page used to draw. Nothing about WHAT it shows moved: the same
 * cached context, the same four facts, the same status badge.
 *
 * The chips keep the portal's pastel anatomy (founder note 77) and take the
 * workspace plane's radius and padding from here, so the page has one card
 * geometry rather than two. Their categorical tints stay fixed (ruling 2), and
 * the one JUDGEMENT on the page — an unpaid balance — stays where it was, as
 * status ink on the figure itself beside a label that says what it is.
 */
export default async function TenantPortalOverview() {
  const [locale, t, ctx] = await Promise.all([
    resolveLocale(),
    getTranslations("portal.tenant"),
    requirePortalContext(),
  ])

  const { contract, unit } = ctx
  const buildingName = unit
    ? displayName(unit.buildingNameEn, unit.buildingNameAr, locale)
    : ""

  if (!contract || !unit) {
    return (
      <EmptyState title={t("overview.emptyTitle")} body={t("overview.emptyBody")} />
    )
  }

  const facts: Field[] = [
    {
      label: t("overview.contractNumber"),
      value: contract.contractNumber,
      numeric: true,
    },
    {
      label: t("overview.daysRemaining"),
      value: daysRemainingLabel(contract.endDate, t),
      numeric: true,
    },
    {
      label: t("overview.period"),
      value: `${formatDate(contract.startDate, locale)} – ${formatDate(contract.endDate, locale)}`,
      numeric: true,
    },
    {
      label: t("overview.deposit"),
      value: formatMoney(contract.depositBaisa, locale),
      numeric: true,
    },
  ]

  return (
    <div className="flex w-full flex-col gap-3">
      {/* The two figures a tenant opens this page for. Green says money in
          motion, beige says money owed — categories, not judgements. */}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <StatChip
          className="rounded-card p-5 sm:p-6"
          label={t("overview.rent")}
          value={formatMoney(contract.rentBaisa, locale)}
          sub={t(`frequency.${frequencyKey[contract.paymentFrequency] ?? "monthly"}`)}
          Icon={BanknoteIcon}
          tone="green"
        />
        <StatChip
          className="rounded-card p-5 sm:p-6"
          label={t("overview.balance")}
          value={formatMoney(contract.balanceBaisa, locale)}
          Icon={WalletIcon}
          tone="beige"
          valueClassName={contract.balanceBaisa > 0 ? "text-overdue" : undefined}
        />
      </div>

      <RecordCard>
        <RecordCardHeader
          title={t("overview.unitLine", { unit: unit.unitNumber })}
          description={buildingName || undefined}
          action={
            <Badge variant={contractVariant(contract.status)}>
              {t(`contractStatus.${contract.status}`)}
            </Badge>
          }
        />
        <FieldList fields={facts} />
      </RecordCard>
    </div>
  )
}

/** Days until the tenancy ends, worded rather than a bare signed integer: a
 *  past end reads "ended", today reads "ends today", the future reads a count. */
const daysRemainingLabel = (
  endDate: string,
  t: Awaited<ReturnType<typeof getTranslations>>
): string => {
  const days = daysUntil(endDate)
  if (days === null) return "–"
  if (days < 0) return t("overview.ended")
  if (days === 0) return t("overview.endsToday")
  if (days === 1) return t("overview.oneDay")
  // String(days) keeps the count in Western digits in both scripts; a bare number
  // argument would render Arabic-Indic under the ar locale (house style: Western).
  return t("overview.days", { days: String(days) })
}
