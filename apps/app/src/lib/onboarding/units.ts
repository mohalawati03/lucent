import type { Locale } from "@/i18n/config"

/**
 * The unit generator behind §8.14 step 8, the highest-value screen in the
 * wizard: he says how many floors, how many units per floor, and a numbering
 * style, and the office's whole unit list is generated rather than typed. Pure
 * and side-effect-free so the server action can insert what it returns and a
 * test can check the shape without a database.
 *
 * The seed (packages/db) carried the SHAPE of this loop but seed-only; this is
 * the app's own generator, the one the wizard and any later "add a floor of
 * units" action share.
 */

/** "floor" numbers as 101, 102 (floor in the hundreds); "sequential" as 1, 2, 3. */
export type NumberingStyle = "floor" | "sequential"

export type GeneratedUnit = {
  unitNumber: string
  /** smallint on units.floor; 1-based, matching the wizard's "how many floors". */
  floor: number
}

/** The hard ceilings the wizard's steppers clamp to, asserted again here so a
 *  crafted request cannot ask the generator for a hundred thousand units. */
export const MAX_FLOORS = 50
export const MAX_UNITS_PER_FLOOR = 40

export type GenerateUnitsInput = {
  floors: number
  unitsPerFloor: number
  style: NumberingStyle
}

/**
 * floor style: floor 1 unit 1 is 101, so `floor * 100 + unit`. Units per floor
 * is capped below 100 so the two never collide (floor 1 stops at 199, floor 2
 * starts at 201). sequential style: a single run 1..N across every floor.
 */
export const generateUnits = ({
  floors,
  unitsPerFloor,
  style,
}: GenerateUnitsInput): GeneratedUnit[] => {
  const floorCount = clampInt(floors, 1, MAX_FLOORS)
  const perFloor = clampInt(unitsPerFloor, 1, MAX_UNITS_PER_FLOOR)

  const units: GeneratedUnit[] = []
  let running = 0

  for (let floor = 1; floor <= floorCount; floor += 1) {
    for (let unit = 1; unit <= perFloor; unit += 1) {
      running += 1
      const unitNumber =
        style === "floor" ? String(floor * 100 + unit) : String(running)
      units.push({ unitNumber, floor })
    }
  }

  return units
}

const clampInt = (value: number, min: number, max: number): number => {
  if (!Number.isFinite(value)) return min
  return Math.min(max, Math.max(min, Math.floor(value)))
}

/**
 * "101, 102, 103, 104, 201, 202..." compressed to "101-104, 201-204, ...", the
 * confirmation line §8.14 asks for ("We created 24 units: 101–104, 201–204…").
 * Consecutive numbers collapse into a range; a lone number stays itself. A
 * hyphen, never an em dash (house rule); Western digits in both languages, so
 * the numerals are formatted through the same latn locale money and dates use.
 *
 * `maxRanges` keeps the line from running off the screen on a tall building: it
 * shows the first few ranges and lets the caller print "and N more" after.
 */
export const summariseUnitNumbers = (
  numbers: string[],
  locale: Locale,
  maxRanges = 6
): { text: string; hiddenRanges: number } => {
  const ranges = compressRanges(numbers)
  const shown = ranges.slice(0, maxRanges)
  const format = (value: number) =>
    new Intl.NumberFormat(locale === "ar" ? "ar-OM-u-nu-latn" : "en-OM", {
      useGrouping: false,
    }).format(value)

  const text = shown
    .map((range) =>
      range.start === range.end
        ? format(range.start)
        : `${format(range.start)}-${format(range.end)}`
    )
    .join(locale === "ar" ? "، " : ", ")

  return { text, hiddenRanges: Math.max(0, ranges.length - shown.length) }
}

type Range = { start: number; end: number }

/** Runs of consecutive integers, in the order the numbers arrive. Non-numeric
 *  entries (there are none from the generator, but a caller may pass real unit
 *  numbers) each stand alone rather than crashing the compression. */
const compressRanges = (numbers: string[]): Range[] => {
  const ranges: Range[] = []

  for (const raw of numbers) {
    const n = Number(raw)
    if (!Number.isInteger(n)) continue

    const last = ranges[ranges.length - 1]
    if (last && n === last.end + 1) {
      last.end = n
    } else {
      ranges.push({ start: n, end: n })
    }
  }

  return ranges
}
