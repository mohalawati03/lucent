/**
 * Shared vocabulary for the Excel/CSV import (§8.10). The same field definitions
 * drive four things so they can never drift apart: the downloadable template,
 * the auto-mapping suggestions, the client preview, and the server validator
 * that actually decides what gets written. Values are validated on both sides
 * (§14 rule 5), the client parse is for the mapping UX, the server re-runs
 * every check before a single row is committed.
 */

export type ImportType =
  | "buildings"
  | "units"
  | "owners"
  | "shares"
  | "tenants"
  | "contracts"
  | "cheques"

/** How a cell is coerced and checked. */
export type FieldKind =
  | "text"
  | "int"
  | "money" // typed in OMR, stored as baisa
  | "percent" // numeric 0-100
  | "date" // yyyy-mm-dd
  | "bool"
  | "enum"
  | "ref" // a name/id that resolves to another row's id on the server

export type FieldDef = {
  /** Canonical key, the column name we write, or a logical ref like building_ref. */
  key: string
  kind: FieldKind
  required?: boolean
  /** Lowercased header strings we recognise when auto-mapping the office's file. */
  aliases: string[]
  /** Allowed tokens for an enum field (canonical, lowercase). */
  enumValues?: string[]
  maxLength?: number
  min?: number
  max?: number
  /** For a ref: which entity it points at and which columns it may match on. */
  ref?: { entity: "building" | "owner" | "tenant"; on: string[] }
}

export type ImportTypeDef = {
  type: ImportType
  /** The table the committer writes to. */
  table: string
  /** Steps 3-4 ship these; their templates are header-only for now (§8.10). */
  available: boolean
  /** Sharing/ownership editing is manager+ only (§9). */
  minRole: "staff" | "manager"
  fields: FieldDef[]
  /** Fields a duplicate is detected on, within the file and against the DB. */
  dedupeOn?: string[]
}

/** One cell-level problem, addressed to a field so the preview can point at it. */
export type FieldError = {
  field: string
  code: string
  /** Extra values for the message, e.g. { max: 200 }. */
  params?: Record<string, string | number>
}

/** The outcome of validating one input row. */
export type RowResult = {
  /** 1-based row number in the uploaded sheet, for the preview and error export. */
  row: number
  status: "valid" | "error"
  /** Coerced, typed values keyed by canonical field (refs already resolved). */
  values: Record<string, unknown>
  /** Human-readable resolved refs for the preview, e.g. building name. */
  display: Record<string, string>
  errors: FieldError[]
}

export type ValidationSummary = {
  type: ImportType
  total: number
  valid: number
  errors: number
  rows: RowResult[]
  /** Ownership-share commit gate: buildings whose active shares do not sum to
   *  100 once this import is applied (§9, mirrors the DB constraint trigger). */
  shareBalance?: ShareBalanceIssue[]
}

export type ShareBalanceIssue = {
  buildingRef: string
  buildingName: string
  /** Percent the building's active shares would total after the import. */
  total: number
}

export type CommitResult = {
  inserted: number
  failed: number
  /** Rows that passed preview but failed at insert (a race, or a DB constraint). */
  errors: { row: number; message: string }[]
}
