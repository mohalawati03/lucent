import { MailCheckIcon } from "lucide-react"
import { getTranslations } from "next-intl/server"

import { AuthCardHeading } from "@/components/auth/auth-parts"

import { ResendForm } from "../auth-forms"
import { PartnerAuthFrame } from "../shell"

/** "Check your email" — where a new partner lands after signing up. */
export default async function PartnerVerifyPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>
}) {
  const t = await getTranslations("partners.verify")
  const params = await searchParams
  const email = typeof params.email === "string" && params.email.includes("@") ? params.email : null
  return (
    <PartnerAuthFrame>
      <span
        aria-hidden
        className="flex size-12 items-center justify-center rounded-2xl bg-brand-wash text-brand-ink"
      >
        <MailCheckIcon className="size-6" />
      </span>
      <AuthCardHeading
        title={t("title")}
        description={email ? t("bodyEmail", { email }) : t("body")}
      />
      <p className="text-sm text-muted-foreground">{t("hint")}</p>
      <ResendForm email={email} />
      <a href="/partners/login" className="text-sm font-medium underline-offset-4 hover:underline">
        {t("toSignIn")}
      </a>
    </PartnerAuthFrame>
  )
}
