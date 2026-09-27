import { getTranslations } from "next-intl/server"

import { StatusChip, type StatusTone } from "@/components/ui/status-chip"
import { resolveLocale } from "@/i18n/locale"
import { formatDate, formatMoney, formatNumber } from "@/lib/format"
import { marketingSiteUrl, requirePartner, type PartnerStatus } from "@/lib/partners"

import { LinkCard } from "./link-card"
import { LiveRefresh } from "./live-refresh"

const TONE: Record<PartnerStatus, StatusTone> = {
  pending: "pending",
  ready: "cleared",
  paid: "neutral",
  void: "bounced",
}

/**
 * THE PARTNER'S DASHBOARD (0047) — the core screen of the referral programme.
 * Their link and code to share, what the link has done (clicks, signups,
 * clients who went yearly, lifetime earnings), what is owed split three ways
 * (pending, ready for payout, paid), every referral as it happened and every
 * payout Lucent made. Live: the page refreshes itself while it is open, so a
 * referral appears the moment the client reaches checkout.
 *
 * Everything here comes from public.affiliate_portal(), masked by the
 * database: a client is a first name and an office, never an email, a phone,
 * a unit count or what they pay.
 */
export default async function PartnerDashboardPage() {
  const [portal, locale, t] = await Promise.all([
    requirePartner(),
    resolveLocale(),
    getTranslations("partners.dashboard"),
  ])
  const { profile, stats, balances, referrals, payouts } = portal

  const link = `${marketingSiteUrl()}/?ref=${profile.code}`
  const firstName = profile.full_name.trim().split(/\s+/)[0]
  const owed = balances.pending_baisa + balances.eligible_baisa + balances.paid_baisa
  const share = (value: number) => (owed > 0 ? `${(value / owed) * 100}%` : "0%")

  const stat = (label: string, value: string) => (
    <div className="flex flex-col gap-1 rounded-card bg-card px-5 py-4">
      <span className="label-caps text-muted-foreground">{label}</span>
      <span className="numeric heading text-2xl tabular-nums">{value}</span>
    </div>
  )

  return (
    <div className="mx-auto flex w-full max-w-6xl flex-col gap-6 px-5 py-8 sm:px-8 sm:py-10">
      <LiveRefresh />

      <div className="flex flex-col gap-1.5">
        <h1 className="heading text-2xl sm:text-3xl">{t("greeting", { name: `⁨${firstName}⁩` })}</h1>
        <p className="text-sm text-muted-foreground">{t("subtitle")}</p>
      </div>

      {profile.status === "suspended" ? (
        <p role="status" className="rounded-card bg-overdue-surface px-5 py-3 text-sm text-overdue">
          {t("suspended")}
        </p>
      ) : null}

      <div className="grid gap-4 lg:grid-cols-3">
        <LinkCard
          className="lg:col-span-2"
          link={link}
          code={profile.code}
          labels={{
            title: t("link.title"),
            body: t("link.body"),
            code: t("link.code"),
            copyLink: t("link.copyLink"),
            copyCode: t("link.copyCode"),
            copied: t("link.copied"),
            whatsapp: t("link.whatsapp"),
            whatsappText: t("link.whatsappText", { link, code: profile.code }),
          }}
        />

        <section className="flex flex-col gap-4 rounded-card bg-card p-5">
          <h2 className="heading text-base">{t("balance.title")}</h2>
          <div className="flex h-2.5 overflow-hidden rounded-full bg-muted" aria-hidden>
            <span className="h-full bg-primary" style={{ width: share(balances.paid_baisa) }} />
            <span className="h-full bg-primary/55" style={{ width: share(balances.eligible_baisa) }} />
            <span className="h-full bg-primary/25" style={{ width: share(balances.pending_baisa) }} />
          </div>
          <dl className="flex flex-col gap-2.5 text-sm">
            {(
              [
                ["pending", balances.pending_baisa, "bg-primary/25"],
                ["ready", balances.eligible_baisa, "bg-primary/55"],
                ["paid", balances.paid_baisa, "bg-primary"],
              ] as const
            ).map(([key, value, swatch]) => (
              <div key={key} className="flex items-center justify-between gap-3">
                <dt className="flex items-center gap-2 text-muted-foreground">
                  <span aria-hidden className={`size-2.5 rounded-[3px] ${swatch}`} />
                  {t(`balance.${key}`)}
                </dt>
                <dd className="numeric font-medium tabular-nums" dir="ltr">
                  {formatMoney(value, locale)}
                </dd>
              </div>
            ))}
          </dl>
          <p className="text-xs text-muted-foreground">{t("balance.note")}</p>
        </section>
      </div>

      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        {stat(t("stats.clicks"), formatNumber(stats.clicks, locale))}
        {stat(t("stats.signups"), formatNumber(stats.signups, locale))}
        {stat(t("stats.converted"), formatNumber(stats.converted, locale))}
        {stat(t("stats.lifetime"), formatMoney(stats.lifetime_baisa, locale))}
      </div>

      <section className="flex flex-col gap-4 rounded-card bg-card p-5">
        <h2 className="heading text-base">{t("referrals.title")}</h2>
        {referrals.length === 0 ? (
          <div className="flex flex-col gap-3 py-4">
            <p className="font-medium">{t("empty.title")}</p>
            <ol className="flex list-decimal flex-col gap-1.5 ps-5 text-sm text-muted-foreground">
              <li>{t("empty.s1")}</li>
              <li>{t("empty.s2")}</li>
              <li>{t("empty.s3")}</li>
            </ol>
          </div>
        ) : (
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-hairline text-start text-xs text-muted-foreground">
                <th className="py-2 pe-3 text-start font-medium">{t("referrals.client")}</th>
                <th className="hidden py-2 pe-3 text-start font-medium sm:table-cell">{t("referrals.signedUp")}</th>
                <th className="py-2 pe-3 text-start font-medium">{t("referrals.status")}</th>
                <th className="py-2 pe-3 text-end font-medium">{t("referrals.commission")}</th>
                <th className="hidden py-2 text-end font-medium md:table-cell">{t("referrals.eligible")}</th>
              </tr>
            </thead>
            <tbody>
              {referrals.map((referral) => (
                <tr key={referral.id} className="border-b border-hairline last:border-0">
                  <td className="max-w-48 truncate py-3 pe-3">
                    {[referral.first_name, referral.office].filter(Boolean).join(" · ") || "—"}
                  </td>
                  <td className="hidden py-3 pe-3 text-muted-foreground sm:table-cell">
                    {formatDate(referral.signed_up_at, locale)}
                  </td>
                  <td className="py-3 pe-3">
                    <StatusChip status={TONE[referral.status]} label={t(`status.${referral.status}`)} />
                  </td>
                  <td className="numeric py-3 pe-3 text-end tabular-nums" dir="ltr">
                    {referral.commission_baisa === null ? "—" : formatMoney(referral.commission_baisa, locale)}
                  </td>
                  <td className="hidden py-3 text-end text-muted-foreground md:table-cell">
                    {referral.eligible_at ? formatDate(referral.eligible_at, locale) : "—"}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>

      <section className="flex flex-col gap-4 rounded-card bg-card p-5">
        <h2 className="heading text-base">{t("payouts.title")}</h2>
        {payouts.length === 0 ? (
          <p className="text-sm text-muted-foreground">{t("payouts.empty")}</p>
        ) : (
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-hairline text-xs text-muted-foreground">
                <th className="py-2 pe-3 text-start font-medium">{t("payouts.date")}</th>
                <th className="py-2 pe-3 text-end font-medium">{t("payouts.amount")}</th>
                <th className="hidden py-2 pe-3 text-start font-medium sm:table-cell">{t("payouts.method")}</th>
                <th className="py-2 text-start font-medium">{t("payouts.reference")}</th>
              </tr>
            </thead>
            <tbody>
              {payouts.map((payout) => (
                <tr key={payout.id} className="border-b border-hairline last:border-0">
                  <td className="py-3 pe-3">{formatDate(payout.paid_at, locale)}</td>
                  <td className="numeric py-3 pe-3 text-end tabular-nums" dir="ltr">
                    {formatMoney(payout.amount_baisa, locale)}
                  </td>
                  <td className="hidden py-3 pe-3 text-muted-foreground sm:table-cell">
                    {t(`payouts.methods.${payout.method}`)}
                  </td>
                  <td className="max-w-40 truncate py-3 text-muted-foreground" dir="ltr">
                    {payout.reference ?? "—"}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>
    </div>
  )
}
