import { IMPORT_TYPES } from "./fields"
import { coerceCell } from "./normalize"
import type {
  FieldError,
  ImportType,
  RowResult,
  ShareBalanceIssue,
  ValidationSummary,
} from "./types"

/**
 * Everything the validator needs from the database, fetched once by the server
 * action and handed in so this stays pure and testable. Ref resolution (a
 * building or owner name → its id) and duplicate detection both need it; nothing
 * here talks to Supabase itself.
 */
export type Lookups = {
  /** entity → normalised match value → row id, or null when the value is ambiguous. */
  refs: Record<"building" | "owner" | "tenant", Map<string, string | null>>
  /** id → display name, for showing the resolved ref and naming a building. */
  names: Map<string, string>
  /** Composite dedupe keys already present in the database for this type. */
  existing: Set<string>
  /** building id → percent its active shares already total in the database. */
  shareTotals: Map<string, number>
}

export const norm = (value: unknown): string =>
  String(value ?? "").trim().toLowerCase().replace(/\s+/g, " ")

const SHARE_EPSILON = 0.001

/**
 * Apply a header→field mapping to one raw row and validate every cell. Refs are
 * resolved against the lookups; a resolved ref's value becomes the foreign-key
 * id (building_id, owner_id) so the committer writes ids, not names.
 */
const validateRow = (
  type: ImportType,
  rowNumber: number,
  raw: Record<string, string>,
  mapping: Record<string, string>,
  lookups: Lookups
): RowResult => {
  const def = IMPORT_TYPES[type]
  const values: Record<string, unknown> = {}
  const display: Record<string, string> = {}
  const errors: FieldError[] = []

  for (const field of def.fields) {
    const header = mapping[field.key]
    const cell = header ? raw[header] : ""
    const result = coerceCell(field, cell)

    if (result.error) {
      errors.push({ field: field.key, code: result.error, params: errorParams(field) })
      values[field.key] = null
      continue
    }

    if (field.kind === "ref" && result.value) {
      const table = lookups.refs[field.ref!.entity]
      const resolved = table.get(norm(result.value))
      if (resolved === undefined) {
        errors.push({ field: field.key, code: "refNotFound" })
        values[field.key] = null
      } else if (resolved === null) {
        errors.push({ field: field.key, code: "refAmbiguous" })
        values[field.key] = null
      } else {
        // building_ref → building_id, owner_ref → owner_id, tenant_ref → tenant_id
        values[`${field.ref!.entity}_id`] = resolved
        values[field.key] = resolved
        display[field.key] = lookups.names.get(resolved) ?? String(result.value)
      }
      continue
    }

    values[field.key] = result.value
    if (result.display) display[field.key] = result.display
  }

  return {
    row: rowNumber,
    status: errors.length === 0 ? "valid" : "error",
    values,
    display,
    errors,
  }
}

const errorParams = (field: {
  maxLength?: number
  min?: number
  max?: number
  enumValues?: string[]
}): Record<string, string | number> | undefined => {
  if (field.maxLength) return { max: field.maxLength }
  if (field.enumValues) return { values: field.enumValues.join(", ") }
  if (field.min !== undefined || field.max !== undefined) {
    return { min: field.min ?? "", max: field.max ?? "" }
  }
  return undefined
}

/** The composite dedupe key for a row, built from its coerced/resolved values. */
const dedupeKey = (
  dedupeOn: string[],
  values: Record<string, unknown>
): string | null => {
  const parts = dedupeOn.map((field) => norm(values[field]))
  if (parts.some((p) => p === "")) return null // an incomplete key never collides
  return parts.join("|")
}

export const validateImport = (
  type: ImportType,
  rawRows: Record<string, string>[],
  mapping: Record<string, string>,
  lookups: Lookups
): ValidationSummary => {
  const def = IMPORT_TYPES[type]
  const rows: RowResult[] = []
  const seenInFile = new Map<string, number>()

  rawRows.forEach((raw, index) => {
    const result = validateRow(type, index + 1, raw, mapping, lookups)

    // Duplicate detection on the natural key: within the file, and against the
    // database (§8.10). Only meaningful once the row's cells are otherwise sound.
    if (def.dedupeOn && result.status === "valid") {
      const key = dedupeKey(def.dedupeOn, result.values)
      if (key) {
        if (seenInFile.has(key)) {
          result.status = "error"
          for (const field of def.dedupeOn) {
            result.errors.push({ field, code: "duplicateInFile" })
          }
        } else if (lookups.existing.has(key)) {
          result.status = "error"
          for (const field of def.dedupeOn) {
            result.errors.push({ field, code: "duplicateInDatabase" })
          }
        } else {
          seenInFile.set(key, index)
        }
      }
    }

    rows.push(result)
  })

  const summary: ValidationSummary = {
    type,
    total: rows.length,
    valid: rows.filter((r) => r.status === "valid").length,
    errors: rows.filter((r) => r.status === "error").length,
    rows,
  }

  if (type === "shares") {
    summary.shareBalance = shareBalance(rows, lookups)
  }

  return summary
}

/**
 * §9 / DB trigger: a building's active shares must total exactly 100. Sum the
 * valid imported shares per building on top of what the building already holds,
 * and report every building that would not land on 100, the commit is blocked
 * for those, matching the deferred constraint the database enforces anyway.
 */
const shareBalance = (rows: RowResult[], lookups: Lookups): ShareBalanceIssue[] => {
  const byBuilding = new Map<string, number>()

  for (const row of rows) {
    if (row.status !== "valid") continue
    const buildingId = row.values.building_id as string | undefined
    const share = row.values.share_percent as number | undefined
    const ended = row.values.ended_at as string | undefined
    if (!buildingId || share === undefined || ended) continue // ended rows are inactive
    byBuilding.set(buildingId, (byBuilding.get(buildingId) ?? 0) + share)
  }

  const issues: ShareBalanceIssue[] = []
  for (const [buildingId, imported] of byBuilding) {
    const total = imported + (lookups.shareTotals.get(buildingId) ?? 0)
    if (Math.abs(total - 100) > SHARE_EPSILON) {
      issues.push({
        buildingRef: buildingId,
        buildingName: lookups.names.get(buildingId) ?? buildingId,
        total: Math.round(total * 1000) / 1000,
      })
    }
  }
  return issues
}
