import type { Metadata } from "next"
import { redirect } from "next/navigation"
import { getTranslations } from "next-intl/server"

import { createBuyer } from "@/components/sales/buyer-actions"
import { BuyerForm } from "@/components/sales/buyer-form"
import { PageHeader } from "@/components/shared/page-header"
import { resolveLocale } from "@/i18n/locale"
import { hasProductRole, requireProductRole } from "@/lib/auth"
import { getOrgContext } from "@/lib/org"
import { loadColleagues } from "@/lib/sales/colleagues"

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("sales.buyers")
  return { title: t("newTitle") }
}

export default async function NewBuyerPage() {
  const user = await requireProductRole("property", "staff")
  const [org, locale] = await Promise.all([getOrgContext(), resolveLocale()])
  if (org?.isReadOnly) redirect("/buyers")
  const t = await getTranslations("sales.buyers")
  const colleagues = hasProductRole(user, "property", "manager") ? await loadColleagues(locale) : []
  return (
    <div className="mx-auto w-full max-w-3xl">
      <PageHeader title={t("newTitle")} description={t("newSubtitle")} />
      <BuyerForm mode="create" action={createBuyer} colleagues={colleagues} defaults={{ agent_user_id: user.id }} cancelHref="/buyers" />
    </div>
  )
}
