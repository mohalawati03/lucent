import { redirect } from "next/navigation"

import { resolveLocale } from "@/i18n/locale"
import { getPartnerPortal, marketingSiteUrl } from "@/lib/partners"

import { SignUpForm } from "../auth-forms"
import { PartnerCard } from "../card"

export default async function PartnerSignUpPage() {
  if (await getPartnerPortal()) redirect("/partners")
  const locale = await resolveLocale()
  return (
    <PartnerCard wide>
      <SignUpForm termsUrl={`${marketingSiteUrl()}/${locale}/referral`} />
    </PartnerCard>
  )
}
