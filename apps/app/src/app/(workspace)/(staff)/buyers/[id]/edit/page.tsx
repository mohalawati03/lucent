import type { Metadata } from "next"
import { notFound, redirect } from "next/navigation"
import { getTranslations } from "next-intl/server"

import { updateBuyer } from "@/components/sales/buyer-actions"
import { BuyerForm } from "@/components/sales/buyer-form"
import { PageHeader } from "@/components/shared/page-header"
import { resolveLocale } from "@/i18n/locale"
import { hasProductRole, requireProductRole } from "@/lib/auth"
import { baisaToOmrInput } from "@/lib/format"
import { getOrgContext } from "@/lib/org"
import { loadColleagues } from "@/lib/sales/colleagues"
import { createServerSupabase } from "@/lib/supabase/server"

type Params = { params: Promise<{ id: string }> }

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("sales.buyers")
  return { title: t("editTitle") }
}

export default async function EditBuyerPage({ params }: Params) {
  const { id } = await params
  const user = await requireProductRole("property", "staff")
  const [org, locale] = await Promise.all([getOrgContext(), resolveLocale()])
  if (org?.isReadOnly) redirect(`/buyers/${id}`)
  const t = await getTranslations("sales.buyers")
  const supabase = await createServerSupabase()
  const { data } = await supabase
    .from("buyers")
    .select(
      "id, name, phone, email, purpose, wants_types, areas, budget_min_baisa, budget_max_baisa, bedrooms_min, source, agent_user_id, status, notes"
    )
    .eq("id", id)
    .is("deleted_at", null)
    .maybeSingle()
  const row = data as Record<string, unknown> | null
  if (!row) notFound()
  const str = (v: unknown) => (v == null ? "" : String(v))
  const colleagues = hasProductRole(user, "property", "manager") ? await loadColleagues(locale) : []
  return (
    <div className="mx-auto w-full max-w-3xl">
      <PageHeader title={t("editTitle")} description={str(row.name)} />
      <BuyerForm
        mode="edit"
        action={updateBuyer.bind(null, id)}
        colleagues={colleagues}
        defaults={{
          name: str(row.name),
          phone: str(row.phone),
          email: str(row.email),
          purpose: str(row.purpose) || "live",
          wants_types: (row.wants_types as string[]) ?? [],
          areas: ((row.areas as string[]) ?? []).join(", "),
          budget_min_omr: row.budget_min_baisa == null ? "" : baisaToOmrInput(row.budget_min_baisa as number),
          budget_max_omr: row.budget_max_baisa == null ? "" : baisaToOmrInput(row.budget_max_baisa as number),
          bedrooms_min: str(row.bedrooms_min),
          source: str(row.source) || "office",
          agent_user_id: str(row.agent_user_id),
          status: str(row.status) || "active",
          notes: str(row.notes),
        }}
        cancelHref={`/buyers/${id}`}
      />
    </div>
  )
}
