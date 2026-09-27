import type { Metadata } from "next"
import { getTranslations } from "next-intl/server"

import { PageHeader } from "@/components/shared/page-header"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { resolveLocale } from "@/i18n/locale"
import { formatDate } from "@/lib/format"
import { requirePartner } from "@/lib/partners"

import { ProfileForm } from "./profile-form"

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("partners.nav")
  return { title: t("profile") }
}

/**
 * The partner's own details, laid out as the staff profile page is: the
 * page's name and one line under it, then flat settings cards — what only
 * Lucent can change, shown read-only in the product's muted field, and the
 * details the partner keeps current themselves.
 */
export default async function PartnerProfilePage() {
  const [portal, locale, t] = await Promise.all([
    requirePartner(),
    resolveLocale(),
    getTranslations("partners.profile"),
  ])
  const { profile } = portal

  const readOnly = (id: string, label: string, value: string, ltr = false, wide = false) => (
    <div className={wide ? "flex flex-col gap-1.5 sm:col-span-2" : "flex flex-col gap-1.5"}>
      <Label htmlFor={id}>{label}</Label>
      <Input
        id={id}
        value={value}
        readOnly
        aria-readonly="true"
        tabIndex={-1}
        dir={ltr ? "ltr" : undefined}
        className="pointer-events-none bg-muted text-muted-foreground"
      />
    </div>
  )

  return (
    <div className="mx-auto max-w-3xl">
      <PageHeader title={t("title")} description={t("description")} titleHidden />

      <div className="flex flex-col gap-6">
        <Card className="[--card-spacing:--spacing(6)] shadow-none">
          <CardHeader>
            <CardTitle className="text-sm">{t("identityTitle")}</CardTitle>
            <p className="text-xs text-muted-foreground">{t("identityNote")}</p>
          </CardHeader>
          <CardContent className="grid grid-cols-1 gap-5 sm:grid-cols-2">
            {readOnly("profile-email", t("email"), profile.email, true, true)}
            {readOnly("profile-id", t("idNumber"), `•••• ${profile.id_number_last4}`, true)}
            {readOnly("profile-joined", t("joined"), formatDate(profile.joined_at, locale))}
          </CardContent>
        </Card>

        <ProfileForm profile={profile} />
      </div>
    </div>
  )
}
