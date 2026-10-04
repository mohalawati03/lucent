import type { Metadata } from "next"
import { notFound } from "next/navigation"
import { getTranslations } from "next-intl/server"

import {
  ResumeButton,
  SubscriptionActions,
} from "@/components/settings/subscription-actions"
import { EmptyState } from "@/components/shared/empty-state"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { StatusChip } from "@/components/ui/status-chip"
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table"
import type { Locale } from "@/i18n/config"
import { resolveLocale } from "@/i18n/locale"
import { getSessionUser, hasProductRole, requireProductRole } from "@/lib/auth"
import {
  formatSubscriptionMoney,
  invoiceStatusTone,
  subscriptionStatusTone,
} from "@/lib/billing/display"
import { isPlan, type BillingCycle, type Plan } from "@/lib/billing/pricing"
import { paypalConfigured } from "@/lib/billing/paypal"
import { tapConfigured } from "@/lib/billing/subscription-tap"
import { formatDate } from "@/lib/format"
import { getOrgContext } from "@/lib/org"
import { createServerSupabase } from "@/lib/supabase/server"

/**
 * The browser-tab title. For anyone but the owner the page 404s, and the 404
 * must not confirm the tab exists — so the title is the tab's name only for
 * the owner, and the plain settings title for everyone else.
 */
export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("property.settings")
  const user = await getSessionUser()
  const isOwner = user != null && hasProductRole(user, "property", "owner")
  return { title: isOwner ? t("tabs.subscription") : t("title") }
}

/** What org_billing exposes today, with 0041's columns held as optional. */
type BillingRow = {
  subscription_status?: string | null
  billing_cycle?: string | null
  trial_ends_at?: string | null
  current_period_start?: string | null
  current_period_end?: string | null
  cancel_at_period_end?: boolean | null
  cancellation_requested_at?: string | null
}

type InvoiceRow = {
  id: string
  invoice_number: string | null
  period_start: string | null
  period_end: string | null
  total_baisa: number | string | null
  status: string
  issued_at: string | null
}

/** 0071's org_product_billing: the plan, its price, and the price the next invoice bills. */
type PlanRow = {
  plan?: string | null
  both_modules?: boolean | null
  price_baisa?: number | string | null
  custom_price_baisa?: number | string | null
  legacy_price_until?: string | null
  current_price_baisa?: number | string | null
  renewal_price_baisa?: number | string | null
}

const num = (v: number | string | null | undefined): number => {
  const n = Number(v ?? 0)
  return Number.isFinite(n) ? n : 0
}

/** Invoice states that still want money — the only ones "Pay online" offers. */
const PAYABLE = new Set(["sent", "overdue"])

/**
 * The owner's Subscription tab (§11): the plan's facts, the renew / cancel /
 * resume acts, and Lucent's invoices to this office. Owner only — the
 * subscription is the owner's commercial relationship with Lucent (§2) — and
 * every read runs under the SESSION client, so RLS decides visibility:
 * org_billing already answers only for the caller's own org and role, and
 * subscription_invoices carries its owner-select policy.
 *
 * PRE-0041 the page still stands whole: org_billing and subscription_invoices
 * exist since 0003/0006, so the facts and the table render; the cancel columns
 * are read defensively off `select("*")` (absent reads as "no cancellation
 * pending"), and the three actions degrade to a quiet "not available yet"
 * toast inside actions.ts.
 */
