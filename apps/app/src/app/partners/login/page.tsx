import { redirect } from "next/navigation"

import { getPartnerPortal } from "@/lib/partners"

import { SignInForm } from "../auth-forms"
import { PartnerCard } from "../card"

export default async function PartnerLoginPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>
}) {
  if (await getPartnerPortal()) redirect("/partners")
  const params = await searchParams
  return (
    <PartnerCard>
      <SignInForm linkError={params.error === "link"} />
    </PartnerCard>
  )
}
