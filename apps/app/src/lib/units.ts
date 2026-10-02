/**
 * What kind of thing a unit is, beyond its label (0055, 0056).
 *
 * INCOME SOURCES — a billboard, a parking space let on its own, a telecom
 * antenna, an ATM or vending space — are let with contracts and post-dated
 * cheques exactly like rent, but they are not homes or shops: the database
 * keeps them out of the building's unit count, the occupancy figures, the
 * vacancy queue and the monthly bill (app.is_income_source). This list is that
 * function's mirror; keep the two the same.
 *
 * COMMERCIAL units are the ones whose lease carries commercial terms: the
 * municipality licence, the permitted activity, signage and a fit-out.
 */

export const INCOME_SOURCE_TYPES = ["billboard", "parking", "antenna", "atm", "vending"] as const

export type IncomeSourceType = (typeof INCOME_SOURCE_TYPES)[number]

export const isIncomeSource = (type: string | null | undefined): boolean =>
  (INCOME_SOURCE_TYPES as readonly string[]).includes(type ?? "")

const COMMERCIAL_TYPES = new Set(["shop", "office", "warehouse", "building"])

export const isCommercialUnitType = (type: string | null | undefined): boolean =>
  COMMERCIAL_TYPES.has(type ?? "")
