import type { Metadata } from "next"
import { notFound, redirect } from "next/navigation"
import { getTranslations } from "next-intl/server"

import { updateUnit } from "@/components/property/units/actions"
import { UnitForm, type UnitDefaults } from "@/components/property/units/unit-form"
import { PageHeader } from "@/components/shared/page-header"
import { resolveLocale } from "@/i18n/locale"
import { requireProductRole } from "@/lib/auth"
import { getOrgContext } from "@/lib/org"
import { baisaToOmrInput } from "@/lib/format"
import { createServerSupabase } from "@/lib/supabase/server"

type Params = { params: Promise<{ id: string }> }

const asString = (value: unknown) => (value == null ? "" : String(value))

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("property.units")
  return { title: t("editTitle") }
}

export default async function EditUnitPage({ params }: Params) {
  const { id } = await params
  await requireProductRole("property", "staff")
  const [org, locale] = await Promise.all([getOrgContext(), resolveLocale()])
  if (org?.isReadOnly) redirect(`/units/${id}`)

  const t = await getTranslations("property.units")
  const pick = (en: string, ar: string | null) => (locale === "ar" ? ar || en : en)
  const supabase = await createServerSupabase()

  const [baseRes, internalRes, buildingsRes] = await Promise.all([
    supabase
      .from("units")
      .select(
        "id, building_id, unit_number, floor, type, bedrooms, bathrooms, area_sqm, furnished, status, market_rent_baisa, permit_number, permit_expiry_date"
      )
      .eq("id", id)
      .is("deleted_at", null)
      .maybeSingle(),
    supabase
      .from("units_internal")
      .select("electricity_account, water_account, notes")
      .eq("id", id)
      .maybeSingle(),
    supabase.from("buildings").select("id, name_en, name_ar").is("deleted_at", null),
  ])

  const base = baseRes.data as Record<string, unknown> | null
  if (!base) notFound()
  const internal = (internalRes.data ?? {}) as Record<string, unknown>
  const buildings = (
    (buildingsRes.data ?? []) as { id: string; name_en: string; name_ar: string | null }[]
  ).map((b) => ({ id: b.id, name: pick(b.name_en, b.name_ar) }))

  const defaults: UnitDefaults = {
    building_id: asString(base.building_id),
    unit_number: asString(base.unit_number),
    floor: asString(base.floor),
    type: asString(base.type) || "apartment",
    bedrooms: asString(base.bedrooms),
    bathrooms: asString(base.bathrooms),
    area_sqm: asString(base.area_sqm),
    furnished: Boolean(base.furnished),
    status: asString(base.status) || "vacant",
    market_rent_omr: baisaToOmrInput(base.market_rent_baisa as number),
    electricity_account: asString(internal.electricity_account),
    water_account: asString(internal.water_account),
    permit_number: asString(base.permit_number),
    permit_expiry_date: asString(base.permit_expiry_date),
    notes: asString(internal.notes),
  }

  return (
    <div className="mx-auto w-full max-w-3xl">
      <PageHeader title={t("editTitle")} description={defaults.unit_number} />
      <UnitForm
        action={updateUnit.bind(null, id)}
        mode="edit"
        buildings={buildings}
        defaults={defaults}
        cancelHref={`/units/${id}`}
      />
    </div>
  )
}
