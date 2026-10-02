import type { FieldDef } from "./types"

/**
 * Cell coercion for the import. Pure and DB-free: it turns one spreadsheet cell
 * into a typed value or an error code, so the same rules run in the client
 * preview and in the server committer. Ref resolution and duplicate detection
 * need the database and live in the server action instead.
 */

/**
 * OMR text ("250", "1,250.750") → integer baisa, rounded at the third decimal
 * so no float error reaches the ledger (§7). Kept here rather than in the shared
 * money formatter, which only ever formats OUT, never parses in.
 */
export const omrToBaisa = (input: unknown): number | null => {
  const text = String(input ?? "").trim().replace(/,/g, "")
  if (text === "") return null
  const amount = Number(text)
  if (!Number.isFinite(amount) || amount < 0) return null
  // A rent or deposit in baisa is far below 2^53, so a JS number is exact and
  // survives JSON transport to the preview and back; bigint would not.
  return Math.round(amount * 1000)
}

export type CellResult = { value: unknown; error?: string; display?: string }

const asText = (raw: unknown): string =>
  raw === null || raw === undefined ? "" : String(raw).trim()

const TRUE_WORDS = new Set(["true", "yes", "y", "1", "furnished", "نعم", "صحيح", "مفروش"])
const FALSE_WORDS = new Set(["false", "no", "n", "0", "unfurnished", "لا", "خطأ", "غير مفروش", ""])

/** Arabic words the office may type for the unit enums, mapped to the token. */
const ENUM_SYNONYMS: Record<string, string> = {
  شقة: "apartment",
  فيلا: "villa",
  محل: "shop",
  مكتب: "office",
  مستودع: "warehouse",
  غرفة: "room",
  أرض: "land",
  "مبنى كامل": "building",
  مبنى: "building",
  عمارة: "building",
  مزرعة: "farm",
  "لوحة إعلانية": "billboard",
  لوحة: "billboard",
  "موقف سيارة": "parking",
  موقف: "parking",
  "برج اتصالات": "antenna",
  هوائي: "antenna",
  "صراف آلي": "atm",
  صراف: "atm",
  "مساحة بيع آلي": "vending",
  كشك: "vending",
  شاغرة: "vacant",
  شاغر: "vacant",
  مؤجرة: "occupied",
  مشغولة: "occupied",
  محجوزة: "reserved",
  صيانة: "maintenance",
}

const parseDateIso = (raw: unknown): string | null => {
  const text = asText(raw)
  if (text === "") return null
  // Excel serial date (days since 1899-12-30) arrives as a bare number.
  if (/^\d{1,6}(\.\d+)?$/.test(text)) {
    const serial = Number(text)
    if (serial > 59 && serial < 100000) {
      const ms = Math.round((serial - 25569) * 86_400_000)
      const d = new Date(ms)
      if (!Number.isNaN(d.getTime())) return d.toISOString().slice(0, 10)
    }
  }
  const normalised = text.replace(/[/.]/g, "-")
  const d = new Date(normalised)
  if (Number.isNaN(d.getTime())) return null
  return d.toISOString().slice(0, 10)
}

export const coerceCell = (field: FieldDef, raw: unknown): CellResult => {
  const text = asText(raw)
  const empty = text === ""

  if (field.required && empty) return { value: null, error: "required" }
  if (empty && field.kind !== "bool") return { value: null }

  switch (field.kind) {
    case "text":
    case "ref": {
      if (field.maxLength && text.length > field.maxLength) {
        return { value: text, error: "tooLong" }
      }
      return { value: text, display: text }
    }
    case "int": {
      const n = Number(text.replace(/,/g, ""))
      if (!Number.isInteger(n)) return { value: text, error: "notInteger" }
      if (field.min !== undefined && n < field.min) return { value: n, error: "belowMin" }
      if (field.max !== undefined && n > field.max) return { value: n, error: "aboveMax" }
      return { value: n, display: String(n) }
    }
    case "percent": {
      const n = Number(text.replace(/[%,]/g, "").trim())
      if (!Number.isFinite(n)) return { value: text, error: "notNumber" }
      if (n < (field.min ?? 0) || n > (field.max ?? 100)) {
        return { value: n, error: "percentRange" }
      }
      return { value: n, display: `${n}%` }
    }
    case "money": {
      // area_sqm reuses this parser but is not money; both are "a decimal that
      // must be >= 0". Money fields carry the _omr suffix and convert to baisa.
      if (field.key.endsWith("_omr")) {
        const baisa = omrToBaisa(text)
        if (baisa === null) return { value: text, error: "notNumber" }
        return { value: baisa, display: text }
      }
      const n = Number(text.replace(/,/g, ""))
      if (!Number.isFinite(n) || n < 0) return { value: text, error: "notNumber" }
      return { value: n, display: String(n) }
    }
    case "date": {
      const iso = parseDateIso(text)
      if (iso === null) return { value: text, error: "notDate" }
      return { value: iso, display: iso }
    }
    case "bool": {
      const lower = text.toLowerCase()
      if (TRUE_WORDS.has(lower)) return { value: true, display: "yes" }
      if (FALSE_WORDS.has(lower)) return { value: false, display: "no" }
      return { value: text, error: "notBool" }
    }
    case "enum": {
      const lower = text.toLowerCase()
      const token = ENUM_SYNONYMS[text] ?? lower
      if (field.enumValues?.includes(token)) return { value: token, display: token }
      return { value: text, error: "badEnum" }
    }
    default:
      return { value: text }
  }
}
