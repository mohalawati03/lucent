import type { Metadata } from "next"
import { redirect } from "next/navigation"
import { getTranslations } from "next-intl/server"

import { OwnerForm, type OwnerFormData } from "@/components/property/owners/owner-form"
import { PageHeader } from "@/components/shared/page-header"
import { hasProductRole, requireProductRole } from "@/lib/auth"
import { getOrgContext } from "@/lib/org"

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("property.owners.form")
  return { title: t("newTitle") }
}

const emptyOwner: OwnerFormData = {
  id: null,
  name_en: "",
  name_ar: "",
  phone: "",
  email: "",
  civil_id: "",
  cr_number: "",
  nationality: "",
  bank_name: "",
  bank_account: "",
  iban: "",
  management_fee_percent: "",
  notes: "",
}

export default async function NewOwner() {
  const user = await requireProductRole("property", "staff")
  const org = await getOrgContext()
  if (org?.isReadOnly) redirect("/owners")
  const t = await getTranslations("property.owners.form")

  // #8: the office's own public details, for the one-tap "this is my own
  // office" prefill — many Omani offices manage buildings they own themselves.
  const officeSelf = org
    ? {
        name_en: org.nameEn,
        name_ar: org.nameAr,
        phone: org.phone ?? "",
        email: org.email ?? "",
      }
    : null

  return (
    <div className="mx-auto w-full max-w-4xl">
      <PageHeader title={t("newTitle")} />
      <OwnerForm
        owner={emptyOwner}
        canReadSensitive={hasProductRole(user, "property", "manager")}
        officeSelf={officeSelf}
      />
    </div>
  )
}
