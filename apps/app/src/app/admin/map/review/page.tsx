import { getTranslations } from "next-intl/server"

import { ReviewQueue } from "@/components/map/review-queue"
import { PageHeader } from "@/components/shared/page-header"
import { signMapMedia } from "@/lib/map/server"
import type { BuildingRow } from "@/lib/map/types"
import { createServerSupabase } from "@/lib/supabase/server"

/**
 * THE REVIEW QUEUE (founder brief §4) — the laptop half of the voice capture:
 * every pin captured by voice or photo (or with weak GPS) waits here with its
 * transcript, audio and photos beside the fields the transcript filled, for a
 * person to confirm, correct or delete. Keyboard first: Enter confirms, E
 * edits, D deletes, J and K move through the queue.
 */
export default async function MapReviewPage() {
  const t = await getTranslations("admin.mapReview")
  const supabase = await createServerSupabase()
  const { data, error } = await supabase.rpc("map_review_queue", { p_limit: 200 })
  const rows = (data ?? []) as BuildingRow[]
  const media = error ? {} : await signMapMedia(supabase, rows.flatMap((r) => [...(r.photos ?? []), r.voice_note_path ?? ""]))

  return (
    <>
      <PageHeader title={t("title")} description={t("description")} />
      {error ? (
        <div className="rounded-lg border border-dashed border-border bg-card px-4 py-6">
          <p className="max-w-prose text-sm text-muted-foreground">{t("unavailable")}</p>
        </div>
      ) : (
        <ReviewQueue rows={rows} media={media} />
      )}
    </>
  )
}
