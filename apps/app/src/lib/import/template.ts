import "server-only"

import type { Locale } from "@/i18n/config"
import { buildWorkbookBase64, type Sheet } from "@/lib/xlsx/build"

import { IMPORT_TYPES } from "./fields"
import type { FieldDef, FieldKind, ImportType } from "./types"

/**
 * Everything the template needs in words, resolved from next-intl by the caller
 * so this stays free of the message layer. The Template sheet's first row is the
 * header the office fills under, nothing above it, so a filled-in template
 * uploads straight back without a title row confusing the parser. The letterhead
 * and the field guide live on a second sheet instead.
 */
export type TemplateText = {
  templateSheet: string
  guideSheet: string
  guideColumn: string
  guideRequired: string
  guideFormat: string
  requiredMark: string
  yes: string
  title: string
  orgName: string
  poweredBy: string
  preparedLabel: string
  preparedValue: string
  headerOnlyNote?: string
  fieldLabel: (key: string) => string
  kindHint: (kind: FieldKind) => string
}

const header = (field: FieldDef, text: TemplateText): string => {
  const label = text.fieldLabel(field.key)
  return field.required ? `${label} ${text.requiredMark}` : label
}

const formatHint = (field: FieldDef, text: TemplateText): string => {
  if (field.kind === "enum" && field.enumValues) {
    return `${text.kindHint("enum")}: ${field.enumValues.join(", ")}`
  }
  return text.kindHint(field.kind)
}

export const buildTemplateBase64 = (
  type: ImportType,
  locale: Locale,
  text: TemplateText
): string => {
  const def = IMPORT_TYPES[type]

  const templateSheet: Sheet = {
    name: text.templateSheet,
    rows: [def.fields.map((f) => header(f, text))],
    widths: def.fields.map(() => 20),
  }

  const guideRows: (string | null)[][] = [
    [text.title],
    [text.orgName],
    [`${text.preparedLabel}: ${text.preparedValue}`],
    [],
  ]
  if (text.headerOnlyNote) guideRows.push([text.headerOnlyNote], [])
  guideRows.push([text.guideColumn, text.guideRequired, text.guideFormat])
  for (const field of def.fields) {
    guideRows.push([
      text.fieldLabel(field.key),
      field.required ? text.requiredMark : "",
      formatHint(field, text),
    ])
  }
  guideRows.push([], [text.poweredBy])

  const guideSheet: Sheet = {
    name: text.guideSheet,
    rows: guideRows,
    widths: [26, 12, 44],
  }

  return buildWorkbookBase64([templateSheet, guideSheet], locale)
}
