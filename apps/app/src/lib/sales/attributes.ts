/**
 * Each kind of property's own fields (0059: units.attributes, a JSON object).
 *
 * The columns every unit already has — bedrooms, bathrooms, area, floor,
 * furnished — stay columns. These are the facts that only some kinds carry: a
 * plot's zoning, a villa's pool, a farm's water source, a whole building's
 * floors and lifts. One table here drives the form, the server's validation,
 * the listing page and the public site, so a field added here appears in all
 * four. Client-safe: no server imports.
 */

export type AttributeKind = "int" | "num" | "bool" | "text" | "choice"

export type AttributeField = {
  key: string
  kind: AttributeKind
  /** For "choice": the allowed values (labels live in messages). */
  choices?: readonly string[]
  /** A unit shown after the figure: m², m, … (message key under sales.units). */
  unit?: "sqm" | "m"
}

const f = (key: string, kind: AttributeKind, extra: Partial<AttributeField> = {}): AttributeField => ({
  key,
  kind,
  ...extra,
})

export const ZONINGS = ["residential", "commercial", "agricultural", "industrial", "mixed"] as const
export const WATER_SOURCES = ["well", "falaj", "municipal", "none"] as const

export const ATTRIBUTE_FIELDS: Record<string, AttributeField[]> = {
  apartment: [f("view", "text"), f("parking_spaces", "int"), f("balcony", "bool"), f("maid_room", "bool")],
  villa: [
    f("plot_area_sqm", "num", { unit: "sqm" }),
    f("built_area_sqm", "num", { unit: "sqm" }),
    f("floors", "int"),
    f("parking_spaces", "int"),
    f("pool", "bool"),
    f("maid_room", "bool"),
  ],
  land: [
    f("plot_area_sqm", "num", { unit: "sqm" }),
    f("zoning", "choice", { choices: ZONINGS }),
    f("plot_number", "text"),
    f("street_width_m", "num", { unit: "m" }),
    f("corner", "bool"),
  ],
  shop: [f("frontage_m", "num", { unit: "m" }), f("mezzanine", "bool"), f("main_road", "bool")],
  office: [f("fitted", "bool"), f("parking_spaces", "int")],
  warehouse: [f("height_m", "num", { unit: "m" }), f("loading_bays", "int")],
  building: [
    f("floors", "int"),
    f("units_count", "int"),
    f("lifts", "int"),
    f("plot_area_sqm", "num", { unit: "sqm" }),
    f("built_area_sqm", "num", { unit: "sqm" }),
    f("annual_income_omr", "num"),
  ],
  farm: [
    f("plot_area_sqm", "num", { unit: "sqm" }),
    f("water_source", "choice", { choices: WATER_SOURCES }),
    f("palm_trees", "int"),
    f("house", "bool"),
    f("crops", "text"),
  ],
  room: [],
}

export const fieldsFor = (type: string | null | undefined): AttributeField[] =>
  ATTRIBUTE_FIELDS[type ?? ""] ?? []

export type AttributeValues = Record<string, string | number | boolean>

/**
 * Read a type's fields out of submitted form data (named attr_<key>), keeping
 * only the keys that type has and only values that parse. A blank is dropped
 * rather than stored as an empty string, so the JSON says only what is known.
 * Returns the invalid keys alongside, for the form to mark.
 */
export const readAttributes = (
  type: string,
  get: (name: string) => FormDataEntryValue | null
): { values: AttributeValues; invalid: string[] } => {
  const values: AttributeValues = {}
  const invalid: string[] = []
  for (const field of fieldsFor(type)) {
    const raw = get(`attr_${field.key}`)
    const text = typeof raw === "string" ? raw.trim() : ""
    if (field.kind === "bool") {
      if (text === "on" || text === "true") values[field.key] = true
      continue
    }
    if (text === "") continue
    if (field.kind === "int") {
      const n = Number(text)
      if (Number.isInteger(n) && n >= 0 && n <= 100000) values[field.key] = n
      else invalid.push(field.key)
    } else if (field.kind === "num") {
      const n = Number(text.replace(/[,\s]/g, ""))
      if (Number.isFinite(n) && n >= 0 && n <= 1e9) values[field.key] = n
      else invalid.push(field.key)
    } else if (field.kind === "choice") {
      if (field.choices?.includes(text)) values[field.key] = text
      else invalid.push(field.key)
    } else {
      values[field.key] = text.slice(0, 200)
    }
  }
  return { values, invalid }
}

/** The attributes worth printing for a type, in the table's order. */
export const presentAttributes = (
  type: string | null | undefined,
  attributes: Record<string, unknown> | null | undefined
): { field: AttributeField; value: string | number | boolean }[] =>
  fieldsFor(type)
    .map((field) => ({ field, value: (attributes ?? {})[field.key] }))
    .filter(
      (row): row is { field: AttributeField; value: string | number | boolean } =>
        row.value !== undefined && row.value !== null && row.value !== "" && row.value !== false
    )
