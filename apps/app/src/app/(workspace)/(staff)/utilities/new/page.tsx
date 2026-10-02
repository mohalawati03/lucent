import type { Metadata } from "next"
import { redirect } from "next/navigation"
import { getTranslations } from "next-intl/server"

import { createUtilityBill } from "@/components/property/utilities/actions"
import {
  UtilityBillForm,
  type UnitOption,
} from "@/components/property/utilities/utility-bill-form"
import { EmptyState } from "@/components/shared/empty-state"
import { PageHeader } from "@/components/shared/page-header"
import { resolveLocale } from "@/i18n/locale"
import { requireProductRole } from "@/lib/auth"
import { getOrgContext } from "@/lib/org"
import { createServerSupabase } from "@/lib/supabase/server"

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("property.utilities")
  return { title: t("addTitle") }
}

type UnitJoined = {
  id: string
  unit_number: string
  buildings: { name_en: string; name_ar: string | null } | null
}

export default async function NewUtilityBillPage({
  searchParams,
}: {
  searchParams: Promise<{ unit?: string }>
}) {
  await requireProductRole("property", "staff")
  const [org, locale, params] = await Promise.all([
    getOrgContext(),
    resolveLocale(),
    searchParams,
  ])
  if (org?.isReadOnly) redirect("/utilities")

  const t = await getTranslations("property.utilities")
  const pick = (en: string, ar: string | null) => (locale === "ar" ? ar || en : en)
  const supabase = await createServerSupabase()

  const { data } = await supabase
    .from("units")
    .select("id, unit_number, buildings(name_en, name_ar)")
    .is("deleted_at", null)
    .is("archived_at", null) // 0051: archived units are history
    .order("unit_number", { ascending: true })

  const units: UnitOption[] = ((data ?? []) as unknown as UnitJoined[]).map((u) => ({
    id: u.id,
    label: u.unit_number,
    buildingName: u.buildings ? pick(u.buildings.name_en, u.buildings.name_ar) : "–",
  }))

  const locked = params.unit ? units.find((u) => u.id === params.unit) : undefined
  const returnTo = locked ? `/units/${locked.id}` : "/utilities"

  // A bill needs a unit. With none in the org, send the office to create one
  // rather than presenting a form it cannot complete.
  if (units.length === 0) {
    return (
      <div className="mx-auto w-full max-w-3xl">
        <PageHeader title={t("addTitle")} />
        <EmptyState title={t("noUnitsTitle")} body={t("noUnitsBody")} />
      </div>
    )
  }

  return (
    <div className="mx-auto w-full max-w-3xl">
      <PageHeader title={t("addTitle")} description={t("addSubtitle")} />
      <UtilityBillForm
        action={createUtilityBill}
        mode="create"
        units={units}
        lockedUnit={locked ? { id: locked.id, label: locked.label } : undefined}
        returnTo={returnTo}
      />
    </div>
  )
}