export default async function SubscriptionSettingsPage({
  searchParams,
}: {
  searchParams: Promise<{ notice?: string }>
}) {
  const user = await requireProductRole("property", "manager")
  if (!hasProductRole(user, "property", "owner")) notFound()

  const [{ notice }, locale, t] = await Promise.all([
    searchParams,
    resolveLocale() as Promise<Locale>,
    getTranslations("property.settings.subscription"),
  ])

  const supabase = await createServerSupabase()

  // select("*") on purpose, not a column list: the view gains
  // cancel_at_period_end + cancellation_requested_at with 0041, and naming
  // them against the older view would 400 the whole page. The star returns
  // whatever the deployed view carries; the row type holds the rest optional.
  const { data: billingData } = await supabase
    .from("org_billing")
    .select("*")
    .eq("id", user.orgId)
    .maybeSingle()
  const billing = (billingData as BillingRow | null) ?? null

  // Scoped by org even though RLS already narrows the owner: the platform-admin
  // SELECT policy on subscription_invoices would otherwise hand an admin who is
  // also signed into a workspace the whole estate's ledger on this page.
  const { data: invoiceData } = await supabase
    .from("subscription_invoices")
    .select(
      "id, invoice_number, period_start, period_end, total_baisa, status, issued_at"
    )
    .eq("org_id", user.orgId)
    .order("issued_at", { ascending: false, nullsFirst: false })
  const invoices = (invoiceData as InvoiceRow[] | null) ?? []

  const status = billing?.subscription_status ?? "trial"
  const cycle: BillingCycle =
    billing?.billing_cycle === "annual" ? "annual" : "monthly"

  // 0071: the plan and its price, as the invoice will bill it.
  const { data: planData } = await supabase
    .from("org_product_billing")
    .select("*")
    .eq("org_id", user.orgId)
    .eq("product", "property")
    .maybeSingle()
  const planRow = (planData as PlanRow | null) ?? null
  const plan: Plan = isPlan(planRow?.plan) ? planRow.plan : "rental"
  const isDemo = (await getOrgContext())?.isDemo === true
  const priceBaisa = num(planRow?.current_price_baisa ?? planRow?.price_baisa)
  const renewalBaisa = num(planRow?.renewal_price_baisa ?? priceBaisa)
  const listBaisa = num(planRow?.price_baisa)
  const agreed = planRow?.custom_price_baisa != null
  const oldTermsUntil =
    planRow?.legacy_price_until && renewalBaisa !== priceBaisa ? planRow.legacy_price_until : null

  // 0041 may not be applied yet: an absent column simply reads "not cancelling".
  const pendingCancel = billing?.cancel_at_period_end === true
  const periodEndLabel = formatDate(billing?.current_period_end, locale)
  // A free week has no paid period: it is a trial while it runs, and a
  // read-only office with no period once it has run out (0071).
  const inFreeWeek = status === "trial" || (status === "read_only" && !billing?.current_period_end)

  const priceText = (baisa: number) =>
    t(cycle === "annual" ? "facts.priceAnnual" : "facts.priceMonthly", {
      amount: formatSubscriptionMoney(baisa, locale),
    })

  const facts: { label: string; value: string }[] = [
    {
      label: t("facts.plan"),
      value: planRow?.both_modules
        ? t("facts.planWithBoth", { plan: t(`facts.plan_${plan}`) })
        : t(`facts.plan_${plan}`),
    },
    {
      label: t("facts.cycle"),
      value: cycle === "annual" ? t("facts.cycleAnnual") : t("facts.cycleMonthly"),
    },
    {
      label: t("facts.price"),
      value: oldTermsUntil
        ? t("facts.oldTerms", {
            price: priceText(priceBaisa),
            date: formatDate(oldTermsUntil, locale),
            next: formatSubscriptionMoney(renewalBaisa, locale),
          })
        : agreed
          ? t("facts.agreedPrice", { price: priceText(priceBaisa) })
          : priceText(priceBaisa || listBaisa),
    },
    inFreeWeek
      ? { label: t("facts.trialEnds"), value: formatDate(billing?.trial_ends_at, locale) }
      : {
          label: t("facts.currentPeriod"),
          value: `${formatDate(billing?.current_period_start, locale)} – ${formatDate(billing?.current_period_end, locale)}`,
        },
    ...(inFreeWeek ? [] : [{ label: t("facts.renews"), value: formatDate(billing?.current_period_end, locale) }]),
  ]

  // Whether Lucent's own Tap account is wired up decides if "Pay online"
  // renders at all; without it, an open invoice carries the bank-transfer note.
  const payByCard = tapConfigured()
  // PayPal (0047) sits beside the card door, never instead of it; either one
  // being configured means an open invoice can be paid online.
  const payByPayPal = paypalConfigured()
  const payOnline = payByCard || payByPayPal
  const hasOpenInvoice = invoices.some((i) => PAYABLE.has(i.status))
  const canRenew = (status === "active" || status === "past_due") && !pendingCancel
  // the first invoice of a free week, once — after that the table's Pay button
  const canSubscribe = inFreeWeek && !hasOpenInvoice && !isDemo

  // The quiet, dismiss-less banners the pay routes redirect back to. A wrong
  // param renders nothing rather than an empty band.
  const banner =
    notice === "paid" ? (
      <p
        role="status"
        className="rounded-lg bg-cleared-surface px-4 py-3 text-sm text-cleared"
      >
        {t("notices.paid")}
      </p>
    ) : notice === "paidPending" ? (
      <p
        role="status"
        className="rounded-lg bg-pending-surface px-4 py-3 text-sm text-pending"
      >
        {t("notices.paidPending")}
      </p>
    ) : notice === "payFailed" ? (
      <p
        role="status"
        className="rounded-lg bg-destructive/10 px-4 py-3 text-sm text-destructive-ink"
      >
        {t("notices.payFailed")}
      </p>
    ) : notice === "payUnavailable" || notice === "notPayable" || notice === "demoPay" ? (
      <p
        role="status"
        className="rounded-lg bg-card px-4 py-3 text-sm text-muted-foreground"
      >
        {t(
          notice === "notPayable"
            ? "notices.notPayable"
            : notice === "demoPay"
              ? "notices.demoPay"
              : "notices.payUnavailable"
        )}
      </p>
    ) : null

  return (
    <div className="flex flex-col gap-8">
      {banner}

      {/* FLAT (founder note 40), like every settings card: a borderless plane. */}
      <Card className="[--card-spacing:--spacing(6)] shadow-none">
        <CardHeader className="flex-row flex-wrap items-center justify-between gap-3">
          <CardTitle className="text-sm">{t("planTitle")}</CardTitle>
          <StatusChip
            status={subscriptionStatusTone(status)}
            label={t(`status.${status}`)}
          />
        </CardHeader>
        <CardContent className="flex flex-col gap-6">
          <dl className="grid grid-cols-2 gap-x-4 gap-y-4 sm:grid-cols-3">
            {facts.map((fact) => (
              <div key={fact.label} className="flex flex-col gap-1">
                <dt className="text-xs text-muted-foreground">{fact.label}</dt>
                {/* dir="ltr": dates and money are latin-and-digits and must not
                    reorder under an RTL paragraph direction. */}
                <dd className="numeric text-sm text-foreground" dir="ltr">
                  {fact.value}
                </dd>
              </div>
            ))}
          </dl>

          {/* 0071: the free week — running, or run out and read-only until the
              first invoice is paid. Said in the brand's wash, the cancellation
              band's register: a fact to act on, not an alarm. */}
          {inFreeWeek && (
            <p role="status" className="rounded-lg bg-brand-wash px-4 py-3 text-sm text-brand-ink">
              {status === "trial"
                ? t.rich("freeWeek", {
                    date: formatDate(billing?.trial_ends_at, locale),
                    price: priceText(priceBaisa || listBaisa),
                    d: (chunks) => <span dir="ltr">{chunks}</span>,
                  })
                : t("freeWeekEnded")}
            </p>
          )}
          {status === "read_only" && !inFreeWeek && (
            <p role="status" className="rounded-lg bg-brand-wash px-4 py-3 text-sm text-brand-ink">
              {t("readOnlyUntilPaid")}
            </p>
          )}

          {pendingCancel ? (
            /* The scheduled end, said in the brand's own wash — a fact band,
               not an alarm — with the way back standing right inside it. */
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg bg-brand-wash px-4 py-3">
              <p className="text-sm text-brand-ink">
                {t.rich("endsNotice", {
                  date: periodEndLabel,
                  d: (chunks) => <span dir="ltr">{chunks}</span>,
                })}
              </p>
              <ResumeButton />
            </div>
          ) : (
            <SubscriptionActions
              canRenew={canRenew}
              canSubscribe={canSubscribe}
              canCancel={!inFreeWeek}
              periodEndLabel={periodEndLabel}
            />
          )}
        </CardContent>
      </Card>

      {/* Its own section rather than a nested Card: a plane-surface table IS
          the settings card, and a card inside a card would draw two surfaces. */}
      <section className="flex flex-col gap-3" aria-labelledby="subscription-invoices">
        <h2 id="subscription-invoices" className="heading text-sm">
          {t("invoices.title")}
        </h2>
        {invoices.length === 0 ? (
          <EmptyState
            title={t("invoices.emptyTitle")}
            body={t("invoices.emptyBody")}
          />
        ) : (
          <Table label={t("invoices.title")} minWidth="38rem" surface="plane">
            <TableHeader>
              <TableRow interactive={false}>
                <TableHead>{t("invoices.number")}</TableHead>
                <TableHead>{t("invoices.period")}</TableHead>
                <TableHead money>{t("invoices.total")}</TableHead>
                <TableHead>{t("invoices.status")}</TableHead>
                <TableHead className="max-lg:hidden">{t("invoices.issued")}</TableHead>
                <TableHead align="end">{t("invoices.actions")}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {invoices.map((invoice) => (
                <TableRow key={invoice.id} interactive={false}>
                  <TableCell numeric className="font-medium">
                    {invoice.invoice_number ?? "—"}
                  </TableCell>
                  {/* The period may break between its two dates (never inside
                      one) so the table fits an iPad without clipping. */}
                  <TableCell numeric muted>
                    <span dir="ltr">
                      <span className="whitespace-nowrap">
                        {formatDate(invoice.period_start, locale)} –
                      </span>{" "}
                      <span className="whitespace-nowrap">
                        {formatDate(invoice.period_end, locale)}
                      </span>
                    </span>
                  </TableCell>
                  <TableCell money>
                    <span dir="ltr">
                      {formatSubscriptionMoney(num(invoice.total_baisa), locale)}
                    </span>
                  </TableCell>
                  <TableCell>
                    <StatusChip
                      status={invoiceStatusTone(invoice.status)}
                      label={t(`invoices.status_${invoice.status}`)}
                    />
                  </TableCell>
                  <TableCell numeric nowrap muted className="max-lg:hidden">
                    <span dir="ltr">{formatDate(invoice.issued_at, locale)}</span>
                  </TableCell>
                  <TableCell align="end">
                    <div className="flex flex-wrap items-center justify-end gap-1">
                      {/* A route handler, not a page: a plain anchor, opened
                          beside the workspace like every other PDF. */}
                      <Button asChild variant="ghost" size="sm">
                        <a
                          href={`/settings/subscription/invoices/${invoice.id}/pdf`}
                          target="_blank"
                          rel="noopener"
                        >
                          {t("invoices.pdf")}
                        </a>
                      </Button>
                      {payByCard && PAYABLE.has(invoice.status) && (
                        <Button asChild variant="outline" size="sm">
                          <a href={`/settings/subscription/invoices/${invoice.id}/pay`}>
                            {t("invoices.pay")}
                          </a>
                        </Button>
                      )}
                      {payByPayPal && PAYABLE.has(invoice.status) && (
                        <Button asChild variant="outline" size="sm">
                          <a href={`/settings/subscription/invoices/${invoice.id}/pay?method=paypal`}>
                            {t("invoices.payPayPal")}
                          </a>
                        </Button>
                      )}
                    </div>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}

        {/* No gateway wired up but money is owed: say once, quietly, how it
            actually gets settled — the office is never left staring at an
            open invoice with no way to act on it. */}
        {!payOnline && hasOpenInvoice && (
          <p className="text-xs text-muted-foreground">
            {t("invoices.bankTransferNote")}
          </p>
        )}
      </section>
    </div>
  )
}
