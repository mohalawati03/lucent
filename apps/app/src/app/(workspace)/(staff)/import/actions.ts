"use server"

import { getTranslations } from "next-intl/server"

import { getOrgContext, orgDisplayName, requireOrgContext } from "@/lib/org"
import { requireProductRole } from "@/lib/auth"
import { createServerSupabase } from "@/lib/supabase/server"
import { resolveLocale } from "@/i18n/locale"
import { formatDate } from "@/lib/format"
import { IMPORT_TYPES } from "@/lib/import/fields"
import { MAX_IMPORT_ROWS } from "@/lib/import/limits"
import { norm, validateImport, type Lookups } from "@/lib/import/validate"
import { buildTemplateBase64 } from "@/lib/import/template"
import type {
  CommitResult,
  FieldKind,
  ImportType,
  ValidationSummary,
} from "@/lib/import/types"
import { readWorkbook, type ParsedSheet } from "@/lib/xlsx/build"

/**
 * The import writer runs entirely under the caller's session, createServerSupabase,
 * never the service role (§14 rule 9). RLS decides what may be written, so a
 * staff member's import is rejected at the row level exactly where their UI would
 * hide the control. The service-role client is not imported into this file.
 */

type ParseResult =
  | { ok: true; sheet: ParsedSheet; truncated: boolean }
  | { ok: false; code: "empty" | "tooLarge" | "unreadable" }

export const parseUpload = async (formData: FormData): Promise<ParseResult> => {
  await requireProductRole("property", "staff")
  const file = formData.get("file")
  if (!(file instanceof File) || file.size === 0) return { ok: false, code: "empty" }
  // A spreadsheet of a few thousand rows is a few hundred KB; anything far past
  // that is not a property import.
  if (file.size > 15 * 1024 * 1024) return { ok: false, code: "tooLarge" }

  try {
    const sheet = readWorkbook(await file.arrayBuffer())
    if (sheet.headers.length === 0 || sheet.rows.length === 0) {
      return { ok: false, code: "empty" }
    }
    const truncated = sheet.rows.length > MAX_IMPORT_ROWS
    if (truncated) sheet.rows = sheet.rows.slice(0, MAX_IMPORT_ROWS)
    return { ok: true, sheet, truncated }
  } catch {
    return { ok: false, code: "unreadable" }
  }
}

/**
 * Bounded-concurrency map: run `fn` over `items`, at most `size` in flight. The
 * civil-ID dedupe below issues one definer call per distinct civil_id in the
 * batch, and a preview may carry up to MAX_IMPORT_ROWS of them; a pool keeps that
 * off both extremes of one-at-a-time and thousands-at-once.
 */
const mapPool = async <T, R>(
  items: T[],
  size: number,
  fn: (item: T) => Promise<R>
): Promise<R[]> => {
  const out: R[] = new Array(items.length)
  let next = 0
  const workers = Array.from({ length: Math.min(size, items.length) }, async () => {
    while (next < items.length) {
      const index = next++
      out[index] = await fn(items[index])
    }
  })
  await Promise.all(workers)
  return out
}

/**
 * The distinct, normalised civil_id values an owners/tenants import carries, so
 * the dedupe below asks the database only about the numbers actually present in
 * the file. Empty for every other type (which dedupe on other keys).
 */
const collectCivilIds = (
  type: ImportType,
  mapping: Record<string, string>,
  rows: Record<string, string>[]
): string[] => {
  if (type !== "owners" && type !== "tenants") return []
  const header = mapping["civil_id"]
  if (!header) return []
  const seen = new Set<string>()
  for (const row of rows) {
    const value = norm(row[header])
    if (value) seen.add(value)
  }
  return [...seen]
}

