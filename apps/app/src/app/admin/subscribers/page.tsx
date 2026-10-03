import Link from "next/link"
import { getTranslations } from "next-intl/server"

import {
  listCheckoutRequests,
  listOrganizations,
  listRampUps,
  listSubscriptionMeters,
  type CheckoutRequestRecord,
} from "@/components/admin/data"
import { RampUpsSection } from "@/components/admin/ramp-ups-section"
import { RevenueBrackets } from "@/components/admin/revenue-brackets"
import { DismissRequestDialog } from "@/components/admin/dismiss-request-dialog"
import { ProvisionRequestDialog } from "@/components/admin/provision-request-dialog"
import { StatusBadge } from "@/components/admin/status-badge"
import { EmptyState } from "@/components/shared/empty-state"
import { PageHeader } from "@/components/shared/page-header"
import { Badge } from "@/components/ui/badge"
import type { Locale } from "@/i18n/config"
import { resolveLocale } from "@/i18n/locale"
import { paidMonths, subscriptionLineBaisa } from "@/lib/billing/pricing"
import { publicEnv } from "@/lib/env"
import { displayName, formatDate, formatMoney } from "@/lib/format"
import { cn } from "@/lib/utils"

/**
 * The Subscribers view (§11): the commercial funnel on one page. The top half
 * is the website's checkout requests — people asking to come onto Lucent, read
 * defensively because their table arrives with migration 0038 and this page
 * must stand quietly before that migration is applied. The bottom half is the
 * existing subscriptions off the org billing views, the same source the
 * organisations register reads.
 *
 * Every amount on this page is COMPUTED through lib/billing/pricing rather
 * than re-derived locally, so the figure beside a request or a subscription is
 * the same figure the ledger would invoice — the module's whole reason to
 * exist. With 0041 the rows carry actions at last: a 'requested' row can be
 * PROVISIONED (the same path the payment webhook takes, through
 * provision_subscription) or DISMISSED, and a 'provisioned' one links to the
 * organisation it became.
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

  const [requests, orgs, meters, rampUps] = await Promise.all([
    listCheckoutRequests(),
    listOrganizations(),
    listSubscriptionMeters(),
    listRampUps(),
  ])

  // The address a requested slug would resolve to, shown whole so the founder
  // reads what the customer will actually type.
  const rootDomain = publicEnv().rootDomain

  const units = (n: number) =>
    new Intl.NumberFormat(locale === "ar" ? "ar-OM-u-nu-latn" : "en-OM").format(n)

  const amountFor = (n: number, cycle: "monthly" | "annual") =>
    t(cycle === "annual" ? "totalPerYear" : "totalPerMonth", {
      amount: formatMoney(subscriptionLineBaisa(n, cycle), locale),
    })
  // A live subscription is priced off its meter (0064): its bracket or agreed
  // rate, the minimum and the maximum, for one term. A request is priced at
  // list terms — it has no meter yet.
  const termFor = (orgId: string, n: number, cycle: "monthly" | "annual") => {
    const meter = meters?.get(orgId)
    if (!meter) return amountFor(n, cycle)
    return t(cycle === "annual" ? "totalPerYear" : "totalPerMonth", {
      amount: formatMoney(meter.monthBaisa * paidMonths(cycle), locale),
    })
  }

  const requestStatus = (request: CheckoutRequestRecord) => {
    const known = REQUEST_STATUS[request.status.toLowerCase()]
    return (
      <Badge variant={known?.variant ?? "outline"}>
        {known ? t(known.key) : request.status}
      </Badge>
    )
  }

  return (
    <>
      <PageHeader title={t("title")} description={t("description")} />

      <div className="flex flex-col gap-10">
        {/* 0064: MRR against the goals, and the private rate ladder */}
        {meters && <RevenueBrackets meters={[...meters.values()]} locale={locale} />}

        {/* 0066: the ramp-up offers and whether they keep clients */}
        {rampUps && <RampUpsSection rampUps={rampUps} locale={locale} />}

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
                      {t("colUnits")}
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
                        <span className="text-xs text-muted-foreground">
                          {request.cycle === "annual"
                            ? t("planAnnual")
                            : t("planMonthly")}
                        </span>
                      </td>
                      <td className={cn(td, "text-end")}>
                        <span className="numeric tabular-nums text-foreground">
                          {units(request.units)}
                        </span>
                      </td>
                      <td className={cn(td, "text-end")}>
                        <span className="numeric tabular-nums whitespace-nowrap text-foreground">
                          {amountFor(request.units, request.cycle)}
                        </span>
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
                              units={request.units}
                              cycle={request.cycle}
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
              <table className="w-full min-w-[52rem] border-collapse text-sm">
                <thead>
                  <tr>
                    <th scope="col" className={th}>
                      {t("colOrg")}
                    </th>
                    <th scope="col" className={th}>
                      {t("colStatus")}
                    </th>
                    <th scope="col" className={th}>
                      {t("colCycle")}
                    </th>
                    <th scope="col" className={cn(th, "text-end")}>
                      {t("colBilledUnits")}
                    </th>
                    <th scope="col" className={th}>
                      {t("colPeriod")}
                    </th>
                    <th scope="col" className={cn(th, "text-end")}>
                      {t("colAmount")}
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {orgs.map((org) => (
                    <tr key={org.id} className="hover:bg-accent/40">
                      <td className={td}>
                        <div className="flex flex-col gap-0.5">
                          <span className="font-medium text-foreground">
                            {displayName(org.nameEn, org.nameAr, locale)}
                          </span>
                          <span className="numeric text-xs text-muted-foreground">
                            {org.slug}
                          </span>
                        </div>
                      </td>
                      <td className={td}>
                        <StatusBadge
                          status={org.status}
                          label={tStatus(org.status)}
                        />
                      </td>
                      <td className={td}>
                        <span className="text-xs text-muted-foreground">
                          {org.billingCycle === "annual"
                            ? t("cycleAnnual")
                            : t("cycleMonthly")}
                        </span>
                      </td>
                      <td className={cn(td, "text-end")}>
                        <span className="numeric tabular-nums text-foreground">
                          {units(org.billedUnits)}
                        </span>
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
                        <span className="numeric tabular-nums whitespace-nowrap text-foreground">
                          {termFor(org.id, org.billedUnits, org.billingCycle)}
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      </div>
    </>
  )
}
