import type { Metadata } from "next"
import { notFound, redirect } from "next/navigation"
import { getTranslations } from "next-intl/server"

import {
  TenantForm,
  type TenantFormData,
} from "@/components/property/tenants/tenant-form"
import { PageHeader } from "@/components/shared/page-header"
import { hasProductRole, requireProductRole } from "@/lib/auth"
import { getOrgContext } from "@/lib/org"
import { createServerSupabase } from "@/lib/supabase/server"

type Params = { params: Promise<{ id: string }> }

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("property.tenants.form")
  return { title: t("editTitle") }
}

const asText = (value: unknown): string =>
  value === null || value === undefined ? "" : String(value)

export default async function EditTenant({ params }: Params) {
  const { id } = await params
  const user = await requireProductRole("property", "staff")
  const org = await getOrgContext()
  if (org?.isReadOnly) redirect(`/tenants/${id}`)
  const t = await getTranslations("property.tenants.form")

  const canReadSensitive = hasProductRole(user, "property", "manager")
  const supabase = await createServerSupabase()

  const [tenantResult, sensitiveResult, internalResult] = await Promise.all([
    supabase
      .from("tenants")
      .select(
        "id, name_en, name_ar, phone, email, nationality, employer, employer_phone, emergency_contact_name, emergency_contact_phone, cr_number, cr_expiry_date"
      )
      .eq("id", id)
      .is("deleted_at", null)
      .maybeSingle(),
    supabase
      .from("tenants_sensitive")
      .select("civil_id, passport_number")
      .eq("id", id)
      .maybeSingle(),
    supabase.from("tenants_internal").select("notes").eq("id", id).maybeSingle(),
  ])

  const tenant = tenantResult.data
  if (!tenant) notFound()
  const sensitive = sensitiveResult.data

  const data: TenantFormData = {
    id: tenant.id,
    name_en: asText(tenant.name_en),
    name_ar: asText(tenant.name_ar),
    phone: asText(tenant.phone),
    email: asText(tenant.email),
    civil_id: asText(sensitive?.civil_id),
    passport_number: asText(sensitive?.passport_number),
    nationality: asText(tenant.nationality),
    employer: asText(tenant.employer),
    employer_phone: asText(tenant.employer_phone),
    emergency_contact_name: asText(tenant.emergency_contact_name),
    emergency_contact_phone: asText(tenant.emergency_contact_phone),
    cr_number: asText(tenant.cr_number),
    cr_expiry_date: asText(tenant.cr_expiry_date),
    notes: asText((internalResult.data as { notes: string | null } | null)?.notes),
  }

  return (
    <div className="mx-auto w-full max-w-4xl">
      <PageHeader title={t("editTitle")} />
      <TenantForm tenant={data} canReadSensitive={canReadSensitive} />
    </div>
  )
}
