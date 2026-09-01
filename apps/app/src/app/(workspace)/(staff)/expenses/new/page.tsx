import type { Metadata } from "next"
import { redirect } from "next/navigation"
import { getTranslations } from "next-intl/server"

import { createExpense } from "@/components/property/expenses/actions"
import { ExpenseForm, type ExpenseUnit } from "@/components/property/expenses/expense-form"
import { EmptyState } from "@/components/shared/empty-state"
import { PageHeader } from "@/components/shared/page-header"
import { resolveLocale } from "@/i18n/locale"
import { requireProductRole } from "@/lib/auth"
import { getOrgContext } from "@/lib/org"
import { createServerSupabase } from "@/lib/supabase/server"

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("property.expenses")
  return { title: t("recordTitle") }
}

export default async function NewExpensePage({
  searchParams,
}: {
  searchParams: Promise<{ building?: string; unit?: string }>
}) {
  await requireProductRole("property", "manager")
  const [org, locale, params] = await Promise.all([
    getOrgContext(),
    resolveLocale(),
    searchParams,
  ])
  if (org?.isReadOnly) redirect("/expenses")

  const t = await getTranslations("property.expenses")
  const pick = (en: string, ar: string | null) => (locale === "ar" ? ar || en : en)

  const supabase = await createServerSupabase()
  const [buildingsRes, unitsRes] = await Promise.all([
    supabase.from("buildings").select("id, name_en, name_ar").is("deleted_at", null),
    supabase.from("units").select("id, building_id, unit_number").is("deleted_at", null),
  ])
  const buildings = (
    (buildingsRes.data ?? []) as { id: string; name_en: string; name_ar: string | null }[]
  ).map((b) => ({ id: b.id, name: pick(b.name_en, b.name_ar) }))
  buildings.sort((a, b) => a.name.localeCompare(b.name))

  const units: ExpenseUnit[] = (
    (unitsRes.data ?? []) as { id: string; building_id: string; unit_number: string }[]
  ).map((u) => ({ id: u.id, building_id: u.building_id, label: u.unit_number }))

  // Anchored from a unit page: both building and unit are fixed. Anchored from a
  // building page: the building is fixed, the unit stays open.
  const lockedUnit = params.unit ? units.find((u) => u.id === params.unit) : undefined
  const lockedBuildingId =
    lockedUnit?.building_id ??
    (params.building && buildings.some((b) => b.id === params.building) ? params.building : undefined)
  const cancelHref = lockedUnit
    ? `/units/${lockedUnit.id}`
    : lockedBuildingId
      ? `/buildings/${lockedBuildingId}`
      : "/expenses"

  // An expense needs a building. Send the office to add one first rather than
  // presenting a form it cannot complete.
  if (buildings.length === 0) {
    return (
      <div className="mx-auto w-full max-w-3xl">
        <PageHeader title={t("recordTitle")} />
        <EmptyState title={t("noBuildingsTitle")} body={t("noBuildingsBody")} />
      </div>
    )
  }

  return (
    <div className="mx-auto w-full max-w-3xl">
      <PageHeader title={t("recordTitle")} description={t("recordSubtitle")} />
      <ExpenseForm
        action={createExpense}
        mode="create"
        buildings={buildings}
        units={units}
        lockedBuildingId={lockedBuildingId}
        lockedUnitId={lockedUnit?.id}
        cancelHref={cancelHref}
      />
    </div>
  )
}
