import type { Metadata } from "next"
import { getTranslations } from "next-intl/server"

import { RequestForm } from "@/components/property/maintenance/request-form"
import { PageHeader } from "@/components/shared/page-header"
import { resolveLocale } from "@/i18n/locale"
import { displayName } from "@/lib/format"
import { getOrgContext } from "@/lib/org"
import { requireProductRole } from "@/lib/auth"
import { createServerSupabase } from "@/lib/supabase/server"

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("property.maintenance")
  return { title: t("addTitle") }
}

type UnitRow = {
  id: string
  unit_number: string
  building_id: string
  buildings: { name_en: string; name_ar: string | null } | null
}

export default async function NewMaintenancePage({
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
  const t = await getTranslations("property.maintenance")

  const supabase = await createServerSupabase()
  const { data } = await supabase
    .from("units")
    .select("id, unit_number, building_id, buildings(name_en, name_ar)")
    .is("deleted_at", null)
    .is("archived_at", null) // 0051: archived units are history
    .order("unit_number", { ascending: true })

  const rows = (data ?? []) as unknown as UnitRow[]
  const units = rows.map((u) => ({
    id: u.id,
    label: u.buildings
      ? `${displayName(u.buildings.name_en, u.buildings.name_ar, locale)} · ${u.unit_number}`
      : u.unit_number,
  }))

  const lockedUnit = params.unit ? units.find((u) => u.id === params.unit) : undefined
  const readOnlyNotice = org?.isReadOnly

  return (
    <div className="mx-auto w-full max-w-3xl">
      <PageHeader title={t("addTitle")} description={t("addSubtitle")} />
      {readOnlyNotice ? (
        <p className="text-sm text-muted-foreground">{t("form.errors.readOnly")}</p>
      ) : (
        <RequestForm
          units={units}
          lockedUnit={lockedUnit}
          cancelHref={
            lockedUnit ? `/units/${lockedUnit.id}` : "/maintenance"
          }
        />
      )}
    </div>
  )
}
