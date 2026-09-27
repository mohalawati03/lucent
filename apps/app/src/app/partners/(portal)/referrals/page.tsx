import type { Metadata } from "next"
import { getTranslations } from "next-intl/server"

import { PortalEmpty } from "@/components/portal/portal-empty"
import { resolveLocale } from "@/i18n/locale"
import { requirePartner } from "@/lib/partners"

import { LiveRefresh } from "../live-refresh"
import { ReferralsTable } from "../registers"

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("partners.nav")
  return { title: t("referrals") }
}

/**
 * Every referral the partner's link or code has brought, as a register on the
 * canvas — the shell's header names the page, so the page is the table. Live,
 * like the dashboard: a new referral appears while the page is open.
 */
export default async function PartnerReferralsPage() {
  const [portal, locale, t] = await Promise.all([
    requirePartner(),
    resolveLocale(),
    getTranslations("partners.dashboard"),
  ])

  return (
    <div className="flex w-full flex-col gap-3">
      <LiveRefresh />
      <h1 className="sr-only">{t("referrals.title")}</h1>
      {portal.referrals.length === 0 ? (
        <PortalEmpty title={t("referrals.emptyTitle")} body={t("referrals.emptyBody")} />
      ) : (
        <ReferralsTable referrals={portal.referrals} locale={locale} />
      )}
      <p className="px-1 text-xs text-muted-foreground">{t("balance.note")}</p>
    </div>
  )
}
