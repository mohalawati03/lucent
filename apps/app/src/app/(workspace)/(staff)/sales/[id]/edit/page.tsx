import type { Metadata } from "next"
import { notFound, redirect } from "next/navigation"
import { getTranslations } from "next-intl/server"

import { updateListing } from "@/components/sales/actions"
import { ListingForm } from "@/components/sales/listing-form"
import { PageHeader } from "@/components/shared/page-header"
import { resolveLocale } from "@/i18n/locale"
import { hasProductRole, requireProductRole } from "@/lib/auth"
import { baisaToOmrInput } from "@/lib/format"
import { getOrgContext } from "@/lib/org"
import { loadColleagues } from "@/lib/sales/colleagues"
import { createServerSupabase } from "@/lib/supabase/server"

type Params = { params: Promise<{ id: string }> }

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("sales.listing")
  return { title: t("editTitle") }
}

/** Changing a listing's terms: its agent, or a manager. Anyone else is sent back. */
export default async function EditListingPage({ params }: Params) {
  const { id } = await params
  const user = await requireProductRole("property", "staff")
  const [org, locale] = await Promise.all([getOrgContext(), resolveLocale()])
  if (org?.isReadOnly) redirect(`/sales/${id}`)
  const t = await getTranslations("sales.listing")
  const isManager = hasProductRole(user, "property", "manager")

  const supabase = await createServerSupabase()
  const { data } = await supabase
    .from("unit_sale_listings")
    .select(
      "id, status, asking_price_baisa, commission_percent, listing_share_percent, agent_user_id, title_en, title_ar, description_en, description_ar, published, notes"
    )
    .eq("id", id)
    .is("deleted_at", null)
    .maybeSingle()
  const row = data as Record<string, unknown> | null
  if (!row) notFound()
  if (!isManager && row.agent_user_id !== user.id) redirect(`/sales/${id}`)
  if (row.status === "sold" || row.status === "withdrawn") redirect(`/sales/${id}`)

  const str = (v: unknown) => (v == null ? "" : String(v))
  return (
    <div className="mx-auto w-full max-w-3xl">
      <PageHeader title={t("editTitle")} />
      <ListingForm
        mode="edit"
        action={updateListing.bind(null, id)}
        colleagues={isManager ? await loadColleagues(locale) : []}
        defaults={{
          asking_price_omr: baisaToOmrInput(row.asking_price_baisa as number),
          commission_percent: str(row.commission_percent),
          listing_share_percent: str(row.listing_share_percent),
          agent_user_id: str(row.agent_user_id),
          title_en: str(row.title_en),
          title_ar: str(row.title_ar),
          description_en: str(row.description_en),
          description_ar: str(row.description_ar),
          published: Boolean(row.published),
          notes: str(row.notes),
        }}
        cancelHref={`/sales/${id}`}
      />
    </div>
  )
}
