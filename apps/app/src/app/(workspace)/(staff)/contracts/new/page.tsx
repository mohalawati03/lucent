import type { Metadata } from "next"
import { redirect } from "next/navigation"
import { getTranslations } from "next-intl/server"

import { createContract } from "@/components/property/contracts/actions"
import {
  ContractForm,
  type TenantOption,
  type UnitOption,
} from "@/components/property/contracts/contract-form"
import { EmptyState } from "@/components/shared/empty-state"
import { PageHeader } from "@/components/shared/page-header"
import { Button } from "@/components/ui/button"
import Link from "next/link"
import { resolveLocale } from "@/i18n/locale"
import { requireProductRole } from "@/lib/auth"
import { getOrgContext } from "@/lib/org"
import { displayName } from "@/lib/format"
import { createServerSupabase } from "@/lib/supabase/server"
import { isCommercialUnitType } from "@/lib/units"

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("property.contracts")
  return { title: t("addTitle") }
}

type UnitRow = {
  id: string
  unit_number: string
  type: string
  status: string
  buildings: { name_en: string; name_ar: string | null } | null
}

type TenantRow = { id: string; name_en: string; name_ar: string | null }

const oneYearFrom = (iso: string): string => {
  const d = new Date(iso)
  d.setFullYear(d.getFullYear() + 1)
  d.setDate(d.getDate() - 1)
  return d.toISOString().slice(0, 10)
}

export default async function NewContractPage({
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
  if (org?.isReadOnly) redirect("/contracts")

  const t = await getTranslations("property.contracts")
  const pick = (en: string, ar: string | null) => (locale === "ar" ? ar || en : en)

  const supabase = await createServerSupabase()
  const [unitsRes, tenantsRes] = await Promise.all([
    supabase
      .from("units")
      .select("id, unit_number, status, type, buildings(name_en, name_ar)")
      .is("deleted_at", null)
      .is("archived_at", null) // 0051: an archived unit takes no new lease
      .order("unit_number", { ascending: true }),
    supabase
      .from("tenants")
      .select("id, name_en, name_ar")
      .is("deleted_at", null)
      .order("name_en", { ascending: true }),
  ])

  const unitRows = (unitsRes.data ?? []) as unknown as UnitRow[]
  const tenantRows = (tenantsRes.data ?? []) as TenantRow[]

  // Building first, then unit number (natural order, so 9 sorts before 10):
  // the DB order above is unit_number across the whole portfolio, which
  // interleaves every building's "101" and makes one building's units
  // unscannable in the select. Locale-aware, so the Arabic reader's building
  // names group under Arabic collation.
  const collator = new Intl.Collator(locale === "ar" ? "ar" : "en", { numeric: true })
  const buildingOf = (u: UnitRow) =>
    u.buildings ? pick(u.buildings.name_en, u.buildings.name_ar) : ""
  unitRows.sort(
    (a, b) =>
      collator.compare(buildingOf(a), buildingOf(b)) ||
      collator.compare(a.unit_number, b.unit_number)
  )

  const units: UnitOption[] = unitRows.map((u) => ({
    id: u.id,
    commercial: isCommercialUnitType(u.type),
    label: u.buildings
      ? `${u.unit_number} · ${pick(u.buildings.name_en, u.buildings.name_ar)}`
      : u.unit_number,
  }))
  const tenants: TenantOption[] = tenantRows.map((tenant) => ({
    id: tenant.id,
    label: displayName(tenant.name_en, tenant.name_ar, locale),
  }))

  // A contract needs a unit and a tenant. Send the office to add them first
  // rather than presenting a form it cannot complete.
  if (units.length === 0 || tenants.length === 0) {
    return (
      <div className="mx-auto w-full max-w-3xl">
        <PageHeader title={t("addTitle")} />
        <EmptyState
          title={units.length === 0 ? t("noUnitsTitle") : t("noTenantsTitle")}
          body={units.length === 0 ? t("noUnitsBody") : t("noTenantsBody")}
          action={
            <Button asChild size="sm">
              <Link href={units.length === 0 ? "/units/new" : "/tenants/new"}>
                {units.length === 0 ? t("noUnitsAction") : t("noTenantsAction")}
              </Link>
            </Button>
          }
        />
      </div>
    )
  }

  const lockedUnit = params.unit
    ? units.find((u) => u.id === params.unit)
    : undefined

  const today = new Date().toISOString().slice(0, 10)
  const defaults = { start_date: today, end_date: oneYearFrom(today) }

  return (
    <div className="mx-auto w-full max-w-3xl">
      <PageHeader title={t("addTitle")} description={t("addSubtitle")} />
      <ContractForm
        action={createContract}
        mode="create"
        units={units}
        tenants={tenants}
        defaults={defaults}
        lockedUnit={lockedUnit}
        cancelHref={lockedUnit ? `/units/${lockedUnit.id}` : "/contracts"}
      />
    </div>
  )
}
