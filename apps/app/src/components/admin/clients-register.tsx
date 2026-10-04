"use client"

import * as React from "react"
import Link from "next/link"
import { useLocale, useTranslations } from "next-intl"

import { StatusBadge } from "@/components/admin/status-badge"
import { EmptyState } from "@/components/shared/empty-state"
import { Badge } from "@/components/ui/badge"
import { SearchInput } from "@/components/ui/search-input"
import type { Plan } from "@/lib/billing/pricing"
import { cn } from "@/lib/utils"
import type { SubscriptionStatus } from "@/components/admin/data"

/**
 * The Clients register's filterable body. The SERVER page loads and formats
 * every row (names, dates and money are already strings in the reader's
 * locale) and hands the whole set here; this component only decides which
 * rows show. That split is deliberate: the register is small-N for years, so
 * filtering in the browser costs nothing, keeps every keystroke off the
 * network, and leaves the data layer exactly as auditable as it was.
 *
 * The filters are a status pill-group, a plan and a cycle toggle and one debounced text
 * search over name, address and owner contact. A filter that hides every row
 * says so with the FILTERED empty state — rows exist, they are excluded —
 * never with the "no clients yet" one (§12's two empties).
 */

export type ClientRow = {
  id: string
  /** Already localised by the server page. */
  name: string
  slug: string
  status: SubscriptionStatus
  cycle: "monthly" | "annual"
  /** 0071: the plan, and its name with "both modules" when Lucent arranged both. */
  plan: Plan
  planLabel: string
  /** Formatted strings, locale already applied. */
  periodEnd: string
  monthlyEquivalent: string
  ownerName: string | null
  ownerEmail: string | null
  ownerPhone: string | null
  /** Where the contact came from (invited / checkout), already translated by
   *  the server page. Null for an accepted owner. */
  ownerCaption: string | null
  /** Search-only: both languages of the org and owner names, so a query in
   *  either script matches. Never rendered. */
  searchText: string
  cancelPending: boolean
}

const STATUS_FILTERS = [
  "all",
  "active",
  "trial",
  "past_due",
  "read_only",
  "cancelled",
] as const

const CYCLE_FILTERS = ["all", "monthly", "annual"] as const

const PLAN_FILTERS = ["all", "sales", "rental"] as const

const th =
  "sticky top-0 z-10 border-b border-border bg-card px-3 py-2 text-start text-xs font-semibold text-muted-foreground"
const td = "border-b border-border px-3 py-2.5 align-middle"

const pillClass = (active: boolean) =>
  cn(
    "inline-flex h-7 items-center rounded-md border px-2.5 text-xs font-medium transition-colors",
    "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring pointer-coarse:h-11 pointer-coarse:px-3",
    active
      ? "border-transparent bg-secondary text-secondary-foreground"
      : "border-border text-muted-foreground hover:bg-accent hover:text-accent-foreground"
  )