/** Fetch just what the validator needs: ref lookups, dedupe keys, share totals. */
const buildLookups = async (
  type: ImportType,
  civilIds: string[] = []
): Promise<Lookups> => {
  const supabase = await createServerSupabase()
  const def = IMPORT_TYPES[type]
  const refs: Lookups["refs"] = {
    building: new Map(),
    owner: new Map(),
    tenant: new Map(),
  }
  const names = new Map<string, string>()
  const existing = new Set<string>()
  const shareTotals = new Map<string, number>()

  const needs = (entity: "building" | "owner" | "tenant") =>
    def.fields.some((f) => f.kind === "ref" && f.ref?.entity === entity)

  const addRef = (
    map: Map<string, string | null>,
    key: string,
    id: string
  ) => {
    const k = norm(key)
    if (!k) return
    if (map.has(k) && map.get(k) !== id) map.set(k, null) // ambiguous match
    else if (!map.has(k)) map.set(k, id)
  }

  if (needs("building") || type === "shares") {
    const { data } = await supabase
      .from("buildings")
      .select("id, name_en, name_ar")
      .is("deleted_at", null)
    for (const b of data ?? []) {
      names.set(b.id, b.name_en)
      addRef(refs.building, b.name_en, b.id)
      if (b.name_ar) addRef(refs.building, b.name_ar, b.id)
    }
  }

  if (needs("owner")) {
    const { data } = await supabase
      .from("owners")
      .select("id, name_en, name_ar")
      .is("deleted_at", null)
    for (const o of data ?? []) {
      names.set(o.id, o.name_en)
      addRef(refs.owner, o.name_en, o.id)
      if (o.name_ar) addRef(refs.owner, o.name_ar, o.id)
    }
    // civil_id is manager-gated (owners_sensitive); a staff caller gets no rows
    // and simply matches owners by name, which is enough for onboarding.
    const { data: sensitive } = await supabase
      .from("owners_sensitive")
      .select("id, civil_id")
    for (const o of sensitive ?? []) {
      if (o.civil_id) addRef(refs.owner, o.civil_id, o.id)
    }
  }

  if (needs("tenant")) {
    const { data } = await supabase
      .from("tenants")
      .select("id, name_en, name_ar")
      .is("deleted_at", null)
    for (const t of data ?? []) {
      names.set(t.id, t.name_en)
      addRef(refs.tenant, t.name_en, t.id)
      if (t.name_ar) addRef(refs.tenant, t.name_ar, t.id)
    }
  }

  // Duplicate detection keys already in the database (§8.10). civil_id cannot be
  // read from owners_sensitive / tenants_sensitive here: those views are
  // manager-gated and return a STAFF caller, the very role that runs bulk
  // onboarding, zero rows, so the dedupe silently passed and committed the
  // duplicate. public.civil_id_in_use is a security-definer answer to "is this
  // civil_id already used by a non-deleted row of this kind in my org", callable
  // by staff, that never reveals whose record holds it (§15). It lives in public,
  // not app, so the Data API can reach it without app (the RLS-internal helper
  // schema) being exposed. We ask it only about the numbers this file carries, so
  // `existing` ends up holding exactly the imported civil_ids that collide.
  if ((type === "owners" || type === "tenants") && civilIds.length > 0) {
    const kind = type === "owners" ? "owner" : "tenant"
    const results = await mapPool(civilIds, 20, async (civilId) => {
      const { data, error } = await supabase
        .rpc("civil_id_in_use", { p_kind: kind, p_civil_id: civilId })
      // Do not swallow a failure: a silent pass here is the exact bug being
      // closed. Surface it so the import stops rather than committing blind.
      if (error) throw new Error(`civil_id_in_use failed: ${error.message}`)
      return { civilId, inUse: data === true }
    })
    for (const { civilId, inUse } of results) if (inUse) existing.add(civilId)
  }
  if (type === "units") {
    const { data } = await supabase
      .from("units")
      .select("building_id, unit_number")
      .is("deleted_at", null)
    for (const u of data ?? []) existing.add(`${norm(u.building_id)}|${norm(u.unit_number)}`)
  }
  if (type === "shares") {
    const { data } = await supabase
      .from("building_owners")
      .select("building_id, share_percent, ended_at")
      .is("ended_at", null)
    for (const s of data ?? []) {
      const current = shareTotals.get(s.building_id) ?? 0
      shareTotals.set(s.building_id, current + Number(s.share_percent))
    }
  }

  return { refs, names, existing, shareTotals }
}

const guardType = async (type: ImportType) => {
  const def = IMPORT_TYPES[type]
  if (!def.available) throw new Error("import type not available")
  return requireProductRole("property", def.minRole)
}

export const validateUpload = async (
  type: ImportType,
  mapping: Record<string, string>,
  rows: Record<string, string>[]
): Promise<ValidationSummary> => {
  await guardType(type)
  const capped = rows.slice(0, MAX_IMPORT_ROWS)
  const lookups = await buildLookups(type, collectCivilIds(type, mapping, capped))
  return validateImport(type, capped, mapping, lookups)
}

/**
 * Turn a validated row's coerced values into an insert payload. org_id is set
 * from the session, never the client (§15); a null value is omitted so a
 * not-null column with a default (unit type, status, started_at…) takes its
 * default rather than being handed an explicit null.
 */
