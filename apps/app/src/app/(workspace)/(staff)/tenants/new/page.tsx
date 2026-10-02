import type { Metadata } from "next"
import { redirect } from "next/navigation"
import { getTranslations } from "next-intl/server"

import {
  TenantForm,
  type TenantFormData,
} from "@/components/property/tenants/tenant-form"
import { PageHeader } from "@/components/shared/page-header"
import { hasProductRole, requireProductRole } from "@/lib/auth"
import { getOrgContext } from "@/lib/org"

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("property.tenants.form")
  return { title: t("newTitle") }
}

const emptyTenant: TenantFormData = {
  id: null,
  name_en: "",
  name_ar: "",
  phone: "",
  email: "",
  civil_id: "",
  passport_number: "",
  nationality: "",
  employer: "",
  employer_phone: "",
  emergency_contact_name: "",
  emergency_contact_phone: "",
  cr_number: "",
  cr_expiry_date: "",
  notes: "",
}

export default async function NewTenant() {
  const user = await requireProductRole("property", "staff")
  const org = await getOrgContext()
  if (org?.isReadOnly) redirect("/tenants")
  const t = await getTranslations("property.tenants.form")

  return (
    <div className="mx-auto w-full max-w-4xl">
      <PageHeader title={t("newTitle")} />
      <TenantForm
        tenant={emptyTenant}
        canReadSensitive={hasProductRole(user, "property", "manager")}
      />
    </div>
  )
}