export function ClientsRegister({ rows }: { rows: ClientRow[] }) {
  const t = useTranslations("admin.orgs")
  const tStatus = useTranslations("admin.status")
  const locale = useLocale()
  const nf = React.useMemo(
    () => new Intl.NumberFormat(locale === "ar" ? "ar-OM-u-nu-latn" : "en-OM"),
    [locale]
  )

  const [status, setStatus] =
    React.useState<(typeof STATUS_FILTERS)[number]>("all")
  const [cycle, setCycle] = React.useState<(typeof CYCLE_FILTERS)[number]>("all")
  const [plan, setPlan] = React.useState<(typeof PLAN_FILTERS)[number]>("all")
  const [query, setQuery] = React.useState("")

  const needle = query.trim().toLowerCase()
  const filtered = rows.filter((row) => {
    if (status !== "all" && row.status !== status) return false
    if (cycle !== "all" && row.cycle !== cycle) return false
    if (plan !== "all" && row.plan !== plan) return false
    if (needle === "") return true
    return [
      row.name,
      row.slug,
      row.ownerName,
      row.ownerEmail,
      row.ownerPhone,
      row.searchText,
    ]
      .filter((part): part is string => Boolean(part))
      .some((part) => part.toLowerCase().includes(needle))
  })

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <SearchInput
          inputSize="sm"
          placeholder={t("searchPlaceholder")}
          aria-label={t("searchPlaceholder")}
          onValueChange={setQuery}
          wrapperClassName="w-64 max-w-full"
        />
        <div
          role="group"
          aria-label={t("filterStatus")}
          className="flex flex-wrap gap-1"
        >
          {STATUS_FILTERS.map((key) => (
            <button
              key={key}
              type="button"
              aria-pressed={status === key}
              onClick={() => setStatus(key)}
              className={pillClass(status === key)}
            >
              {key === "all" ? t("filterAll") : tStatus(key)}
            </button>
          ))}
        </div>
        <div role="group" aria-label={t("filterPlan")} className="flex flex-wrap gap-1">
          {PLAN_FILTERS.map((key) => (
            <button
              key={key}
              type="button"
              aria-pressed={plan === key}
              onClick={() => setPlan(key)}
              className={pillClass(plan === key)}
            >
              {key === "all" ? t("filterAll") : key === "sales" ? t("planSales") : t("planRental")}
            </button>
          ))}
        </div>
        <div
          role="group"
          aria-label={t("filterCycle")}
          className="flex flex-wrap gap-1"
        >
          {CYCLE_FILTERS.map((key) => (
            <button
              key={key}
              type="button"
              aria-pressed={cycle === key}
              onClick={() => setCycle(key)}
              className={pillClass(cycle === key)}
            >
              {key === "all"
                ? t("filterAll")
                : key === "annual"
                  ? t("cycleAnnual")
                  : t("cycleMonthly")}
            </button>
          ))}
        </div>
      </div>

      <p className="text-sm text-muted-foreground">
        {t("count", { count: filtered.length, n: nf.format(filtered.length) })}
      </p>

      {filtered.length === 0 ? (
        <EmptyState
          variant="filtered"
          title={t("filteredEmptyTitle")}
          body={t("filteredEmptyBody")}
        />
      ) : (
        <div className="overflow-x-auto rounded-lg border border-border">
          <table className="w-full min-w-[56rem] border-collapse text-sm">
            <thead>
              <tr>
                <th scope="col" className={th}>
                  {t("colName")}
                </th>
                <th scope="col" className={th}>
                  {t("colOwner")}
                </th>
                <th scope="col" className={th}>
                  {t("colPlan")}
                </th>
                <th scope="col" className={th}>
                  {t("colCycle")}
                </th>
                <th scope="col" className={th}>
                  {t("colStatus")}
                </th>
                <th scope="col" className={th}>
                  {t("colPeriodEnd")}
                </th>
                <th scope="col" className={cn(th, "text-end")}>
                  {t("colAmount")}
                </th>
              </tr>
            </thead>
            <tbody>
              {filtered.map((row) => (
                <tr key={row.id} className="hover:bg-accent/40">
                  <td className={td}>
                    <Link
                      href={`/admin/organizations/${row.id}`}
                      className="flex flex-col gap-0.5 rounded-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    >
                      <span className="font-medium text-foreground">
                        {row.name}
                      </span>
                      <span
                        dir="ltr"
                        className="numeric text-xs text-muted-foreground"
                      >
                        {row.slug}
                      </span>
                    </Link>
                  </td>
                  <td className={td}>
                    {row.ownerName || row.ownerEmail || row.ownerPhone ? (
                      <div className="flex flex-col gap-0.5">
                        {row.ownerName && (
                          <span className="text-sm text-foreground">
                            {row.ownerName}
                          </span>
                        )}
                        {/* An address and a number are latin-and-digits and
                            must not reorder under an RTL page direction. */}
                        {row.ownerEmail && (
                          <span
                            dir="ltr"
                            className="numeric text-xs text-muted-foreground"
                          >
                            {row.ownerEmail}
                          </span>
                        )}
                        {row.ownerPhone && (
                          <span
                            dir="ltr"
                            className="numeric text-xs text-muted-foreground"
                          >
                            {row.ownerPhone}
                          </span>
                        )}
                        {row.ownerCaption && (
                          <span className="text-xs text-muted-foreground">
                            {row.ownerCaption}
                          </span>
                        )}
                      </div>
                    ) : (
                      <span className="text-xs text-muted-foreground">—</span>
                    )}
                  </td>
                  <td className={cn(td, "text-sm text-foreground")}>{row.planLabel}</td>
                  <td className={td}>
                    <Badge variant="outline">
                      {row.cycle === "annual"
                        ? t("cycleAnnual")
                        : t("cycleMonthly")}
                    </Badge>
                  </td>
                  <td className={td}>
                    <div className="flex flex-col items-start gap-1">
                      <StatusBadge
                        status={row.status}
                        label={tStatus(row.status)}
                      />
                      {row.cancelPending && (
                        <Badge variant="overdue">{t("pendingCancel")}</Badge>
                      )}
                    </div>
                  </td>
                  <td
                    className={cn(
                      td,
                      "numeric whitespace-nowrap text-xs text-muted-foreground"
                    )}
                  >
                    {row.periodEnd}
                  </td>
                  <td className={cn(td, "text-end")}>
                    <span className="numeric tabular-nums whitespace-nowrap text-foreground">
                      {row.monthlyEquivalent}
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  )
}
