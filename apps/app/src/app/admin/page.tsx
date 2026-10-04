import { AdminOverview } from "@/components/admin/overview"
import {
  getAdminMetrics,
  getBusinessSummary,
  getMapSummary,
  getRevenueSummary,
  listCheckoutRequests,
  listOrganizations,
  trialsOf,
} from "@/components/admin/data"
import { listProspects, pipelineForecast } from "@/lib/admin-prospects"
import type { Locale } from "@/i18n/config"
import { resolveLocale } from "@/i18n/locale"

/**
 * The Level-1 command centre (§11): the figures, fetched here in one round,
 * and drawn by AdminOverview (components/admin/overview.tsx), which says what
 * each row is for and keeps the page to one screen.
 */
export default async function AdminOverviewPage() {
  const locale = (await resolveLocale()) as Locale

  const [metrics, revenue, business, requests, prospects, map, orgs] = await Promise.all([
    getAdminMetrics(),
    getRevenueSummary(),
    getBusinessSummary(),
    listCheckoutRequests(),
    listProspects(),
    getMapSummary(),
    listOrganizations(),
  ])

  // Open checkout requests, in the vocabulary 0041 settles plus the older
  // spellings the subscribers page already tolerates. Null when the table is
  // not readable yet (pre-0038) — the pill simply stays away.
  const openRequests =
    requests === null
      ? null
      : requests.filter((request) =>
          ["requested", "new", "pending"].includes(request.status.toLowerCase())
        ).length

  return (
    <AdminOverview
      locale={locale}
      data={{
        metrics,
        revenue,
        business,
        openRequests,
        // 0071: the open pipeline, each prospect at the plan it was asked about
        pipeline: prospects ? pipelineForecast(prospects) : null,
        map,
        trials: trialsOf(orgs),
      }}
    />
  )
}
