import { getTranslations } from "next-intl/server"

import { FillPlacesButton } from "@/components/map/fill-places-button"
import { PageHeader } from "@/components/shared/page-header"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import type { Locale } from "@/i18n/config"
import { resolveLocale } from "@/i18n/locale"
import { formatNumber } from "@/lib/format"
import { createServerSupabase } from "@/lib/supabase/server"

type CoverageRow = {
  governorate: string | null
  wilayat: string | null
  area: string | null
  pinned: number
  no_number: number
  with_phone: number
  contacted: number
  clients: number
  not_contacted: number
  units: number
}

const FIGURES = ["pinned", "no_number", "with_phone", "not_contacted", "contacted", "clients", "units"] as const

/**
 * COVERAGE (founder brief §4): per wilayat and area, how much of it is
 * pinned, how much still needs a number found (Heather), how much is waiting
 * to be called (Dusty), and how far the calling has got. Read down it to see
 * where the next drive should go.
 */
export default async function MapCoveragePage() {
  const [t, locale] = await Promise.all([getTranslations("admin.mapCoverage"), resolveLocale() as Promise<Locale>])
  const supabase = await createServerSupabase()
  const { data, error } = await supabase.rpc("map_coverage")
  const rows = (data ?? []) as CoverageRow[]

  const totals = FIGURES.reduce(
    (acc, k) => ({ ...acc, [k]: rows.reduce((sum, r) => sum + Number(r[k] ?? 0), 0) }),
    {} as Record<(typeof FIGURES)[number], number>
  )
  const unplaced = rows.filter((r) => !r.governorate).reduce((sum, r) => sum + Number(r.pinned), 0)
  const n = (v: number) => formatNumber(v, locale, 0)

  // governorate → wilayat → areas, each with its own subtotal
  const groups = new Map<string, Map<string, CoverageRow[]>>()
  for (const r of rows) {
    const g = r.governorate ?? t("unplaced")
    const w = r.wilayat ?? "—"
    if (!groups.has(g)) groups.set(g, new Map())
    const byW = groups.get(g)!
    if (!byW.has(w)) byW.set(w, [])
    byW.get(w)!.push(r)
  }

  return (
    <>
      <PageHeader
        title={t("title")}
        description={t("description")}
        actions={unplaced > 0 ? <FillPlacesButton count={unplaced} /> : undefined}
      />
      {error ? (
        <div className="rounded-lg border border-dashed border-border bg-card px-4 py-6">
          <p className="max-w-prose text-sm text-muted-foreground">{t("unavailable")}</p>
        </div>
      ) : (
        <div className="flex flex-col gap-6">
          <dl className="grid grid-cols-2 gap-3 sm:grid-cols-4 xl:grid-cols-7">
            {FIGURES.map((k) => (
              <div key={k} className="rounded-[1.25rem] border border-border bg-card px-4 py-3">
                <dt className="text-sm text-muted-foreground">{t(`figures.${k}`)}</dt>
                <dd className="text-2xl font-semibold tabular-nums">{n(totals[k])}</dd>
              </div>
            ))}
          </dl>

          <div className="overflow-x-auto rounded-[1.25rem] border border-border bg-card">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>{t("place")}</TableHead>
                  {FIGURES.map((k) => (
                    <TableHead key={k} className="text-end">
                      {t(`figures.${k}`)}
                    </TableHead>
                  ))}
                </TableRow>
              </TableHeader>
              <TableBody>
                {[...groups.entries()].map(([gov, byW]) => (
                  <GovernorateRows key={gov} gov={gov} byW={byW} n={n} />
                ))}
              </TableBody>
            </Table>
          </div>
        </div>
      )}
    </>
  )
}

function GovernorateRows({ gov, byW, n }: { gov: string; byW: Map<string, CoverageRow[]>; n: (v: number) => string }) {
  const sum = (list: CoverageRow[], k: (typeof FIGURES)[number]) => list.reduce((s, r) => s + Number(r[k] ?? 0), 0)
  const all = [...byW.values()].flat()
  return (
    <>
      <TableRow className="bg-muted/60">
        <TableCell className="font-semibold">{gov}</TableCell>
        {FIGURES.map((k) => (
          <TableCell key={k} className="text-end font-semibold tabular-nums">
            {n(sum(all, k))}
          </TableCell>
        ))}
      </TableRow>
      {[...byW.entries()].map(([wil, areas]) => (
        <WilayatRows key={wil} wil={wil} areas={areas} n={n} sum={sum} />
      ))}
    </>
  )
}

function WilayatRows({
  wil,
  areas,
  n,
  sum,
}: {
  wil: string
  areas: CoverageRow[]
  n: (v: number) => string
  sum: (list: CoverageRow[], k: (typeof FIGURES)[number]) => number
}) {
  return (
    <>
      <TableRow>
        <TableCell className="ps-6 font-medium">{wil}</TableCell>
        {FIGURES.map((k) => (
          <TableCell key={k} className="text-end font-medium tabular-nums">
            {n(sum(areas, k))}
          </TableCell>
        ))}
      </TableRow>
      {areas.map((a) => (
        <TableRow key={`${wil}-${a.area ?? ""}`}>
          <TableCell className="ps-10 text-muted-foreground">{a.area ?? "—"}</TableCell>
          {FIGURES.map((k) => (
            <TableCell key={k} className="text-end tabular-nums text-muted-foreground">
              {n(Number(a[k] ?? 0))}
            </TableCell>
          ))}
        </TableRow>
      ))}
    </>
  )
}
