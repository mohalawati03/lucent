import { getTranslations } from "next-intl/server"

import { ResearchList, type ResearchRow } from "@/components/map/research-list"
import { PageHeader } from "@/components/shared/page-header"
import { createServerSupabase } from "@/lib/supabase/server"

/**
 * "بحث عن رقم" (founder brief §2): the Heather pins — pinned, with no number
 * and no contact yet — biggest first, so the desk hours go to the buildings
 * that would matter most. A number found (from the sign's photo, a neighbour,
 * the municipality) is typed straight in, and the pin moves to the call list.
 */
export default async function MapResearchPage() {
  const t = await getTranslations("admin.mapResearch")
  const supabase = await createServerSupabase()
  const { data, error } = await supabase.rpc("map_research_list", { p_limit: 300 })

  return (
    <>
      <PageHeader title={t("title")} description={t("description")} />
      {error ? (
        <div className="rounded-lg border border-dashed border-border bg-card px-4 py-6">
          <p className="max-w-prose text-sm text-muted-foreground">{t("unavailable")}</p>
        </div>
      ) : (
        <ResearchList rows={(data ?? []) as ResearchRow[]} />
      )}
    </>
  )
}
