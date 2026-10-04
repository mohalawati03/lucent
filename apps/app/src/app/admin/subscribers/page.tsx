import Link from "next/link"
import { getTranslations } from "next-intl/server"

import {
  getBusinessSummary,
  listCheckoutRequests,
  listOrganizations,
  subscriptionOf,
  trialsOf,
  type CheckoutRequestRecord,
  type Trial,
} from "@/components/admin/data"
import { DismissRequestDialog } from "@/components/admin/dismiss-request-dialog"
import { PlanGoal } from "@/components/admin/plan-goal"
import { ProvisionRequestDialog } from "@/components/admin/provision-request-dialog"
import { StatusBadge } from "@/components/admin/status-badge"
import { DecisionCallField } from "@/components/admin/subscription-dialogs"
import { EmptyState } from "@/components/shared/empty-state"
import { PageHeader } from "@/components/shared/page-header"
import { Badge } from "@/components/ui/badge"
import type { Locale } from "@/i18n/config"
import { resolveLocale } from "@/i18n/locale"
import { monthlyEquivalentBaisa, planPriceBaisa, type Plan } from "@/lib/billing/pricing"
import { publicEnv } from "@/lib/env"
import { displayName, formatDate, formatMoney, formatNumber, formatPercent } from "@/lib/format"
import { cn } from "@/lib/utils"

/**
 * The Subscribers view (§11): the commercial funnel on one page, on the two
 * flat plans (0071).
 *
 *   TOWARD 800 OMR   MRR against the goal, the clients still needed on each
 *                    plan, the book by plan, and the month's movement.
 *   FREE WEEKS       every office in its week or just out of it, the day it
 *                    is on, and the decision call — booked right here.
 *   REQUESTS         the website's signups: the plan asked for, a free week or
 *                    a paid start, provisioned or dismissed from the row.
 *   SUBSCRIPTIONS    every office's plan, cycle, period and price.
 *
 * Prices come from lib/billing/pricing (a request's) or the subscription row
 * itself (an office's — a negotiated or old price included), never re-derived.
 */

// The website's own request lifecycle words. 0041 settles the vocabulary on
// requested / provisioned / dismissed; anything an older schema says
// differently falls through to the raw word in a quiet outline pill — never a
// crash, never a hidden row.
const REQUEST_STATUS: Record<
  string,
  { variant: "pending" | "cleared" | "outline"; key: string }
> = {
  new: { variant: "pending", key: "statusNew" },
  requested: { variant: "pending", key: "statusNew" },
  pending: { variant: "pending", key: "statusNew" },
  contacted: { variant: "outline", key: "statusContacted" },
  converted: { variant: "cleared", key: "statusConverted" },
  closed: { variant: "outline", key: "statusClosed" },
  provisioned: { variant: "cleared", key: "statusProvisioned" },
  dismissed: { variant: "outline", key: "statusDismissed" },
}

const th =
  "sticky top-0 z-10 border-b border-border bg-card px-3 py-2 text-start text-xs font-semibold text-muted-foreground"
const td = "border-b border-border px-3 py-2.5 align-middle"

