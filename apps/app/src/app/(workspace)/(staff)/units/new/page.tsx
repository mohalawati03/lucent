import type { Metadata } from "next"
import { redirect } from "next/navigation"
import { getTranslations } from "next-intl/server"

import { createUnit } from "@/components/property/units/actions"
import { UnitForm } from "@/components/property/units/unit-form"
import { EmptyState } from "@/components/shared/empty-state"
import { PageHeader } from "@/components/shared/page-header"
import { resolveLocale } from "@/i18n/locale"
import { requireProductRole } from "@/lib/auth"
import { getOrgContext } from "@/lib/org"
import { createServerSupabase } from "@/lib/supabase/server"

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("property.units")
  return { title: t("addTitle") }
}

export default async function NewUnitPage({
  searchParams,
}: {
  searchParams: Promise<{ building?: string }>
}) {
  await requireProductRole("property", "staff")
  const [org, locale, params] = await Promise.all([
    getOrgContext(),
    resolveLocale(),
    searchParams,
  ])
  if (org?.isReadOnly) redirect("/units")

  const t = await getTranslations("property.units")
  const pick = (en: string, ar: string | null) => (locale === "ar" ? ar || en : en)

  const supabase = await createServerSupabase()
  const { data } = await supabase
    .from("buildings")
    .select("id, name_en, name_ar")
    .is("deleted_at", null)
  const buildings = ((data ?? []) as { id: string; name_en: string; name_ar: string | null }[]).map(
    (b) => ({ id: b.id, name: pick(b.name_en, b.name_ar) })
  )

  const locked = params.building && buildings.some((b) => b.id === params.building)
    ? params.building
    : undefined
  const cancelHref = locked ? `/buildings/${locked}` : "/units"

  // A unit needs a building. Send the office to add one first rather than
  // presenting a form it cannot complete.
  if (buildings.length === 0) {
    return (
      <div className="mx-auto w-full max-w-3xl">
        <PageHeader title={t("addTitle")} />
        <EmptyState title={t("noBuildingsTitle")} body={t("noBuildingsBody")} />
      </div>
    )
  }

  return (
    <div className="mx-auto w-full max-w-3xl">
      <PageHeader title={t("addTitle")} description={t("addSubtitle")} />
      <UnitForm
        action={createUnit}
        mode="create"
        buildings={buildings}
        lockedBuildingId={locked}
        cancelHref={cancelHref}
      />
    </div>
  )
}
