import { BadgeCheckIcon, MousePointerClickIcon, UserPlusIcon, WalletIcon } from "lucide-react"
import { getTranslations } from "next-intl/server"

import { OverviewDonut } from "@/components/admin/overview-donut"
import { StatCard } from "@/components/property/dashboard/kpi/stat-card"
import { DashCard, DashCardHeader, SeeAll } from "@/components/property/dashboard/shell/card"
import { resolveLocale } from "@/i18n/locale"
import { formatMoney, formatNumber } from "@/lib/format"
import { marketingSiteUrl, requirePartner } from "@/lib/partners"

import { LinkCard } from "./link-card"
import { LiveRefresh } from "./live-refresh"
import { ReferralsTable } from "./registers"

/** How many referrals the dashboard's card shows before "See all". */
const RECENT = 5

/**
 * THE PARTNER'S DASHBOARD (0047), drawn as the office's own dashboard draws
 * itself (founder, 2026-09-27): the greeting lives in the shell's header, and
 * the page is bands of dashboard cards on the canvas at its 12px gutter —
 *
 *   1. four stat cards in the dashboard's anatomy (tinted circle, title,
 *      figure, the line saying what the figure counts);
 *   2. the link card beside the earnings ring (the platform's donut, the
 *      same one the command centre and the reports draw);
 *   3. the latest referrals, with "See all" into the full register.
 *
 * Live: the page re-reads itself while it is open, so a referral appears the
 * moment the client reaches checkout. Everything comes from
 * public.affiliate_portal(), masked by the database: a client is a first name
 * and an office, never an email, a phone, a unit count or what they pay.
 */
