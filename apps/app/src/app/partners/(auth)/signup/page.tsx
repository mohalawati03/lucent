import { redirect } from "next/navigation"

import { resolveLocale } from "@/i18n/locale"
import { getPartnerPortal, marketingSiteUrl } from "@/lib/partners"

import { SignInForm, SignUpForm } from "../auth-forms"
import { PartnerAuthShell } from "../shell"

/** The same front door as /partners/login, opened on its sign-up face. */
export default async function PartnerSignUpPage() {
  if (await getPartnerPortal()) redirect("/partners")
  const locale = await resolveLocale()
  return (
    <PartnerAuthShell
      initial="signUp"
      signIn={<SignInForm linkError={false} />}
      signUp={<SignUpForm termsUrl={`${marketingSiteUrl()}/${locale}/affiliate`} />}
    />
  )
}
