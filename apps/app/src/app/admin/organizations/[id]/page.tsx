import Link from "next/link"
import { notFound } from "next/navigation"
import { ArrowLeftIcon } from "lucide-react"
import { getTranslations } from "next-intl/server"

import {
  getOrganization,
  getSubscriptionTerms,
  listOrgInvoices,
  listRampUps,
  listSubscriptionMeters,
  parseCancellationReason,
  type SubscriptionStatus,
} from "@/components/admin/data"
import { CustomRateDialog } from "@/components/admin/custom-rate-dialog"
import { RampUpDialog } from "@/components/admin/ramp-up-dialog"
import {
  reactivateOrganization,
  setProductStatus,
  startImpersonation,
  suspendOrganization,
} from "@/components/admin/actions"
import { MarkPaidDialog } from "@/components/admin/mark-paid-dialog"
import { ReasonDialog } from "@/components/admin/reason-dialog"
import { InvoiceStatusBadge, StatusBadge } from "@/components/admin/status-badge"
import { Badge } from "@/components/ui/badge"
import { EmptyState } from "@/components/shared/empty-state"
import { PdfOptionsButton } from "@/components/shared/pdf-options-button"
import type { Locale } from "@/i18n/config"
import { resolveLocale } from "@/i18n/locale"
import { PRODUCT } from "@/lib/auth"
import { displayName, formatDate, formatMoney } from "@/lib/format"
import { cn } from "@/lib/utils"

