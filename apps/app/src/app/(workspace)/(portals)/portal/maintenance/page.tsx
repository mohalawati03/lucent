import type { Metadata } from "next"
import { getTranslations } from "next-intl/server"

import { MaintenanceForm } from "@/components/portal/tenant/maintenance/maintenance-form"
import {
  RequestList,
  type MaintenanceRow,
} from "@/components/portal/tenant/maintenance/request-list"
import { EmptyState } from "@/components/shared/empty-state"
import { PageHeader } from "@/components/shared/page-header"
import { RecordCard, RecordCardHeader } from "@/components/shared/record-card"
import { resolveLocale } from "@/i18n/locale"
import { displayName } from "@/lib/format"
import { requirePortalContext } from "@/lib/portal/tenant-context"
import { signMaintenancePhotos } from "@/lib/storage/maintenance-photos"
import { createServerSupabase } from "@/lib/supabase/server"

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("portal.tenant.maintenance")
  return { title: t("title") }
}

type Row = {
  id: string
  title: string
  description: string | null
  priority: MaintenanceRow["priority"]
  status: MaintenanceRow["status"]
  photo_urls: string[] | null
  created_at: string
}

/**
 * The tenant's maintenance surface (§10). Raising a fault and watching the ones
 * already raised, on one column.
 *
 * The read is untouched: maintenance_requests_tenant_portal_select gives them
 * their own requests and no one else's without this page knowing who they are,
 * and the photo keys are signed here into short-lived URLs (§15). The form,
 * its action and its guards are exactly as they were.
 *
 * IDENTITY BEFORE ANY DATA TOUCH, like every other page under this shell. This
 * was the one tenant page opening on the NON-throwing getPortalContext(), which
 * left the redirect entirely to the layout above — and a layout is a clean
 * landing, not a boundary. requirePortalContext() costs nothing extra (the
 * resolver is cache()d and the layout has already resolved it) and it changes
 * nothing a tenant sees: a tenant the office has not yet given a contract still
 * resolves to a context with a null unit, so the "no unit yet" empty below is
 * reached exactly as before. Only a caller who is not a tenant of this host now
 * meets the redirect here as well as upstairs.
 *
 * What changed is the dress. The report form sits on `RecordCard` — the
 * workspace's borderless 27px plane with the record page's title row — instead
 * of the 20px ui/card with a ledger-ruled header; the history stands under the
 * same 20px/500 section heading the office's own cards use; and both empties
 * are the app's `EmptyState`, so a tenant with nothing to see reads the same
 * instruction shape a manager does.
 */
export default async function MaintenancePage() {
  const [t, locale, context] = await Promise.all([
    getTranslations("portal.tenant.maintenance"),
    resolveLocale(),
    requirePortalContext(),
  ])

  const unitLabel = context?.unit
    ? `${displayName(context.unit.buildingNameEn ?? "", context.unit.buildingNameAr, locale)} · ${context.unit.unitNumber}`.trim()
    : ""

  const supabase = await createServerSupabase()
  const { data } = await supabase
    .from("maintenance_requests")
    .select("id, title, description, priority, status, photo_urls, created_at")
    .is("deleted_at", null)
    .order("created_at", { ascending: false })

  const rows = (data ?? []) as Row[]

  // Sign every photo key across the whole list in one round trip (§13, no N+1).
  const allKeys = rows.flatMap((r) => r.photo_urls ?? [])
  const signed = await signMaintenancePhotos(allKeys)

  const requests: MaintenanceRow[] = rows.map((r) => ({
    id: r.id,
    title: r.title,
    description: r.description,
    priority: r.priority,
    status: r.status,
    createdAt: r.created_at,
    photoUrls: (r.photo_urls ?? [])
      .map((key) => signed.get(key))
      .filter((url): url is string => Boolean(url)),
  }))

  return (
    <div className="flex w-full flex-col">
      <PageHeader title={t("title")} titleHidden rule={false} />

      <div className="flex flex-col gap-3">
        {context?.unit ? (
          <RecordCard as="section">
            <RecordCardHeader title={t("newHeading")} />
            <MaintenanceForm unitLabel={unitLabel} />
          </RecordCard>
        ) : (
          <EmptyState title={t("noUnitTitle")} body={t("noUnitBody")} />
        )}

        <section className="flex flex-col gap-3">
          <h2 className="text-lg font-medium text-foreground">
            {t("historyHeading")}
          </h2>
          {requests.length === 0 ? (
            <EmptyState title={t("emptyTitle")} body={t("emptyBody")} />
          ) : (
            <RequestList requests={requests} />
          )}
        </section>
      </div>
    </div>
  )
}
