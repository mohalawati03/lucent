import { redirect } from "next/navigation"

import { resolveLocale } from "@/i18n/locale"
import { getPartnerPortal, marketingSiteUrl } from "@/lib/partners"

import { SignInForm, SignUpForm } from "../auth-forms"
import { PartnerAuthShell } from "../shell"

export default async function PartnerLoginPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>
}) {
  if (await getPartnerPortal()) redirect("/partners")
  const [params, locale] = await Promise.all([searchParams, resolveLocale()])
  return (
    <PartnerAuthShell
      initial="signIn"
      signIn={<SignInForm linkError={params.error === "link"} />}
      signUp={<SignUpForm termsUrl={`${marketingSiteUrl()}/${locale}/affiliate`} />}
    />
  )
}