export default async function AdminSubscribersPage() {
  const locale = (await resolveLocale()) as Locale
  const t = await getTranslations("admin.subscribers")
  const tStatus = await getTranslations("admin.status")
  const tPlan = await getTranslations("admin.plan")

  const [summary, requests, orgs] = await Promise.all([
    getBusinessSummary(),
    listCheckoutRequests(),
    listOrganizations(),
  ])
  const trials = trialsOf(orgs)

  // The address a requested slug would resolve to, shown whole so the founder
  // reads what the customer will actually type.
  const rootDomain = publicEnv().rootDomain

  const planName = (plan: Plan) => tPlan(plan === "sales" ? "planSales" : "planRental")
  const perPeriod = (baisa: number, cycle: "monthly" | "annual") =>
    t(cycle === "annual" ? "totalPerYear" : "totalPerMonth", { amount: formatMoney(baisa, locale) })

  const requestStatus = (request: CheckoutRequestRecord) => {
    const known = REQUEST_STATUS[request.status.toLowerCase()]
    return (
      <Badge variant={known?.variant ?? "outline"}>
        {known ? t(known.key) : request.status}
      </Badge>
    )
  }

  const trialState = (trial: Trial) =>
    trial.stage === "ended" ? (
      <Badge variant="overdue">{t("trialEnded")}</Badge>
    ) : trial.stage === "day7" ? (
      <Badge variant="pending">{t("trialLastDay")}</Badge>
    ) : (
      <span className="numeric text-xs text-muted-foreground">
        {t("trialDaysLeft", {
          count: Math.max(trial.daysLeft ?? 0, 0),
          n: formatNumber(Math.max(trial.daysLeft ?? 0, 0), locale),
        })}
      </span>
    )

  return (
    <>
      <PageHeader title={t("title")} description={t("description")} />

      <div className="flex flex-col gap-10">
        {/* ── toward 800 OMR ───────────────────────────────────────────────── */}
        {summary && <PlanGoal summary={summary} locale={locale} />}

        {/* ── free weeks ───────────────────────────────────────────────────── */}
        <section id="trials" className="flex scroll-mt-20 flex-col gap-3" aria-labelledby="free-weeks">
          <div>
            <h2 id="free-weeks" className="heading text-base">
              {t("trialsTitle")}
            </h2>
            <p className="pt-1 text-sm text-muted-foreground">{t("trialsDescription")}</p>
            {summary && (
              <p className="numeric pt-1 text-sm text-foreground">
                {summary.trials.conversionPct === null
                  ? t("conversionNone")
                  : t("conversion", {
                      converted: formatNumber(summary.trials.converted, locale),
                      finished: formatNumber(summary.trials.finished, locale),
                      percent: formatPercent(summary.trials.conversionPct, locale, 0),
                    })}
              </p>
            )}
          </div>

          {trials.length === 0 ? (
            <EmptyState title={t("trialsEmptyTitle")} body={t("trialsEmptyBody")} />
          ) : (
            <div className="overflow-x-auto rounded-lg border border-border">
              <table className="w-full min-w-[56rem] border-collapse text-sm">
                <thead>
                  <tr>
                    <th scope="col" className={th}>
                      {t("colOrg")}
                    </th>
                    <th scope="col" className={th}>
                      {t("colPlan")}
                    </th>
                    <th scope="col" className={th}>
                      {t("colDay")}
                    </th>
                    <th scope="col" className={th}>
                      {t("colEnds")}
                    </th>
                    <th scope="col" className={th}>
                      {t("colCall")}
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {trials.map((trial) => (
                    <tr key={trial.orgId} className="hover:bg-accent/40">
                      <td className={td}>
                        <Link
                          href={`/admin/organizations/${trial.orgId}`}
                          className="flex flex-col gap-0.5 rounded-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                        >
                          <span className="font-medium text-foreground">
                            {displayName(trial.nameEn, trial.nameAr, locale)}
                          </span>
                          <span dir="ltr" className="numeric text-xs text-muted-foreground">
                            {trial.slug}
                          </span>
                        </Link>
                      </td>
                      <td className={cn(td, "text-sm text-foreground")}>{planName(trial.plan)}</td>
                      <td className={td}>
                        <div className="flex flex-col items-start gap-1">
                          {trial.day !== null && trial.stage !== "ended" && (
                            <span className="numeric text-sm text-foreground">
                              {t("trialDay", { n: formatNumber(trial.day, locale) })}
                            </span>
                          )}
                          {trialState(trial)}
                        </div>
                      </td>
                      <td className={cn(td, "numeric whitespace-nowrap text-xs text-muted-foreground")}>
                        {formatDate(trial.endsAt, locale)}
                      </td>
                      <td className={td}>
                        <DecisionCallField orgId={trial.orgId} current={trial.decisionCallOn} />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>

        {/* ── checkout requests ────────────────────────────────────────────── */}
        <section className="flex flex-col gap-3" aria-labelledby="checkout-requests">
          <div>
            <h2 id="checkout-requests" className="heading text-base">
              {t("requestsTitle")}
            </h2>
            <p className="pt-1 text-sm text-muted-foreground">
              {t("requestsDescription")}
            </p>
          </div>

          {requests === null ? (
            /* 0038 not applied to this database yet: the table simply is not
               there. A quiet note, not an error — nothing is wrong, the page
               is just early. */
            <div className="rounded-lg border border-dashed border-border bg-card px-4 py-6">
              <p className="max-w-prose text-sm text-muted-foreground">
                {t("requestsUnavailable")}
              </p>
            </div>
          ) : requests.length === 0 ? (
            <EmptyState
              title={t("requestsEmptyTitle")}
              body={t("requestsEmptyBody")}
            />
          ) : (
            <div className="overflow-x-auto rounded-lg border border-border">
              <table className="w-full min-w-[64rem] border-collapse text-sm">
                <thead>
                  <tr>
                    <th scope="col" className={th}>
                      {t("colName")}
                    </th>
                    <th scope="col" className={th}>
                      {t("colOffice")}
                    </th>
                    <th scope="col" className={th}>
                      {t("colSlug")}
                    </th>
                    <th scope="col" className={th}>
                      {t("colPlan")}
                    </th>
                    <th scope="col" className={cn(th, "text-end")}>
                      {t("colTotal")}
                    </th>
                    <th scope="col" className={th}>
                      {t("colStatus")}
                    </th>
                    <th scope="col" className={th}>
                      {t("colDate")}
                    </th>
                    <th scope="col" className={cn(th, "text-end")}>
                      {t("colActions")}
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {requests.map((request) => (
                    <tr key={request.id} className="hover:bg-accent/40">
                      <td className={td}>
                        <div className="flex flex-col gap-0.5">
                          <span className="font-medium text-foreground">
                            {request.name || "–"}
                          </span>
                          {(request.email || request.phone) && (
                            <span className="numeric text-xs text-muted-foreground">
                              {[request.email, request.phone]
                                .filter(Boolean)
                                .join(" · ")}
                            </span>
                          )}
                        </div>
                      </td>
                      <td className={td}>
                        {request.officeName ?? (
                          <span className="text-xs text-muted-foreground">–</span>
                        )}
                      </td>
                      <td className={td}>
                        {/* A subdomain is latin-and-digits and must not reorder
                            under an RTL page direction. */}
                        {request.requestedSlug ? (
                          <span
                            dir="ltr"
                            className="numeric whitespace-nowrap text-xs text-foreground"
                          >
                            {request.requestedSlug}.{rootDomain}
                          </span>
                        ) : (
                          <span className="text-xs text-muted-foreground">–</span>
                        )}
                      </td>
                      <td className={td}>
                        <div className="flex flex-col gap-0.5">
                          <span className="text-sm text-foreground">
                            {request.plan ? planName(request.plan) : t("planNotChosen")}
                          </span>
                          <span className="text-xs text-muted-foreground">
                            {request.cycle === "annual" ? t("planAnnual") : t("planMonthly")}
                          </span>
                        </div>
                      </td>
                      <td className={cn(td, "text-end")}>
                        {request.trial ? (
                          <Badge variant="outline">{t("freeWeek")}</Badge>
                        ) : request.plan ? (
                          <span className="numeric tabular-nums whitespace-nowrap text-foreground">
                            {perPeriod(planPriceBaisa(request.plan, request.cycle), request.cycle)}
                          </span>
                        ) : (
                          <span className="text-xs text-muted-foreground">–</span>
                        )}
                      </td>
                      <td className={td}>{requestStatus(request)}</td>
                      <td
                        className={cn(
                          td,
                          "numeric whitespace-nowrap text-xs text-muted-foreground"
                        )}
                      >
                        {formatDate(request.createdAt, locale)}
                      </td>
                      <td className={cn(td, "text-end")}>
                        {request.status === "requested" ? (
                          <div className="flex items-center justify-end gap-1">
                            <ProvisionRequestDialog
                              requestId={request.id}
                              requestedSlug={request.requestedSlug}
                              officeName={request.officeName}
                              ownerEmail={request.email}
                              plan={request.plan}
                              cycle={request.cycle}
                              trial={request.trial}
                            />
                            <DismissRequestDialog requestId={request.id} />
                          </div>
                        ) : request.status === "provisioned" &&
                          request.provisionedOrgId ? (
                          <Link
                            href={`/admin/organizations/${request.provisionedOrgId}`}
                            className="text-sm font-medium text-foreground underline-offset-4 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                          >
                            {t("viewOrganization")}
                          </Link>
                        ) : (
                          <span className="text-xs text-muted-foreground">–</span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>

        {/* ── live subscriptions ───────────────────────────────────────────── */}
        <section className="flex flex-col gap-3" aria-labelledby="subscriptions">
          <div>
            <h2 id="subscriptions" className="heading text-base">
              {t("subsTitle")}
            </h2>
            <p className="pt-1 text-sm text-muted-foreground">
              {t("subsDescription")}
            </p>
          </div>

          {orgs.length === 0 ? (
            <EmptyState title={t("subsEmptyTitle")} body={t("subsEmptyBody")} />
          ) : (
            <div className="overflow-x-auto rounded-lg border border-border">
              <table className="w-full min-w-[60rem] border-collapse text-sm">
                <thead>
                  <tr>
                    <th scope="col" className={th}>
                      {t("colOrg")}
                    </th>
                    <th scope="col" className={th}>
                      {t("colStatus")}
                    </th>
                    <th scope="col" className={th}>
                      {t("colPlan")}
                    </th>
                    <th scope="col" className={th}>
                      {t("colPeriod")}
                    </th>
                    <th scope="col" className={cn(th, "text-end")}>
                      {t("colAmount")}
                    </th>
                    <th scope="col" className={cn(th, "text-end")}>
                      {t("colMonthly")}
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {orgs.map((org) => {
                    const sub = subscriptionOf(org)
                    return (
                      <tr key={org.id} className="hover:bg-accent/40">
                        <td className={td}>
                          <Link
                            href={`/admin/organizations/${org.id}`}
                            className="flex flex-col gap-0.5 rounded-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                          >
                            <span className="font-medium text-foreground">
                              {displayName(org.nameEn, org.nameAr, locale)}
                            </span>
                            <span dir="ltr" className="numeric text-xs text-muted-foreground">
                              {org.slug}
                            </span>
                          </Link>
                        </td>
                        <td className={td}>
                          <StatusBadge status={org.status} label={tStatus(org.status)} />
                        </td>
                        <td className={td}>
                          <div className="flex flex-col gap-0.5">
                            <span className="text-sm text-foreground">
                              {sub
                                ? sub.bothModules
                                  ? tPlan("withBoth", { plan: planName(sub.plan) })
                                  : planName(sub.plan)
                                : "–"}
                            </span>
                            <span className="text-xs text-muted-foreground">
                              {org.billingCycle === "annual" ? t("cycleAnnual") : t("cycleMonthly")}
                            </span>
                          </div>
                        </td>
                        <td
                          className={cn(
                            td,
                            "numeric whitespace-nowrap text-xs text-muted-foreground"
                          )}
                        >
                          {org.currentPeriodStart || org.currentPeriodEnd
                            ? t("periodValue", {
                                start: formatDate(org.currentPeriodStart, locale),
                                end: formatDate(org.currentPeriodEnd, locale),
                              })
                            : "–"}
                        </td>
                        <td className={cn(td, "text-end")}>
                          {sub ? (
                            <div className="flex flex-col items-end gap-0.5">
                              <span className="numeric tabular-nums whitespace-nowrap text-foreground">
                                {perPeriod(sub.currentPriceBaisa, sub.billingCycle)}
                              </span>
                              {(sub.customPriceBaisa !== null || sub.legacyPriceUntil) && (
                                <span className="text-xs text-muted-foreground">
                                  {sub.legacyPriceUntil && sub.renewalPriceBaisa !== sub.currentPriceBaisa
                                    ? t("oldPriceUntil", { date: formatDate(sub.legacyPriceUntil, locale) })
                                    : t("agreedPrice")}
                                </span>
                              )}
                            </div>
                          ) : (
                            "–"
                          )}
                        </td>
                        <td className={cn(td, "text-end")}>
                          <span className="numeric tabular-nums whitespace-nowrap text-foreground">
                            {sub && (org.status === "active" || org.status === "past_due")
                              ? formatMoney(monthlyEquivalentBaisa(sub.currentPriceBaisa, sub.billingCycle), locale)
                              : "–"}
                          </span>
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
          )}
        </section>
      </div>
    </>
  )
}
