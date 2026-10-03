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
import {
  LIST_RATE_BAISA,
  meterMonth,
  paidMonths,
  type BillingCycle,
} from "@/lib/billing/pricing"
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
  billed_units?: number | string | null
  unit_rate_baisa?: number | string | null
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

/** 0064's public.subscription_meter(): this month's meter, and the next 1st's. */
type MeterRow = {
  basis_active: number
  live_active: number
  billed_archived: number | null
  live_archived: number
  counted_at: string | null
  rate_baisa: number
  rate_source: "bracket" | "custom"
  custom_rate_until: string | null
  next_rate_baisa: number
  floor_baisa: number
  cap_baisa: number
  month_baisa: number
  paid_months: number
  next_count_on: string
  rate_rise: boolean
  // 0066: the ramp-up offer
  counted_active?: number | null
  ramp_active?: boolean
  ramp_full_price_from?: string | null
  ramp_days_left?: number | null
  ramp_month_now?: number | null
  ramp_month_after?: number | null
  ramp_saving_baisa?: number | null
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

  // 0064: the meter, as the database runs it — this month's count, the rate it
  // got (bracket or agreed), the minimum and the maximum, and the next 1st.
  // Absent (a database before 0064, or no subscription row), the page prices
  // the billed count at list terms instead, as it always did.
  const { data: meterData } = await supabase.rpc("subscription_meter")
  const meter = (meterData as MeterRow | null) ?? null
  const units = meter ? num(meter.basis_active) : num(billing?.billed_units)
  // A demo office is a public showroom: without the meter it is priced at the
  // list rate, never a bracket (0065 does the same in SQL).
  const isDemo = (await getOrgContext())?.isDemo === true
  const fallback = isDemo ? meterMonth(units, { customRateBaisa: LIST_RATE_BAISA }) : meterMonth(units)
  const rateBaisa = meter ? num(meter.rate_baisa) : fallback.rateBaisa
  const monthBaisa = meter ? num(meter.month_baisa) : fallback.amountBaisa
  const floorBaisa = meter ? num(meter.floor_baisa) : fallback.floorBaisa
  const capBaisa = meter ? num(meter.cap_baisa) : fallback.capBaisa
  const subtotalBaisa = units * rateBaisa
  const periodBaisa = monthBaisa * (meter ? num(meter.paid_months) : paidMonths(cycle))
  const archivedUnits = meter ? num(meter.live_archived) : 0
  // 0041 may not be applied yet: an absent column simply reads "not cancelling".
  const pendingCancel = billing?.cancel_at_period_end === true
  const periodEndLabel = formatDate(billing?.current_period_end, locale)

  const canRenew = (status === "active" || status === "past_due") && !pendingCancel

  const facts: { label: string; value: string }[] = [
    {
      label: t("facts.cycle"),
      value: cycle === "annual" ? t("facts.cycleAnnual") : t("facts.cycleMonthly"),
    },
    {
      label: t("facts.activeUnits"),
      value:
        meter?.ramp_active && cycle === "monthly"
          ? t("facts.rampUnits", {
              earning: String(units),
              total: String(num(meter.counted_active ?? meter.live_active)),
            })
          : meter && num(meter.live_active) !== units
            ? t("facts.activeUnitsToday", { counted: String(units), today: String(num(meter.live_active)) })
            : String(units),
    },
    { label: t("facts.archivedUnits"), value: t("facts.archivedFree", { count: String(archivedUnits) }) },
    {
      label: t("facts.unitRate"),
      value:
        meter?.rate_source === "custom"
          ? t("facts.agreedRate", {
              rate: formatSubscriptionMoney(rateBaisa, locale),
              until: meter.custom_rate_until ? formatDate(meter.custom_rate_until, locale) : "—",
            })
          : formatSubscriptionMoney(rateBaisa, locale),
    },
    {
      label: t("facts.monthAmount"),
      value:
        subtotalBaisa < floorBaisa
          ? t("facts.minimumApplied", { amount: formatSubscriptionMoney(monthBaisa, locale) })
          : subtotalBaisa > capBaisa
            ? t("facts.maximumApplied", { amount: formatSubscriptionMoney(monthBaisa, locale) })
            : formatSubscriptionMoney(monthBaisa, locale),
    },
    {
      label: t("facts.periodAmount"),
      value: formatSubscriptionMoney(periodBaisa, locale),
    },
    {
      label: t("facts.limits"),
      value: `${formatSubscriptionMoney(floorBaisa, locale)} – ${formatSubscriptionMoney(capBaisa, locale)}`,
    },
    {
      label: t("facts.currentPeriod"),
      value: `${formatDate(billing?.current_period_start, locale)} – ${formatDate(billing?.current_period_end, locale)}`,
    },
    {
      label: status === "trial" ? t("facts.trialEnds") : t("facts.renews"),
      value: formatDate(
        status === "trial" ? billing?.trial_ends_at : billing?.current_period_end,
        locale
      ),
    },
  ]

  // Whether Lucent's own Tap account is wired up decides if "Pay online"
  // renders at all; without it, an open invoice carries the bank-transfer note.
  const payByCard = tapConfigured()
  // PayPal (0047) sits beside the card door, never instead of it; either one
  // being configured means an open invoice can be paid online.
  const payByPayPal = paypalConfigured()
  const payOnline = payByCard || payByPayPal
  const hasOpenInvoice = invoices.some((i) => PAYABLE.has(i.status))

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

          {/* 0064: the warning before a rate rises — the live count has
              fallen into a dearer bracket, so the next 1st's count prices every
              unit higher. Said in the brand's wash, the cancellation band's
              register: a fact to act on, not an alarm. */}
          {/* 0066: the ramp-up while it runs — and, in its last 30 days, the
              warning that keeps a bill that doubles from surprising anyone. */}
          {meter?.ramp_active && meter.ramp_full_price_from && (
            <p role="status" className="rounded-lg bg-brand-wash px-4 py-3 text-sm text-brand-ink">
              {num(meter.ramp_days_left) <= 30
                ? t("rampEnding", {
                    date: formatDate(meter.ramp_full_price_from, locale),
                    after: formatSubscriptionMoney(num(meter.ramp_month_after), locale),
                    now: formatSubscriptionMoney(num(meter.ramp_month_now), locale),
                  })
                : t(cycle === "annual" ? "rampActiveAnnual" : "rampActive", {
                    date: formatDate(meter.ramp_full_price_from, locale),
                    saving: formatSubscriptionMoney(num(meter.ramp_saving_baisa), locale),
                  })}
            </p>
          )}

          {meter?.rate_rise && (
            <p role="status" className="rounded-lg bg-brand-wash px-4 py-3 text-sm text-brand-ink">
              {t("rateRise", {
                count: String(num(meter.live_active)),
                rate: String(num(meter.next_rate_baisa)),
                date: formatDate(meter.next_count_on, locale),
              })}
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
            <SubscriptionActions canRenew={canRenew} periodEndLabel={periodEndLabel} />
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
