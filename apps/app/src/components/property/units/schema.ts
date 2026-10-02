import { z } from "zod"

/**
 * The unit form's shape, shared by the client form and the server action (§14
 * rule 5). market_rent is entered in OMR and converted to integer baisa by the
 * action with omrToBaisa (§7), it is never stored as the typed string. status
 * and building_id are constrained here; the trigger-maintained building counters
 * are not writable and never appear (0006). org_id comes from the session (§15).
 */

/** Spaces people live or trade in: what the bill and the occupancy count. */
export const spaceUnitTypes = [
  "apartment",
  "villa",
  "shop",
  "office",
  "warehouse",
  "room",
  "land",
  "building",
  "farm",
] as const

/** Income a building earns beyond its units (0055/0056): let with contracts and
 *  cheques like rent, but out of the unit count, occupancy and the bill. */
export const incomeUnitTypes = ["billboard", "parking", "antenna", "atm", "vending"] as const

export const unitTypes = [...spaceUnitTypes, ...incomeUnitTypes] as const

export const unitStatuses = [
  "vacant",
  "occupied",
  "reserved",
  "maintenance",
] as const

export type UnitType = (typeof unitTypes)[number]
export type UnitStatus = (typeof unitStatuses)[number]

const trimmedOptional = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .transform((value) => (value === "" ? null : value))
    .nullable()
    .optional()

const optionalInt = (opts: { min?: number; max?: number } = {}) =>
  z
    .string()
    .trim()
    .transform((value) => (value === "" ? null : value))
    .nullable()
    .optional()
    .refine(
      (value) => {
        if (value == null) return true
        const n = Number(value)
        return (
          Number.isInteger(n) &&
          (opts.min == null || n >= opts.min) &&
          (opts.max == null || n <= opts.max)
        )
      },
      { message: "invalid" }
    )
    .transform((value) => (value == null ? null : Number(value)))

const optionalDecimal = (opts: { min?: number } = {}) =>
  z
    .string()
    .trim()
    .transform((value) => (value === "" ? null : value))
    .nullable()
    .optional()
    .refine(
      (value) => {
        if (value == null) return true
        const n = Number(value)
        return Number.isFinite(n) && (opts.min == null || n >= opts.min)
      },
      { message: "invalid" }
    )
    .transform((value) => (value == null ? null : Number(value)))

export const unitSchema = z.object({
  building_id: z.string().uuid(),
  unit_number: z.string().trim().min(1).max(40),
  floor: optionalInt({ min: -20, max: 300 }),
  type: z.enum(unitTypes),
  bedrooms: optionalInt({ min: 0, max: 50 }),
  bathrooms: optionalInt({ min: 0, max: 50 }),
  area_sqm: optionalDecimal({ min: 0 }),
  furnished: z
    .union([z.literal("on"), z.literal("true"), z.literal("false"), z.literal("")])
    .optional()
    .transform((value) => value === "on" || value === "true"),
  status: z.enum(unitStatuses),
  /* Entered in OMR. The action rejects a non-number with omrToBaisa; here it is
     only shape-checked, so a blank reads as 0 (the column default). */
  market_rent_omr: z
    .string()
    .trim()
    .transform((value) => (value === "" ? "0" : value))
    .refine((value) => {
      const cleaned = value.replace(/[,\s]/g, "")
      const n = Number(cleaned)
      return Number.isFinite(n) && n >= 0
    }, { message: "invalid" }),
  electricity_account: trimmedOptional(120),
  water_account: trimmedOptional(120),
  // A municipality permit (a billboard's, an antenna's): Lucent alerts at 60
  // and 30 days before it expires (0056).
  permit_number: trimmedOptional(60),
  permit_expiry_date: z
    .string()
    .trim()
    .transform((value) => (value === "" ? null : value))
    .nullable()
    .optional()
    .refine((value) => value == null || /^\d{4}-\d{2}-\d{2}$/.test(value), { message: "invalid" }),
  notes: trimmedOptional(4000),
})

export type UnitInput = z.infer<typeof unitSchema>
export type UnitFieldErrors = Partial<Record<keyof UnitInput, string>>
