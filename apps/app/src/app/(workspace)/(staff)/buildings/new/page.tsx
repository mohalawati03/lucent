import type { Metadata } from "next"
import { redirect } from "next/navigation"
import { getTranslations } from "next-intl/server"

import { createBuilding } from "@/components/property/buildings/actions"
import { BuildingForm } from "@/components/property/buildings/building-form"
import { PageHeader } from "@/components/shared/page-header"
import { requireProductRole } from "@/lib/auth"
import { getOrgContext } from "@/lib/org"

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("property.buildings")
  return { title: t("addTitle") }
}

export default async function NewBuildingPage() {
  await requireProductRole("property", "staff")
  const org = await getOrgContext()
  // A read-only subscription hides every write control; reaching this URL
  // directly still lands nowhere useful (§11).
  if (org?.isReadOnly) redirect("/buildings")

  const t = await getTranslations("property.buildings")

  return (
    <div className="mx-auto w-full max-w-3xl">
      <PageHeader title={t("addTitle")} description={t("addSubtitle")} />
      <BuildingForm action={createBuilding} mode="create" cancelHref="/buildings" />
    </div>
  )
}
