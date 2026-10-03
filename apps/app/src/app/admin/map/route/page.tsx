import { getTranslations } from "next-intl/server"

import { RoutePlanner } from "@/components/map/route-planner"
import { PageHeader } from "@/components/shared/page-header"

/**
 * ROUTE PLANNING (founder brief §4): pick an area and who to visit, and the
 * stops come back in driving order from where the phone is — handed to Google
 * Maps as multi-stop directions, or to WhatsApp as a list.
 */
export default async function MapRoutePage() {
  const t = await getTranslations("admin.mapRoute")
  return (
    <>
      <PageHeader title={t("title")} description={t("description")} />
      <RoutePlanner />
    </>
  )
}
