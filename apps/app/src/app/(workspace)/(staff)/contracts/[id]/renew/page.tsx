import type { Metadata } from "next"
import { notFound, redirect } from "next/navigation"
import { getTranslations } from "next-intl/server"

import { renewContract } from "@/components/property/contracts/actions"
import { ContractForm } from "@/components/property/contracts/contract-form"
import { PageHeader } from "@/components/shared/page-header"
import { resolveLocale } from "@/i18n/locale"
import { requireProductRole } from "@/lib/auth"
import { getOrgContext } from "@/lib/org"
import { baisaToOmrInput, displayName } from "@/lib/format"
import { isShortTermFrequency } from "@/lib/contracts"
import { createServerSupabase } from "@/lib/supabase/server"
import { isCommercialUnitType } from "@/lib/units"

type Params = { params: Promise<{ id: string }> }

type Prior = {
  id: string
  end_date: string
  rent_baisa: number
  deposit_baisa: number
  payment_frequency: string
  status: string
  unit_id: string
  tenant_id: string
  units: {
    unit_number: string
    type: string
    buildings: { name_en: string; name_ar: string | null } | null
  } | null
  tenants: { name_en: string; name_ar: string | null } | null
  licence_number: string | null
  licence_expiry_date: string | null
  permitted_activity: string | null
  signage_rights: string | null
}

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("property.contracts")
  return { title: t("renewTitle") }
}

const dayAfter = (iso: string): string => {
  const d = new Date(iso)
  d.setDate(d.getDate() + 1)
  return d.toISOString().slice(0, 10)
}

const oneYearFrom = (iso: string): string => {
  const d = new Date(iso)
  d.setFullYear(d.getFullYear() + 1)
  d.setDate(d.getDate() - 1)
  return d.toISOString().slice(0, 10)
}

export default async function RenewContractPage({ params }: Params) {
  const { id } = await params
  // Renewal is a manager+ act (§2).
  await requireProductRole("property", "manager")
  const [org, locale] = await Promise.all([getOrgContext(), resolveLocale()])
  if (org?.isReadOnly) redirect(`/contracts/${id}`)

  const t = await getTranslations("property.contracts")
  const pick = (en: string, ar: string | null) => (locale === "ar" ? ar || en : en)

  const supabase = await createServerSupabase()
  const { data } = await supabase
    .from("contracts")
    .select(
      "id, end_date, rent_baisa, deposit_baisa, payment_frequency, status, unit_id, tenant_id, licence_number, licence_expiry_date, permitted_activity, signage_rights, units(unit_number, type, buildings(name_en, name_ar)), tenants(name_en, name_ar)"
    )
    .eq("id", id)
    .is("deleted_at", null)
    .maybeSingle()

  const prior = (data as unknown as Prior | null) ?? null
  if (!prior) notFound()

  // A short stay (#9) is not renewed — a new booking is a new contract. The
  // detail page hides its renew affordance; a typed URL lands back there.
  if (isShortTermFrequency(prior.payment_frequency)) {
    redirect(`/contracts/${id}`)
  }

  const start = dayAfter(prior.end_date)
  const defaults = {
    unit_id: prior.unit_id,
    tenant_id: prior.tenant_id,
    start_date: start,
    end_date: oneYearFrom(start),
    rent_omr: baisaToOmrInput(prior.rent_baisa),
    payment_frequency: prior.payment_frequency,
    deposit_omr: baisaToOmrInput(prior.deposit_baisa),
    // A shop's licence, activity and signage carry over to its renewal; the
    // fit-out does not (the shop is already fitted out).
    licence_number: prior.licence_number ?? "",
    licence_expiry_date: prior.licence_expiry_date ?? "",
    permitted_activity: prior.permitted_activity ?? "",
    signage_rights: prior.signage_rights ?? "",
  }

  const lockedUnit = {
    id: prior.unit_id,
    commercial: isCommercialUnitType(prior.units?.type),
    label: prior.units
      ? prior.units.buildings
        ? `${prior.units.unit_number} · ${pick(prior.units.buildings.name_en, prior.units.buildings.name_ar)}`
        : prior.units.unit_number
      : prior.unit_id,
  }
  const lockedTenant = {
    id: prior.tenant_id,
    label: prior.tenants
      ? displayName(prior.tenants.name_en, prior.tenants.name_ar, locale)
      : prior.tenant_id,
  }

  return (
    <div className="mx-auto w-full max-w-3xl">
      <PageHeader title={t("renewTitle")} description={t("renewSubtitle")} />
      <ContractForm
        action={renewContract.bind(null, id)}
        mode="renew"
        units={[]}
        tenants={[]}
        defaults={defaults}
        lockedUnit={lockedUnit}
        lockedTenant={lockedTenant}
        cancelHref={`/contracts/${id}`}
      />
    </div>
  )
}
