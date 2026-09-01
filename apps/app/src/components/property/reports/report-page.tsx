import { getTranslations } from "next-intl/server"

import { PageHeader } from "@/components/shared/page-header"
import { resolveLocale } from "@/i18n/locale"
import { requireProductRole } from "@/lib/auth"
import { displayName } from "@/lib/format"
import { createServerSupabase } from "@/lib/supabase/server"
import {
  REPORT_FILTERS,
  loadReportModel,
  type RawFilters,
} from "@/lib/reports/definitions"
import type { ReportKey } from "@/lib/reports/projectors"

import { ReportFilters } from "./report-filters"
import { ReportExports } from "./report-exports"
import { ReportView } from "./report-view"

/**
 * The shared shell every §8.9 report page renders: gate to manager+ (financial,
 * §2, defence in depth over RLS), load the building list for the filter, load and
 * project the report, and lay out the header, the filter bar, the export controls
 * and the dense table. Each report page is a thin wrapper naming its key.
 */

export const HUB_KEY: Record<ReportKey, string> = {
  "rent-roll": "rentRoll",
  collections: "collections",
  vacancy: "vacancy",
  "cheque-register": "chequeRegister",
  "expense-summary": "expenseSummary",
}

type Search = Record<string, string | string[] | undefined>

const one = (v: string | string[] | undefined): string | undefined =>
  Array.isArray(v) ? v[0] : v

export const ReportPage = async ({
  reportKey,
  searchParams,
}: {
  reportKey: ReportKey
  searchParams: Promise<Search>
}) => {
  await requireProductRole("property", "manager")

  const [locale, params, t] = await Promise.all([
    resolveLocale(),
    searchParams,
    getTranslations("property.reports"),
  ])

  const spec = REPORT_FILTERS[reportKey]
  const raw: RawFilters = {
    building: one(params.building),
    from: one(params.from),
    to: one(params.to),
    status: one(params.status),
    // The clicked column and its direction. They travel with the filters so the
    // PDF and the workbook are ordered the way the screen is (§8.9).
    sort: one(params.sort),
    dir: one(params.dir),
  }

  const supabase = await createServerSupabase()

  const [buildingsRes, { model }] = await Promise.all([
    spec.building
      ? supabase.from("buildings").select("id, name_en, name_ar").is("deleted_at", null)
      : Promise.resolve({ data: [] }),
    loadReportModel(supabase, reportKey, raw, locale),
  ])

  const buildings = (
    (buildingsRes.data ?? []) as { id: string; name_en: string; name_ar: string | null }[]
  )
    .map((b) => ({ id: b.id, name: displayName(b.name_en, b.name_ar, locale) }))
    .sort((a, b) => a.name.localeCompare(b.name))

  return (
    <div className="mx-auto w-full max-w-7xl">
      <PageHeader
        title={model.title}
        description={t(`hub.${HUB_KEY[reportKey]}.body`)}
        actions={<ReportExports reportKey={reportKey} filters={raw} locale={locale} />}
      />

      <div className="flex flex-col gap-3">
        <ReportFilters
          spec={spec}
          buildings={buildings}
          building={raw.building ?? ""}
          from={raw.from ?? ""}
          to={raw.to ?? ""}
          status={raw.status ?? ""}
        />

        <dl className="flex flex-wrap gap-x-6 gap-y-1 text-sm text-muted-foreground">
          {model.meta.map((m, i) => (
            <div key={i} className="flex gap-1.5">
              <dt>{m.label}:</dt>
              <dd className="numeric text-foreground">{m.value}</dd>
            </div>
          ))}
        </dl>

        <ReportView model={model} />
      </div>
    </div>
  )
}
