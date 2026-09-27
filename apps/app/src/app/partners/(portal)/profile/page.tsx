import { getTranslations } from "next-intl/server"

import { resolveLocale } from "@/i18n/locale"
import { formatDate } from "@/lib/format"
import { requirePartner } from "@/lib/partners"

import { ProfileForm } from "./profile-form"

/** The partner's own details: what they may change, and what changes through Lucent. */
export default async function PartnerProfilePage() {
  const [portal, locale, t] = await Promise.all([
    requirePartner(),
    resolveLocale(),
    getTranslations("partners.profile"),
  ])
  const { profile } = portal

  return (
    <div className="mx-auto flex w-full max-w-3xl flex-col gap-6 px-5 py-8 sm:px-8 sm:py-10">
      <div className="flex flex-col gap-1.5">
        <h1 className="heading text-2xl">{t("title")}</h1>
        <p className="text-sm text-muted-foreground">{t("body")}</p>
      </div>

      <section className="grid gap-3 rounded-card bg-card p-5 text-sm sm:grid-cols-3">
        <div className="flex flex-col gap-0.5">
          <span className="label-caps text-muted-foreground">{t("email")}</span>
          <span dir="ltr" className="truncate">{profile.email}</span>
        </div>
        <div className="flex flex-col gap-0.5">
          <span className="label-caps text-muted-foreground">{t("idNumber")}</span>
          <span dir="ltr">•••• {profile.id_number_last4}</span>
        </div>
        <div className="flex flex-col gap-0.5">
          <span className="label-caps text-muted-foreground">{t("joined")}</span>
          <span>{formatDate(profile.joined_at, locale)}</span>
        </div>
        <p className="text-xs text-muted-foreground sm:col-span-3">{t("identityNote")}</p>
      </section>

      <section className="rounded-card bg-card p-5">
        <ProfileForm profile={profile} />
      </section>
    </div>
  )
}
