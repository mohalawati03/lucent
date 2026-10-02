import type { ImportType, ImportTypeDef } from "./types"

/**
 * The unit_type and unit_status enums from 0003, as the import accepts them.
 * Cells carry the canonical English token; the template lists the allowed set
 * and normalize.ts also accepts the Arabic word for each (§5).
 */
export const UNIT_TYPES = [
  "apartment",
  "villa",
  "shop",
  "office",
  "warehouse",
  "room",
  "land",
  "building",
  "farm",
  "billboard",
  "parking",
  "antenna",
  "atm",
  "vending",
] as const

export const UNIT_STATUSES = [
  "vacant",
  "occupied",
  "reserved",
  "maintenance",
] as const

/**
 * Field labels are user-facing and read from messages under
 * `property.import.fields.<key>` in both languages. A key is reused across types
 * (name_en, phone, notes…), so the label dictionary stays small and every type
 * that carries a field shows the same words for it.
 */
export const IMPORT_TYPES: Record<ImportType, ImportTypeDef> = {
  owners: {
    type: "owners",
    table: "owners",
    available: true,
    minRole: "staff",
    dedupeOn: ["civil_id"],
    fields: [
      { key: "name_en", kind: "text", required: true, maxLength: 200, aliases: ["name_en", "name", "english name", "owner", "owner name", "الاسم", "اسم المالك"] },
      { key: "name_ar", kind: "text", maxLength: 200, aliases: ["name_ar", "arabic name", "الاسم بالعربية", "الاسم العربي"] },
      { key: "phone", kind: "text", maxLength: 40, aliases: ["phone", "mobile", "telephone", "هاتف", "جوال", "رقم الهاتف"] },
      { key: "email", kind: "text", maxLength: 200, aliases: ["email", "e-mail", "البريد", "البريد الإلكتروني"] },
      { key: "civil_id", kind: "text", maxLength: 40, aliases: ["civil_id", "civil id", "id", "الرقم المدني", "البطاقة المدنية"] },
      { key: "cr_number", kind: "text", maxLength: 40, aliases: ["cr_number", "cr", "cr number", "commercial registration", "السجل التجاري"] },
      { key: "nationality", kind: "text", maxLength: 80, aliases: ["nationality", "الجنسية"] },
      { key: "bank_name", kind: "text", maxLength: 120, aliases: ["bank_name", "bank", "اسم البنك", "البنك"] },
      { key: "bank_account", kind: "text", maxLength: 60, aliases: ["bank_account", "account", "account number", "رقم الحساب"] },
      { key: "iban", kind: "text", maxLength: 60, aliases: ["iban", "الآيبان", "رقم الآيبان"] },
      { key: "management_fee_percent", kind: "percent", min: 0, max: 100, aliases: ["management_fee_percent", "management fee", "fee", "نسبة الإدارة", "رسوم الإدارة"] },
      { key: "notes", kind: "text", maxLength: 2000, aliases: ["notes", "note", "ملاحظات"] },
    ],
  },
  tenants: {
    type: "tenants",
    table: "tenants",
    available: true,
    minRole: "staff",
    dedupeOn: ["civil_id"],
    fields: [
      { key: "name_en", kind: "text", required: true, maxLength: 200, aliases: ["name_en", "name", "english name", "tenant", "tenant name", "الاسم", "اسم المستأجر"] },
      { key: "name_ar", kind: "text", maxLength: 200, aliases: ["name_ar", "arabic name", "الاسم بالعربية"] },
      { key: "phone", kind: "text", maxLength: 40, aliases: ["phone", "mobile", "هاتف", "جوال", "رقم الهاتف"] },
      { key: "email", kind: "text", maxLength: 200, aliases: ["email", "e-mail", "البريد الإلكتروني"] },
      { key: "civil_id", kind: "text", maxLength: 40, aliases: ["civil_id", "civil id", "id", "الرقم المدني"] },
      { key: "passport_number", kind: "text", maxLength: 40, aliases: ["passport_number", "passport", "رقم الجواز", "جواز السفر"] },
      { key: "nationality", kind: "text", maxLength: 80, aliases: ["nationality", "الجنسية"] },
      { key: "employer", kind: "text", maxLength: 200, aliases: ["employer", "company", "جهة العمل", "صاحب العمل"] },
      { key: "employer_phone", kind: "text", maxLength: 40, aliases: ["employer_phone", "employer phone", "هاتف العمل"] },
      { key: "emergency_contact_name", kind: "text", maxLength: 200, aliases: ["emergency_contact_name", "emergency contact", "جهة الطوارئ", "اسم جهة الاتصال للطوارئ"] },
      { key: "emergency_contact_phone", kind: "text", maxLength: 40, aliases: ["emergency_contact_phone", "emergency phone", "هاتف الطوارئ"] },
      { key: "notes", kind: "text", maxLength: 2000, aliases: ["notes", "note", "ملاحظات"] },
    ],
  },
  buildings: {
    type: "buildings",
    table: "buildings",
    available: true,
    minRole: "staff",
    fields: [
      { key: "name_en", kind: "text", required: true, maxLength: 200, aliases: ["name_en", "name", "english name", "building", "building name", "الاسم", "اسم المبنى"] },
      { key: "name_ar", kind: "text", maxLength: 200, aliases: ["name_ar", "arabic name", "الاسم بالعربية", "اسم المبنى بالعربية"] },
      { key: "address_en", kind: "text", maxLength: 300, aliases: ["address_en", "address", "العنوان"] },
      { key: "address_ar", kind: "text", maxLength: 300, aliases: ["address_ar", "arabic address", "العنوان بالعربية"] },
      { key: "area", kind: "text", maxLength: 120, aliases: ["area", "district", "المنطقة", "الحي"] },
      { key: "governorate", kind: "text", maxLength: 120, aliases: ["governorate", "المحافظة"] },
      { key: "municipality_number", kind: "text", maxLength: 80, aliases: ["municipality_number", "municipality", "رقم البلدية"] },
      { key: "plot_number", kind: "text", maxLength: 80, aliases: ["plot_number", "plot", "رقم القطعة"] },
      { key: "latitude", kind: "text", aliases: ["latitude", "lat", "خط العرض"] },
      { key: "longitude", kind: "text", aliases: ["longitude", "lng", "long", "خط الطول"] },
      { key: "year_built", kind: "int", min: 1800, max: 2200, aliases: ["year_built", "year", "سنة البناء"] },
      { key: "notes", kind: "text", maxLength: 2000, aliases: ["notes", "note", "ملاحظات"] },
    ],
  },
  units: {
    type: "units",
    table: "units",
    available: true,
    minRole: "staff",
    dedupeOn: ["building_ref", "unit_number"],
    fields: [
      { key: "building_ref", kind: "ref", required: true, aliases: ["building_ref", "building", "building name", "المبنى", "اسم المبنى"], ref: { entity: "building", on: ["name_en", "name_ar"] } },
      { key: "unit_number", kind: "text", required: true, maxLength: 40, aliases: ["unit_number", "unit", "unit no", "flat", "flat number", "رقم الوحدة", "الشقة"] },
      { key: "floor", kind: "int", min: -10, max: 200, aliases: ["floor", "الطابق", "الدور"] },
      { key: "type", kind: "enum", enumValues: [...UNIT_TYPES], aliases: ["type", "unit type", "النوع", "نوع الوحدة"] },
      { key: "bedrooms", kind: "int", min: 0, max: 50, aliases: ["bedrooms", "beds", "غرف النوم", "الغرف"] },
      { key: "bathrooms", kind: "int", min: 0, max: 50, aliases: ["bathrooms", "baths", "الحمامات", "دورات المياه"] },
      { key: "area_sqm", kind: "money", aliases: ["area_sqm", "area", "size", "المساحة", "المساحة بالمتر"] },
      { key: "furnished", kind: "bool", aliases: ["furnished", "مفروش"] },
      { key: "status", kind: "enum", enumValues: [...UNIT_STATUSES], aliases: ["status", "الحالة"] },
      { key: "market_rent_omr", kind: "money", aliases: ["market_rent_omr", "market rent", "rent", "asking rent", "الإيجار", "إيجار السوق"] },
      { key: "electricity_account", kind: "text", maxLength: 80, aliases: ["electricity_account", "electricity", "حساب الكهرباء", "الكهرباء"] },
      { key: "water_account", kind: "text", maxLength: 80, aliases: ["water_account", "water", "حساب المياه", "المياه"] },
      { key: "vacant_since", kind: "date", aliases: ["vacant_since", "vacant since", "شاغرة منذ"] },
      { key: "notes", kind: "text", maxLength: 2000, aliases: ["notes", "note", "ملاحظات"] },
    ],
  },
  shares: {
    type: "shares",
    table: "building_owners",
    available: true,
    minRole: "manager",
    fields: [
      { key: "building_ref", kind: "ref", required: true, aliases: ["building_ref", "building", "building name", "المبنى", "اسم المبنى"], ref: { entity: "building", on: ["name_en", "name_ar"] } },
      { key: "owner_ref", kind: "ref", required: true, aliases: ["owner_ref", "owner", "owner name", "landlord", "المالك", "اسم المالك"], ref: { entity: "owner", on: ["name_en", "name_ar", "civil_id"] } },
      { key: "share_percent", kind: "percent", required: true, min: 0, max: 100, aliases: ["share_percent", "share", "percent", "percentage", "النسبة", "الحصة", "نسبة الملكية"] },
      { key: "is_primary", kind: "bool", aliases: ["is_primary", "primary", "primary owner", "المالك الرئيسي", "رئيسي"] },
      { key: "started_at", kind: "date", aliases: ["started_at", "start", "start date", "from", "تاريخ البدء", "من تاريخ"] },
      { key: "ended_at", kind: "date", aliases: ["ended_at", "end", "end date", "to", "تاريخ الانتهاء", "إلى تاريخ"] },
      { key: "notes", kind: "text", maxLength: 2000, aliases: ["notes", "note", "ملاحظات"] },
    ],
  },
  // Steps 3-4 own these modules; the template is header-only so the office can
  // start collecting the data, but there is no validator or committer yet.
  contracts: {
    type: "contracts",
    table: "contracts",
    available: false,
    minRole: "staff",
    fields: [
      { key: "building_ref", kind: "ref", aliases: [], ref: { entity: "building", on: ["name_en"] } },
      { key: "unit_number", kind: "text", aliases: [] },
      { key: "tenant_ref", kind: "ref", aliases: [], ref: { entity: "tenant", on: ["name_en", "civil_id"] } },
      { key: "contract_number", kind: "text", aliases: [] },
      { key: "start_date", kind: "date", aliases: [] },
      { key: "end_date", kind: "date", aliases: [] },
      { key: "rent_omr", kind: "money", aliases: [] },
      { key: "payment_frequency", kind: "enum", enumValues: ["monthly", "quarterly", "semi_annual", "annual"], aliases: [] },
      { key: "deposit_omr", kind: "money", aliases: [] },
      { key: "municipality_attested", kind: "bool", aliases: [] },
      { key: "attestation_number", kind: "text", aliases: [] },
      { key: "notes", kind: "text", aliases: [] },
    ],
  },
  cheques: {
    type: "cheques",
    table: "cheques",
    available: false,
    minRole: "staff",
    fields: [
      { key: "contract_number", kind: "text", aliases: [] },
      { key: "cheque_number", kind: "text", aliases: [] },
      { key: "bank_name", kind: "text", aliases: [] },
      { key: "account_name", kind: "text", aliases: [] },
      { key: "amount_omr", kind: "money", aliases: [] },
      { key: "due_date", kind: "date", aliases: [] },
      { key: "status", kind: "enum", enumValues: ["pending", "deposited", "cleared", "bounced", "replaced", "returned", "cancelled"], aliases: [] },
      { key: "notes", kind: "text", aliases: [] },
    ],
  },
}

/** The types a user of this role may actually import, in display order. */
export const importableTypes = (role: "owner" | "manager" | "staff"): ImportType[] => {
  const rank = { owner: 3, manager: 2, staff: 1 }
  return (Object.values(IMPORT_TYPES) as ImportTypeDef[])
    .filter((def) => def.available && rank[role] >= rank[def.minRole === "manager" ? "manager" : "staff"])
    .map((def) => def.type)
}

/** Suggest a mapping from the office's headers onto our fields by alias match. */
export const suggestMapping = (
  type: ImportType,
  headers: string[]
): Record<string, string> => {
  const def = IMPORT_TYPES[type]
  const mapping: Record<string, string> = {}
  const used = new Set<string>()
  const norm = (value: string) => value.trim().toLowerCase().replace(/\s+/g, " ")

  for (const field of def.fields) {
    const aliasSet = new Set([field.key, ...field.aliases].map(norm))
    const match = headers.find((h) => !used.has(h) && aliasSet.has(norm(h)))
    if (match) {
      mapping[field.key] = match
      used.add(match)
    }
  }
  return mapping
}
