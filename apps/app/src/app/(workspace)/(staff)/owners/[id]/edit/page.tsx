import type { Metadata } from "next"
import { notFound, redirect } from "next/navigation"
import { getTranslations } from "next-intl/server"

import { OwnerForm, type OwnerFormData } from "@/components/property/owners/owner-form"
import { PageHeader } from "@/components/shared/page-header"
import { hasProductRole, requireProductRole } from "@/lib/auth"
import { getOrgContext } from "@/lib/org"
import { createServerSupabase } from "@/lib/supabase/server"

type Params = { params: Promise<{ id: string }> }

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("property.owners.form")
  return { title: t("editTitle") }
}

const asText = (value: unknown): string =>
  value === null || value === undefined ? "" : String(value)

export default async function EditOwner({ params }: Params) {
  const { id } = await params
  const user = await requireProductRole("property", "staff")
  const org = await getOrgContext()
  if (org?.isReadOnly) redirect(`/owners/${id}`)
  const t = await getTranslations("property.owners.form")

  const canReadSensitive = hasProductRole(user, "property", "manager")
  const supabase = await createServerSupabase()

  // The sensitive columns are prefilled only for a manager; a staff caller gets
  // no row from the view and their inputs stay blank, which the server action
  // reads as "leave unchanged" rather than "clear" (§15).
  const [ownerResult, sensitiveResult, internalResult] = await Promise.all([
    supabase
      .from("owners")
      .select(
        "id, name_en, name_ar, phone, email, cr_number, nationality, bank_name, management_fee_percent"
      )
      .eq("id", id)
      .is("deleted_at", null)
      .maybeSingle(),
    supabase
      .from("owners_sensitive")
      .select("civil_id, bank_account, iban")
      .eq("id", id)
      .maybeSingle(),
    supabase.from("owners_internal").select("notes").eq("id", id).maybeSingle(),
  ])

  const owner = ownerResult.data
  if (!owner) notFound()
  const sensitive = sensitiveResult.data

  const data: OwnerFormData = {
    id: owner.id,
    name_en: asText(owner.name_en),
    name_ar: asText(owner.name_ar),
    phone: asText(owner.phone),
    email: asText(owner.email),
    civil_id: asText(sensitive?.civil_id),
    cr_number: asText(owner.cr_number),
    nationality: asText(owner.nationality),
    bank_name: asText(owner.bank_name),
    bank_account: asText(sensitive?.bank_account),
    iban: asText(sensitive?.iban),
    management_fee_percent: asText(owner.management_fee_percent),
    notes: asText((internalResult.data as { notes: string | null } | null)?.notes),
  }

  return (
    <div className="mx-auto w-full max-w-4xl">
      <PageHeader title={t("editTitle")} />
      <OwnerForm owner={data} canReadSensitive={canReadSensitive} />
    </div>
  )
}
