import { z } from "zod"

/**
 * The building form's shape, shared by the client form and the server action
 * (§14 rule 5). Only columns a client may write are here, total_units and
 * vacant_units are trigger-maintained counters withheld from every write grant
 * (0006), so they never appear on a form. org_id is derived from the session in
 * the action, never taken from the client (§15).
 *
 * An empty text field arrives as "" and is stored as null: a blank governorate
 * is the absence of one, not the string "".
 */
const trimmedOptional = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .transform((value) => (value === "" ? null : value))
    .nullable()
    .optional()

/* A number field that may be left blank. "" → null; anything non-numeric is an
   error the field shows inline. */
const optionalNumber = (
  opts: { min?: number; max?: number; int?: boolean } = {}
) =>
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
        if (!Number.isFinite(n)) return false
        if (opts.int && !Number.isInteger(n)) return false
        if (opts.min != null && n < opts.min) return false
        if (opts.max != null && n > opts.max) return false
        return true
      },
      { message: "invalid" }
    )
    .transform((value) => (value == null ? null : Number(value)))

export const buildingSchema = z.object({
  name_en: z.string().trim().min(1).max(200),
  name_ar: trimmedOptional(200),
  address_en: trimmedOptional(500),
  address_ar: trimmedOptional(500),
  area: trimmedOptional(120),
  governorate: trimmedOptional(120),
  municipality_number: trimmedOptional(120),
  plot_number: trimmedOptional(120),
  year_built: optionalNumber({ min: 1800, max: 2200, int: true }),
  latitude: optionalNumber({ min: -90, max: 90 }),
  longitude: optionalNumber({ min: -180, max: 180 }),
  notes: trimmedOptional(4000),
})

export type BuildingInput = z.infer<typeof buildingSchema>

/** The subset written to the notes/municipality/plot columns, read back through
 * buildings_internal, written straight to the base table. Kept as one object so
 * the action can split base columns from internal ones without re-listing. */
export type BuildingFieldErrors = Partial<Record<keyof BuildingInput, string>>