const toInsertRow = (
  type: ImportType,
  values: Record<string, unknown>,
  orgId: string
): Record<string, unknown> => {
  const def = IMPORT_TYPES[type]
  const out: Record<string, unknown> = { org_id: orgId }
  for (const field of def.fields) {
    let column = field.key
    let value = values[field.key]
    if (field.kind === "ref") {
      column = `${field.ref!.entity}_id`
      value = values[column]
    } else if (field.kind === "money" && field.key.endsWith("_omr")) {
      column = `${field.key.slice(0, -4)}_baisa`
    }
    if (value !== null && value !== undefined) out[column] = value
  }
  return out
}

/** A row the client sends to commit, carrying its original sheet row number. */
export type CommitEntry = { row: number; cells: Record<string, string> }

/**
 * Commit one chunk of rows the office chose to import (the ones that passed
 * preview). It re-validates against the live database before inserting, so a
 * duplicate that appeared between preview and commit is still caught and only
 * genuinely valid rows are written. The client loops chunks and advances a
 * progress bar, keeping every request short (§13).
 */
export const commitChunk = async (
  type: ImportType,
  mapping: Record<string, string>,
  entries: CommitEntry[]
): Promise<CommitResult> => {
  const user = await guardType(type)
  const org = await getOrgContext()
  if (org?.isReadOnly) {
    return { inserted: 0, failed: entries.length, errors: entries.map((e) => ({ row: e.row, message: "readOnly" })) }
  }

  const def = IMPORT_TYPES[type]
  const cells = entries.map((e) => e.cells)
  const lookups = await buildLookups(type, collectCivilIds(type, mapping, cells))
  const summary = validateImport(type, cells, mapping, lookups)

  // Shares are committed as a set: the deferred sum-to-100 trigger fires at the
  // end of the insert, so a building whose shares would not total 100 must not
  // be written at all (§9).
  const blocked = new Set((summary.shareBalance ?? []).map((i) => i.buildingRef))

  const payload: Record<string, unknown>[] = []
  const payloadRows: number[] = []
  const errors: CommitResult["errors"] = []

  summary.rows.forEach((result, index) => {
    const sheetRow = entries[index]?.row ?? result.row
    if (result.status !== "valid") {
      errors.push({ row: sheetRow, message: "rowInvalid" })
      return
    }
    if (type === "shares" && blocked.has(result.values.building_id as string)) {
      errors.push({ row: sheetRow, message: "shareBalance" })
      return
    }
    payload.push(toInsertRow(type, result.values, user.orgId))
    payloadRows.push(sheetRow)
  })

  if (payload.length === 0) {
    return { inserted: 0, failed: entries.length, errors }
  }

  const supabase = await createServerSupabase()
  const { error } = await supabase.from(def.table).insert(payload)
  if (error) {
    console.error("[property:import]", type, error.message)
    // The whole chunk failed atomically; name the rows so the office can retry.
    for (const row of payloadRows) errors.push({ row, message: "commitFailed" })
    return { inserted: 0, failed: entries.length, errors }
  }

  return {
    inserted: payload.length,
    failed: entries.length - payload.length,
    errors,
  }
}

/** Build a downloadable .xlsx template for a type. Any signed-in staff may take one. */
export const downloadTemplate = async (type: ImportType): Promise<string> => {
  await requireProductRole("property", "staff")
  const def = IMPORT_TYPES[type]
  const [locale, org] = await Promise.all([resolveLocale(), requireOrgContext()])
  const t = await getTranslations({ locale, namespace: "property.import" })

  return buildTemplateBase64(type, locale, {
    templateSheet: t("template.templateSheet"),
    guideSheet: t("template.guideSheet"),
    guideColumn: t("template.guideColumn"),
    guideRequired: t("template.guideRequired"),
    guideFormat: t("template.guideFormat"),
    requiredMark: t("template.requiredMark"),
    yes: t("bool.yes"),
    title: t("template.title", { type: t(`types.${type}`) }),
    orgName: orgDisplayName(org, locale),
    poweredBy: t("template.poweredBy"),
    preparedLabel: t("template.prepared"),
    preparedValue: formatDate(new Date(), locale),
    headerOnlyNote: def.available ? undefined : t("template.headerOnly"),
    fieldLabel: (key: string) => t(`fields.${key}`),
    kindHint: (kind: FieldKind) => t(`kinds.${kind}`),
  })
}
