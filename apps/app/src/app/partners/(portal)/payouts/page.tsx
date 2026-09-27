import type { Metadata } from "next"
import { getTranslations } from "next-intl/server"

import { PortalEmpty } from "@/components/portal/portal-empty"
import { resolveLocale } from "@/i18n/locale"
import { requirePartner } from "@/lib/partners"

import { PayoutsTable } from "../registers"

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("partners.nav")
  return { title: t("payouts") }
}

/** What Lucent has paid the partner, newest first, and where it went. */
export default async function PartnerPayoutsPage() {
  const [portal, locale, t] = await Promise.all([
    requirePartner(),
    resolveLocale(),
    getTranslations("partners.dashboard.payouts"),
  ])

  return (
    <div className="flex w-full flex-col gap-3">
      <h1 className="sr-only">{t("title")}</h1>
      {portal.payouts.length === 0 ? (
        <PortalEmpty title={t("emptyTitle")} body={t("empty")} />
      ) : (
        <PayoutsTable payouts={portal.payouts} referrals={portal.referrals} locale={locale} />
      )}
      <p className="px-1 text-xs text-muted-foreground">{t("note")}</p>
    </div>
  )
}
