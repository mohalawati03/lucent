import Link from "next/link"
import { getTranslations } from "next-intl/server"

import { RecordCard, RecordCardHeader } from "@/components/shared/record-card"
import { resolveLocale } from "@/i18n/locale"
import { formatDate, formatMoney } from "@/lib/format"
import { createServerSupabase } from "@/lib/supabase/server"

import { MaintenanceStatusBadge } from "./status-badge"
import type { MaintenancePriority, MaintenanceStatus } from "./schema"

type Row = {
  id: string
  title: string
  priority: MaintenancePriority
  status: MaintenanceStatus
  created_at: string
}

/**
 * The unit page's "Maintenance" section (§8.4.2 seam, filled by §8.8): every
 * request raised on this unit, newest first, with its status. Cost is merged
 * from the staff-gated internal view (the base table's client grant withholds
 * it). Read under maintenance_requests_staff_select, so this is staff-visible —
 * a single request's own cost is data entry, not a financial aggregate (§2).
 */
export const UnitMaintenanceSection = async ({ unitId }: { unitId: string }) => {
  const [t, locale] = await Promise.all([
    getTranslations("property.maintenance"),
    resolveLocale(),
  ])

  const supabase = await createServerSupabase()
  const { data } = await supabase
    .from("maintenance_requests")
    .select("id, title, priority, status, created_at")
    .eq("unit_id", unitId)
    .is("deleted_at", null)
    .order("created_at", { ascending: false })
    .limit(20)

  const rows = (data ?? []) as Row[]

  const costByRequest = new Map<string, number>()
  if (rows.length > 0) {
    const { data: internal } = await supabase
      .from("maintenance_requests_internal")
      .select("id, cost_baisa")
      .in("id", rows.map((r) => r.id))
    for (const row of internal ?? []) {
      costByRequest.set(row.id as string, Number(row.cost_baisa ?? 0))
    }
  }

  return (
    // A PLANE on the warm canvas, in the record pages card geometry, with the
    // requests parted by hairlines rather than each one drawn as its own box.
    <RecordCard as="section">
      <RecordCardHeader title={t("unitSectionTitle")} />
      {rows.length === 0 ? (
        <p className="text-sm text-muted-foreground">{t("unitEmpty")}</p>
      ) : (
        <ul className="flex flex-col">
          {rows.map((r) => {
            const cost = costByRequest.get(r.id) ?? 0
            return (
              <li
                key={r.id}
                className="flex items-center justify-between gap-3 border-t border-hairline py-3 text-sm first:border-0 first:pt-0 last:pb-0"
              >
                <span className="flex min-w-0 flex-col gap-0.5">
                  <Link
                    href={`/maintenance/${r.id}`}
                    className="truncate font-medium text-brand-ink hover:underline"
                  >
                    {r.title}
                  </Link>
                  <span className="numeric text-2xs text-tertiary-foreground">
                    {formatDate(r.created_at, locale)} · {t(`priority.${r.priority}`)}
                  </span>
                </span>
                <span className="flex shrink-0 items-center gap-2">
                  {cost > 0 && <span className="numeric">{formatMoney(cost, locale)}</span>}
                  <MaintenanceStatusBadge status={r.status} label={t(`status.${r.status}`)} />
                </span>
              </li>
            )
          })}
        </ul>
      )}
    </RecordCard>
  )
}
