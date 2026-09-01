"use client"

import { useTranslations } from "next-intl"

import { Badge } from "@/components/ui/badge"
import { TableScroller } from "@/components/shared/table-scroller"
import { IMPORT_TYPES } from "@/lib/import/fields"
import type { ImportType, ValidationSummary } from "@/lib/import/types"

const SAMPLE = 100

/**
 * The validation preview (§8.10): exactly what will be created, and which rows
 * carry errors, before anything is committed. Error rows are shown in full,
 * they are the work, while the valid rows show a sample so a large file never
 * paints thousands of DOM rows (§13). Row-level, never a single failure.
 */
export const ValidationPreview = ({
  type,
  summary,
}: {
  type: ImportType
  summary: ValidationSummary
}) => {
  const t = useTranslations("property.import")
  const tf = useTranslations("property.import.fields")
  const def = IMPORT_TYPES[type]

  const keyFields = def.fields
    .filter((f) => f.kind !== "bool")
    .slice(0, 5)
  const valid = summary.rows.filter((r) => r.status === "valid")
  const errors = summary.rows.filter((r) => r.status === "error")

  const cell = (values: Record<string, unknown>, display: Record<string, string>, key: string) =>
    display[key] ?? (values[key] === null || values[key] === undefined ? "" : String(values[key]))

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center gap-2 text-sm">
        <Badge variant="outline">{t("review.total", { count: summary.total })}</Badge>
        <Badge variant="cleared">{t("review.valid", { count: summary.valid })}</Badge>
        {summary.errors > 0 && (
          <Badge variant="bounced">{t("review.errors", { count: summary.errors })}</Badge>
        )}
      </div>

      {summary.shareBalance && summary.shareBalance.length > 0 && (
        <div className="rounded-lg border border-overdue-surface bg-overdue-surface/60 p-3 text-sm text-overdue">
          <p className="font-medium">{t("review.shareBalanceTitle")}</p>
          <ul className="mt-1 list-disc space-y-0.5 ps-5">
            {summary.shareBalance.map((issue) => (
              <li key={issue.buildingRef} className="numeric">
                {t("review.shareBalanceRow", {
                  building: issue.buildingName,
                  total: issue.total,
                })}
              </li>
            ))}
          </ul>
        </div>
      )}

      {errors.length > 0 && (
        <section className="flex flex-col gap-2">
          <h3 className="heading text-sm">{t("review.errorsTitle")}</h3>
          <TableScroller surface="plane" className="bg-card">
            <table className="w-full text-sm">
              <thead className="bg-muted/60">
                <tr>
                  <th className="p-2 ps-3 text-start font-medium">{t("review.rowColumn")}</th>
                  <th className="p-2 text-start font-medium">{t("review.problemColumn")}</th>
                </tr>
              </thead>
              <tbody>
                {errors.map((row) => (
                  <tr key={row.row} className="border-t border-border align-top">
                    <td className="numeric p-2 ps-3 tabular-nums">{row.row}</td>
                    <td className="p-2">
                      <ul className="space-y-0.5">
                        {row.errors.map((err, i) => (
                          <li key={i}>
                            <span className="font-medium">{tf(err.field)}</span>
                            {": "}
                            <span className="text-muted-foreground">
                              {t(`errors.${err.code}`, { ...err.params })}
                            </span>
                          </li>
                        ))}
                      </ul>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </TableScroller>
        </section>
      )}

      {valid.length > 0 && (
        <section className="flex flex-col gap-2">
          <h3 className="heading text-sm">{t("review.willCreateTitle")}</h3>
          <TableScroller surface="plane" className="bg-card">
            <table className="w-full text-sm">
              <thead className="bg-muted/60">
                <tr>
                  <th className="p-2 ps-3 text-start font-medium">{t("review.rowColumn")}</th>
                  {keyFields.map((f) => (
                    <th key={f.key} className="p-2 text-start font-medium whitespace-nowrap">
                      {tf(f.key)}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {valid.slice(0, SAMPLE).map((row) => (
                  <tr key={row.row} className="border-t border-border">
                    <td className="numeric p-2 ps-3 tabular-nums">{row.row}</td>
                    {keyFields.map((f) => (
                      <td key={f.key} className="p-2 whitespace-nowrap">
                        {cell(row.values, row.display, f.key)}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </TableScroller>
          {valid.length > SAMPLE && (
            <p className="text-xs text-muted-foreground">
              {t("review.sampleNote", { shown: SAMPLE, total: valid.length })}
            </p>
          )}
        </section>
      )}
    </div>
  )
}
