"use client"

import { useTranslations } from "next-intl"

import { selectClass } from "@/components/ui/select"
import { TableScroller } from "@/components/shared/table-scroller"
import { cn } from "@/lib/utils"
import { IMPORT_TYPES } from "@/lib/import/fields"
import type { ImportType } from "@/lib/import/types"

/**
 * The column-mapping step (§8.10): the office's own spreadsheet headers on the
 * left choice, our fields on the right. A best-guess mapping is filled in by
 * alias match and remembered per import type, so a returning office confirms
 * rather than redoes it.
 */
export const ColumnMapper = ({
  type,
  headers,
  mapping,
  onChange,
}: {
  type: ImportType
  headers: string[]
  mapping: Record<string, string>
  onChange: (mapping: Record<string, string>) => void
}) => {
  const t = useTranslations("property.import")
  const def = IMPORT_TYPES[type]

  const set = (fieldKey: string, header: string) => {
    const next = { ...mapping }
    if (header === "") delete next[fieldKey]
    else next[fieldKey] = header
    onChange(next)
  }

  return (
    <TableScroller surface="plane" className="bg-card">
      <table className="w-full text-sm">
        <thead className="bg-muted/60">
          <tr className="text-start">
            <th className="p-2 text-start font-medium ps-3">{t("map.ourField")}</th>
            <th className="p-2 text-start font-medium">{t("map.yourColumn")}</th>
          </tr>
        </thead>
        <tbody>
          {def.fields.map((field) => {
            const value = mapping[field.key] ?? ""
            const missing = field.required && value === ""
            return (
              <tr key={field.key} className="border-t border-border">
                <td className="p-2 ps-3 align-middle">
                  <span className="font-medium">{t(`fields.${field.key}`)}</span>
                  {field.required && (
                    <span className="ms-1 text-destructive-ink" aria-hidden>
                      *
                    </span>
                  )}
                </td>
                <td className="p-2 align-middle">
                  <select
                    aria-label={t(`fields.${field.key}`)}
                    aria-invalid={missing}
                    value={value}
                    onChange={(e) => set(field.key, e.target.value)}
                    className={cn(selectClass, "min-w-40")}
                  >
                    <option value="">
                      {field.required ? t("map.chooseRequired") : t("map.notMapped")}
                    </option>
                    {headers.map((header) => (
                      <option key={header} value={header}>
                        {header}
                      </option>
                    ))}
                  </select>
                </td>
              </tr>
            )
          })}
        </tbody>
      </table>
    </TableScroller>
  )
}
