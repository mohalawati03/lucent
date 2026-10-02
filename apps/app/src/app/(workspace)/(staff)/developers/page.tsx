import type { Metadata } from "next"
import { getTranslations } from "next-intl/server"

import { AddDeveloper, DeveloperCard, type DeveloperView } from "@/components/sales/developer-panels"
import { CollectionPage } from "@/components/shared/collection-page"
import { EmptyState } from "@/components/shared/empty-state"
import { resolveLocale } from "@/i18n/locale"
import { requireProductRole } from "@/lib/auth"
import { displayName } from "@/lib/format"
import { getOrgContext } from "@/lib/org"
import { createServerSupabase } from "@/lib/supabase/server"

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("sales.developers")
  return { title: t("title") }
}

/**
 * THE DEVELOPERS (the website's /developers page). The developers the office
 * sells alongside: which projects each one shares, whether they see prices,
 * and who logs in for them. Managers only — sharing a project is a commercial
 * decision.
 */
export default async function DevelopersPage() {
  await requireProductRole("property", "manager")
  const [org, locale] = await Promise.all([getOrgContext(), resolveLocale()])
  const t = await getTranslations("sales.developers")
  const canWrite = !org?.isReadOnly

  const supabase = await createServerSupabase()
  const [devsRes, sharesRes, loginsRes, buildingsRes] = await Promise.all([
    supabase.from("developers").select("id, name_en, name_ar, show_prices").is("deleted_at", null).order("name_en"),
    supabase.from("developer_buildings").select("developer_id, building_id"),
    supabase.from("developer_members").select("id, developer_id, email, name"),
    supabase
      .from("buildings")
      .select("id, name_en, name_ar")
      .is("deleted_at", null)
      .eq("kind", "building")
      .order("name_en"),
  ])

  const shares = (sharesRes.data ?? []) as { developer_id: string; building_id: string }[]
  const logins = (loginsRes.data ?? []) as { id: string; developer_id: string; email: string | null; name: string | null }[]
  const developers: DeveloperView[] = ((devsRes.data ?? []) as { id: string; name_en: string; name_ar: string | null; show_prices: boolean }[]).map(
    (d) => ({
      id: d.id,
      name: displayName(d.name_en, d.name_ar, locale),
      showPrices: d.show_prices,
      sharedBuildingIds: shares.filter((s) => s.developer_id === d.id).map((s) => s.building_id),
      logins: logins
        .filter((l) => l.developer_id === d.id)
        .map((l) => ({ id: l.id, label: [l.name, l.email].filter(Boolean).join(" · ") || "–" })),
    })
  )
  const buildings = ((buildingsRes.data ?? []) as { id: string; name_en: string; name_ar: string | null }[]).map((b) => ({
    id: b.id,
    name: displayName(b.name_en, b.name_ar, locale),
  }))

  return (
    <CollectionPage hideTitle rule={false} title={t("title")} action={canWrite ? <AddDeveloper /> : undefined}>
      {developers.length === 0 ? (
        <EmptyState title={t("emptyTitle")} body={t("emptyBody")} action={canWrite ? <AddDeveloper /> : undefined} />
      ) : (
        <div className="flex flex-col gap-4">
          <p className="max-w-prose text-sm text-muted-foreground">{t("intro")}</p>
          {developers.map((d) => (
            <DeveloperCard key={d.id} developer={d} buildings={buildings} />
          ))}
        </div>
      )}
    </CollectionPage>
  )
}