export default async function AdminOrganizationDetailPage({
  params,
}: {
  params: Promise<{ id: string }>
}) {
  const { id } = await params
  const locale = (await resolveLocale()) as Locale
  const org = await getOrganization(id)
  if (!org) notFound()

  const [invoices, meters, terms, rampUps] = await Promise.all([
    listOrgInvoices(org.id),
    listSubscriptionMeters(),
    getSubscriptionTerms(org.id),
    listRampUps(),
  ])
  // 0066: this client's ramp-up, if one was ever granted (once, ever)
  const rampUp = rampUps?.find((r) => r.orgId === org.id) ?? null
  const tRamp = await getTranslations("admin.ramp")
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Muscat" }).format(new Date())
  // 0064: this client's meter — the count this month bills, the rate it got
  // (the private bracket, or an agreed rate) and the month it comes to.
  const meter = meters?.get(org.id) ?? null

  const t = await getTranslations("admin.detail")
  const tStatus = await getTranslations("admin.status")
  const tProductActions = await getTranslations("admin.productActions")
  const tActions = await getTranslations("admin.actions")
  const tImp = await getTranslations("admin.impersonate")
  const tInv = await getTranslations("admin.invoices")
  const tCancel = await getTranslations("admin.cancellations")

  const name = displayName(org.nameEn, org.nameAr, locale)
  const writable = org.status !== "read_only" && org.status !== "cancelled"

  // The frozen '<code> — <free text>' convention, parsed in the data layer; a
  // legacy value reads as "other" with the customer's own words kept whole.
  const cancellationReason = parseCancellationReason(org.cancellationReason)

  // Single product: the org's ONE workspace subscription is the property row in
  // org_products (the table stays as storage; the concept is org-level in the
  // UI). Any other historical rows are ignored rather than surfaced.
  const workspace = org.products.find((p) => p.product === PRODUCT) ?? null

  const tRate = await getTranslations("admin.rate")
  const facts: { label: string; value: string }[] = [
    {
      label: t("billedUnits"),
      value:
        meter && meter.liveActive !== meter.basisActive
          ? tRate("unitsToday", { counted: String(meter.basisActive), today: String(meter.liveActive) })
          : String(meter ? meter.basisActive : org.billedUnits),
    },
    {
      label: t("unitRate"),
      value: meter
        ? `${formatMoney(meter.rateBaisa, locale)} · ${tRate(meter.rateSource === "custom" ? "sourceCustom" : "sourceBracket")}`
        : formatMoney(org.unitRateBaisa, locale),
    },
    ...(meter ? [{ label: tRate("month"), value: formatMoney(meter.monthBaisa, locale) }] : []),
    {
      label: t("cycle"),
      value:
        org.billingCycle === "annual"
          ? tActions("cycleAnnual")
          : tActions("cycleMonthly"),
    },
    { label: t("created"), value: formatDate(org.createdAt, locale) },
    { label: t("trialEnds"), value: formatDate(org.trialEndsAt, locale) },
    { label: t("periodEnds"), value: formatDate(org.currentPeriodEnd, locale) },
    { label: t("graceEnds"), value: formatDate(org.gracePeriodEndsAt, locale) },
  ]

  // Read defensively (see getOrganization): pre-0041 the column is not there
  // and the fact simply does not render, the same as an org not cancelling.
  if (org.cancelAtPeriodEnd) {
    facts.push({
      label: t("cancellationRequested"),
      value: formatDate(org.cancellationRequestedAt, locale),
    })
  }

  return (
    <>
      <Link
        href="/admin/organizations"
        className="mb-4 inline-flex items-center gap-1.5 text-sm text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        <ArrowLeftIcon className="size-4 rtl:-scale-x-100" aria-hidden />
        {t("back")}
      </Link>

      <header className="flex flex-wrap items-start justify-between gap-4 pb-6">
        <div className="flex flex-col gap-2">
          <div className="flex flex-wrap items-center gap-3">
            <h1 className="heading text-xl">{name}</h1>
            <StatusBadge status={org.status} label={tStatus(org.status)} />
            {/* The 0041 standing intent: the org is still active and fully
                writable, but its term ends on purpose — the founder should
                see that before reading anything else on this page. Once the
                org IS cancelled the flag is history, and the status badge
                already says so — no double badge. */}
            {org.cancelAtPeriodEnd && org.status !== "cancelled" && (
              <Badge variant="overdue">{t("pendingCancel")}</Badge>
            )}
            {/* The WHY beside the badge (0042): the parsed reason code as its
                own quiet chip, with the customer's free text after it. Absent
                when no reason was recorded or the column is not there yet. */}
            {org.cancelAtPeriodEnd && cancellationReason && (
              <span className="flex flex-wrap items-center gap-1.5">
                <Badge variant="outline">
                  {tCancel(`reason_${cancellationReason.code}`)}
                </Badge>
                {cancellationReason.text && (
                  <span className="max-w-prose text-sm text-muted-foreground">
                    {cancellationReason.text}
                  </span>
                )}
              </span>
            )}
          </div>
          <span className="numeric text-sm text-muted-foreground">
            {org.slug}
          </span>
        </div>
        <div className="flex flex-wrap gap-2">
          {writable ? (
            <ReasonDialog
              triggerLabel={tActions("suspend")}
              triggerVariant="outline"
              title={tActions("suspendTitle")}
              body={tActions("suspendBody")}
              confirmLabel={tActions("suspend")}
              confirmVariant="destructive"
              reasonLabel={tActions("reason")}
              reasonPlaceholder={tActions("reasonPlaceholder")}
              action={suspendOrganization.bind(null, org.id)}
            />
          ) : (
            <ReasonDialog
              triggerLabel={tActions("reactivate")}
              triggerVariant="outline"
              title={tActions("reactivateTitle")}
              body={tActions("reactivateBody")}
              confirmLabel={tActions("reactivate")}
              reasonLabel={tActions("reason")}
              reasonPlaceholder={tActions("reasonPlaceholder")}
              action={reactivateOrganization.bind(null, org.id)}
            />
          )}
          <ReasonDialog
            triggerLabel={tImp("trigger")}
            triggerVariant="default"
            title={tImp("title")}
            body={tImp("body")}
            confirmLabel={tImp("start")}
            reasonLabel={tImp("reason")}
            reasonPlaceholder={tImp("reasonPlaceholder")}
            notice={tImp("notice")}
            action={startImpersonation.bind(null, org.id, org.slug)}
          />
        </div>
      </header>

      <div className="flex flex-col gap-8">
        {/* facts */}
        <section
          aria-label={t("summary")}
          className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4"
        >
          {facts.map((fact) => (
            <div
              key={fact.label}
              className="flex flex-col gap-1 rounded-lg border border-border bg-card px-4 py-3"
            >
              <span className="label-caps text-muted-foreground">
                {fact.label}
              </span>
              <span className="numeric tabular-nums text-sm text-foreground">
                {fact.value}
              </span>
            </div>
          ))}
        </section>

        {/* 0064: the agreed rate — a negotiated price outside the ladder,
            never without its reason. */}
        {terms && (
          <section aria-labelledby="admin-rate" className="flex flex-col gap-3">
            <div className="flex flex-wrap items-end justify-between gap-3">
              <div className="flex flex-col gap-1">
                <h2 id="admin-rate" className="heading text-base">
                  {tRate("sectionTitle")}
                </h2>
                <p className="text-sm text-muted-foreground">
                  {tRate("sectionBody", {
                    floor: formatMoney(terms.floorBaisa, locale),
                    cap: formatMoney(terms.capBaisa, locale),
                  })}
                </p>
              </div>
              <CustomRateDialog
                orgId={org.id}
                currentRateOmr={
                  terms.customRateBaisa === null ? "" : (terms.customRateBaisa / 1000).toFixed(3)
                }
                currentReason={terms.discountReason ?? ""}
                currentUntil={terms.customRateUntil ?? ""}
              />
            </div>
            <div className="flex flex-col gap-1 rounded-lg border border-border bg-card px-4 py-3">
              {terms.customRateBaisa === null ? (
                <span className="text-sm text-muted-foreground">{tRate("none")}</span>
              ) : (
                <>
                  <span className="numeric text-sm text-foreground">
                    {terms.customRateUntil
                      ? tRate("agreedUntil", {
                          rate: formatMoney(terms.customRateBaisa, locale),
                          until: formatDate(terms.customRateUntil, locale),
                        })
                      : tRate("agreedOpen", { rate: formatMoney(terms.customRateBaisa, locale) })}
                  </span>
                  {terms.discountReason && (
                    <span className="max-w-prose text-sm text-muted-foreground">{terms.discountReason}</span>
                  )}
                </>
              )}
            </div>
          </section>
        )}

        {/* 0066: the ramp-up offer — granted once, ever, from here only */}
        {rampUps && terms && (
          <section aria-labelledby="admin-ramp" className="flex flex-col gap-3">
            <div className="flex flex-wrap items-end justify-between gap-3">
              <div className="flex flex-col gap-1">
                <h2 id="admin-ramp" className="heading text-base">
                  {tRamp("sectionTitle")}
                </h2>
                <p className="text-sm text-muted-foreground">{tRamp("sectionBody")}</p>
              </div>
              {!rampUp && <RampUpDialog orgId={org.id} today={today} />}
            </div>
            <div className="flex flex-col gap-1 rounded-lg border border-border bg-card px-4 py-3">
              {rampUp ? (
                <>
                  <span className="numeric text-sm text-foreground">
                    {tRamp(`state.${rampUp.state}`, {
                      months: String(rampUp.months),
                      start: formatDate(rampUp.startedAt, locale),
                      until: formatDate(rampUp.fullPriceFrom, locale),
                    })}
                  </span>
                  {rampUp.savingBaisa !== null && (
                    <span className="numeric text-sm text-muted-foreground">
                      {tRamp("savingNow", { amount: formatMoney(rampUp.savingBaisa, locale) })}
                    </span>
                  )}
                  {rampUp.reason && (
                    <span className="max-w-prose text-sm text-muted-foreground">{rampUp.reason}</span>
                  )}
                </>
              ) : (
                <span className="text-sm text-muted-foreground">{tRamp("none")}</span>
              )}
            </div>
          </section>
        )}

        {/* owner contact: the person Lucent calls about this client — the
            0042 directory row, or the checkout request the org grew out of.
            Absent sources read as "nobody on record", never as an error. */}
        <section aria-labelledby="admin-owner" className="flex flex-col gap-3">
          <div className="flex flex-col gap-1">
            <h2 id="admin-owner" className="heading text-base">
              {t("ownerTitle")}
            </h2>
            <p className="text-sm text-muted-foreground">
              {t("ownerDescription")}
            </p>
          </div>
          <div className="flex flex-col gap-1 rounded-lg border border-border bg-card px-4 py-3">
            {org.ownerContact ? (
              <>
                {displayName(
                  org.ownerContact.name,
                  org.ownerContact.nameAr,
                  locale
                ) !== "" && (
                  <span className="text-sm font-medium text-foreground">
                    {displayName(
                      org.ownerContact.name,
                      org.ownerContact.nameAr,
                      locale
                    )}
                  </span>
                )}
                {/* An address and a number are latin-and-digits and must not
                    reorder under an RTL page direction. */}
                {org.ownerContact.email && (
                  <span dir="ltr" className="numeric text-sm text-foreground">
                    {org.ownerContact.email}
                  </span>
                )}
                {org.ownerContact.phone && (
                  <span dir="ltr" className="numeric text-sm text-foreground">
                    {org.ownerContact.phone}
                  </span>
                )}
                {org.ownerContact.source === "invited" && (
                  <span className="text-xs text-muted-foreground">
                    {t("ownerInvited")}
                  </span>
                )}
                {org.ownerContact.source === "checkout" && (
                  <span className="text-xs text-muted-foreground">
                    {t("ownerFromCheckout")}
                  </span>
                )}
              </>
            ) : (
              <span className="text-sm text-muted-foreground">
                {t("ownerNone")}
              </span>
            )}
          </div>
        </section>

        {/* workspace: ONE org-level switch. Storage is still the org_products
            row (by decree), but the admin surface frames it as the workspace
            itself, not a product in a catalogue. */}
        <section aria-labelledby="admin-workspace" className="flex flex-col gap-3">
          <div className="flex flex-col gap-1">
            <h2 id="admin-workspace" className="heading text-base">
              {t("productsTitle")}
            </h2>
            <p className="text-sm text-muted-foreground">
              {t("productsDescription")}
            </p>
          </div>

          {workspace === null ? (
            <EmptyState
              title={t("noProductsTitle")}
              body={t("noProductsBody")}
            />
          ) : (
            (() => {
              const live =
                workspace.status === "active" || workspace.status === "trial"
              const target: SubscriptionStatus = live ? "cancelled" : "active"
              return (
                <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-border bg-card px-4 py-3">
                  <StatusBadge
                    status={workspace.status}
                    label={tStatus(workspace.status)}
                  />
                  <ReasonDialog
                    triggerLabel={
                      live
                        ? tProductActions("disable")
                        : tProductActions("enable")
                    }
                    triggerVariant="outline"
                    triggerSize="sm"
                    title={
                      live
                        ? tProductActions("disableTitle")
                        : tProductActions("enableTitle")
                    }
                    body={
                      live
                        ? tProductActions("disableBody")
                        : tProductActions("enableBody")
                    }
                    confirmLabel={
                      live
                        ? tProductActions("disable")
                        : tProductActions("enable")
                    }
                    confirmVariant={live ? "destructive" : "default"}
                    reasonLabel={tActions("reason")}
                    reasonPlaceholder={tActions("reasonPlaceholder")}
                    action={setProductStatus.bind(null, org.id, PRODUCT, target)}
                  />
                </div>
              )
            })()
          )}
        </section>

        {/* invoices */}
        <section aria-labelledby="admin-invoices" className="flex flex-col gap-3">
          <div className="flex flex-col gap-1">
            <h2 id="admin-invoices" className="heading text-base">
              {t("invoicesTitle")}
            </h2>
            <p className="text-sm text-muted-foreground">
              {t("invoicesDescription")}
            </p>
          </div>

          {invoices.length === 0 ? (
            <EmptyState
              title={tInv("emptyTitle")}
              body={tInv("emptyBody")}
            />
          ) : (
            <div className="overflow-x-auto rounded-lg border border-border">
              <table className="w-full min-w-[40rem] border-collapse text-sm">
                <thead>
                  <tr>
                    <th scope="col" className={headCell}>
                      {tInv("number")}
                    </th>
                    <th scope="col" className={headCell}>
                      {tInv("period")}
                    </th>
                    <th scope="col" className={cn(headCell, "text-end")}>
                      {tInv("total")}
                    </th>
                    <th scope="col" className={headCell}>
                      {tInv("status")}
                    </th>
                    <th scope="col" className={cn(headCell, "text-end")}>
                      {tInv("pdf")}
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {invoices.map((invoice) => (
                    <tr key={invoice.id} className="hover:bg-accent/40">
                      <td className={cn(bodyCell, "numeric font-medium")}>
                        {invoice.invoiceNumber ?? "—"}
                      </td>
                      <td className={cn(bodyCell, "numeric whitespace-nowrap text-muted-foreground")}>
                        {formatDate(invoice.periodStart, locale)} –{" "}
                        {formatDate(invoice.periodEnd, locale)}
                      </td>
                      <td className={cn(bodyCell, "numeric tabular-nums text-end")}>
                        {formatMoney(invoice.totalBaisa, locale)}
                      </td>
                      <td className={bodyCell}>
                        <InvoiceStatusBadge
                          status={invoice.status}
                          label={tInv(`status_${invoice.status}`)}
                        />
                      </td>
                      <td className={cn(bodyCell, "text-end")}>
                        <div className="flex items-center justify-end gap-1">
                        {/* An invoice still asking for money can be settled by
                            hand — the bank-transfer path (§11). The RPC also
                            rolls the queued renewal's period forward, so the
                            one act both books the money and re-activates. */}
                        {(invoice.status === "sent" ||
                          invoice.status === "overdue") && (
                          <MarkPaidDialog
                            orgId={org.id}
                            invoiceId={invoice.id}
                            invoiceNumber={invoice.invoiceNumber}
                          />
                        )}
                        {/* The Lucent invoice PDF is served live by the billing
                            route at /admin/invoices/{id}/pdf (its own platform-
                            admin gate). It was a bare link, so the one document
                            in the app that goes to a paying CUSTOMER was also
                            the one with no way to choose its language.

                            It opens the shared options popover now, `float`
                            because this table declares `overflow-x-auto` and an
                            overflow on one axis makes the other `auto` too — an
                            in-flow panel would be clipped or would push a
                            scrollbar. The default is the CLIENT ORG's own
                            language, exactly what the route falls back to
                            (loadInvoicePdfData's clientLocale), read off the
                            organizations row this page already loads; a Lucent
                            operator previewing the other side moves the row. */}
                        <PdfOptionsButton
                          kind="admin-invoice"
                          size="sm"
                          float
                          defaultLang={org.defaultLanguage}
                          primary={{
                            href: `/admin/invoices/${invoice.id}/pdf`,
                            label: tInv("pdf"),
                          }}
                        />
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>

        <p className="max-w-prose text-xs text-muted-foreground">
          {t("activityNote")}
        </p>
      </div>
    </>
  )
}

const headCell =
  "border-b border-border bg-card px-3 py-2 text-start text-xs font-semibold text-muted-foreground"
const bodyCell = "border-b border-border px-3 py-2.5 align-middle"