export default async function PartnerDashboardPage() {
  const [portal, locale, t] = await Promise.all([
    requirePartner(),
    resolveLocale(),
    getTranslations("partners.dashboard"),
  ])
  const { profile, stats, balances, referrals } = portal

  const link = `${marketingSiteUrl()}/?ref=${profile.code}`
  const money = (baisa: number) => formatMoney(baisa, locale)
  const numberTag = locale === "ar" ? "ar-OM-u-nu-latn" : "en-OM"
  const compact = (baisa: number) =>
    new Intl.NumberFormat(numberTag, { notation: "compact", maximumFractionDigits: 1 }).format(baisa / 1000)
  const earned = balances.pending_baisa + balances.eligible_baisa + balances.paid_baisa

  return (
    <div className="flex w-full flex-col gap-3">
      <LiveRefresh />
      {/* The chrome prints the greeting; the document keeps its heading. */}
      <h1 className="sr-only">{t("title")}</h1>

      {profile.status === "suspended" ? (
        <p role="status" className="rounded-card bg-overdue-surface px-5 py-3 text-sm text-overdue">
          {t("suspended")}
        </p>
      ) : null}

      {/* ── 1 · the four figures ─────────────────────────────────────────── */}
      <section aria-labelledby="partner-stats-heading">
        <h2 id="partner-stats-heading" className="sr-only">
          {t("stats.heading")}
        </h2>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
          <StatCard
            label={t("stats.clicks")}
            value={formatNumber(stats.clicks, locale)}
            Icon={MousePointerClickIcon}
            tone="tosca"
            caption={t("stats.clicksCaption")}
          />
          <StatCard
            label={t("stats.signups")}
            value={formatNumber(stats.signups, locale)}
            href="/partners/referrals"
            Icon={UserPlusIcon}
            tone="purple"
            caption={t("stats.signupsCaption")}
          />
          <StatCard
            label={t("stats.converted")}
            value={formatNumber(stats.converted, locale)}
            href="/partners/referrals"
            Icon={BadgeCheckIcon}
            tone="green"
            caption={t("stats.convertedCaption")}
          />
          <StatCard
            label={t("stats.lifetime")}
            value={money(stats.lifetime_baisa)}
            href="/partners/payouts"
            Icon={WalletIcon}
            tone="beige"
            caption={t("stats.lifetimeCaption")}
          />
        </div>
      </section>

      {/* ── 2 · the link, beside the earnings ring ───────────────────────── */}
      <div className="grid grid-cols-1 items-stretch gap-3 xl:grid-cols-3">
        <LinkCard
          className="xl:col-span-2"
          link={link}
          code={profile.code}
          labels={{
            title: t("link.title"),
            body: t("link.body"),
            link: t("link.linkLabel"),
            code: t("link.code"),
            copyLink: t("link.copyLink"),
            copy: t("link.copy"),
            copyCode: t("link.copyCode"),
            copied: t("link.copied"),
            whatsapp: t("link.whatsapp"),
            whatsappText: t("link.whatsappText", { link, code: profile.code }),
            window: t("link.window"),
          }}
        />

        <DashCard as="section" aria-labelledby="partner-earnings-heading" className="gap-3 p-5">
          <DashCardHeader
            id="partner-earnings-heading"
            title={t("balance.title")}
            action={
              portal.payouts.length > 0 ? (
                <SeeAll href="/partners/payouts" label={t("balance.seePayouts")} />
              ) : undefined
            }
          />
          {/* The legend keeps a wider floor here than the house ring asks for
              (176px, not 136), so on a narrow card it drops under the ring
              with the full width to spend instead of truncating its names —
              the same wrap the ring already makes, one step sooner. */}
          <div className="[&_ul]:min-w-44">
            <OverviewDonut
              slices={[
              {
                key: "pending",
                label: t("balance.pending"),
                value: balances.pending_baisa,
                valueText: money(balances.pending_baisa),
              },
              {
                key: "ready",
                /* the legend is a narrow column beside the ring: the short word */
                label: t("balance.readyShort"),
                value: balances.eligible_baisa,
                valueText: money(balances.eligible_baisa),
              },
              {
                key: "paid",
                label: t("balance.paid"),
                value: balances.paid_baisa,
                valueText: money(balances.paid_baisa),
              },
            ]}
            total={compact(earned)}
            totalExact={money(earned)}
            totalUnit="OMR"
            totalLabel={t("balance.total")}
            summaryLabel={t("balance.aria", {
              pending: money(balances.pending_baisa),
              ready: money(balances.eligible_baisa),
              paid: money(balances.paid_baisa),
            })}
            emptyCenter={formatNumber(0, locale)}
            emptyAria={t("balance.emptyAria")}
            emptyCaption={t("balance.empty")}
            />
          </div>
          <p className="text-xs text-muted-foreground">{t("balance.note")}</p>
        </DashCard>
      </div>

      {/* ── 3 · the latest referrals ─────────────────────────────────────── */}
      <DashCard as="section" aria-labelledby="partner-recent-heading" className="gap-3 p-5">
        <DashCardHeader
          id="partner-recent-heading"
          title={t("recent.title")}
          action={
            referrals.length > 0 ? (
              <SeeAll href="/partners/referrals" label={t("recent.seeAll")} />
            ) : undefined
          }
        />
        {referrals.length === 0 ? (
          <div className="flex flex-col gap-3 py-2">
            <p className="text-base text-foreground">{t("empty.title")}</p>
            <ol className="flex flex-col gap-2.5">
              {(["s1", "s2", "s3"] as const).map((step, index) => (
                <li key={step} className="flex items-start gap-3 text-sm text-muted-foreground">
                  <span
                    aria-hidden
                    className="numeric flex size-6 shrink-0 items-center justify-center rounded-full bg-brand-wash text-xs font-medium text-brand-ink"
                  >
                    {index + 1}
                  </span>
                  <span className="pt-0.5">{t(`empty.${step}`)}</span>
                </li>
              ))}
            </ol>
          </div>
        ) : (
          <ReferralsTable referrals={referrals.slice(0, RECENT)} locale={locale} inCard />
        )}
      </DashCard>
    </div>
  )
}
