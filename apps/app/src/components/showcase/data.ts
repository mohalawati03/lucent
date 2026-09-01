import type { Locale } from "@/i18n/config"

/**
 * The showcase's demo data.
 *
 * It is deliberately REAL Omani property data rather than "Lorem ipsum" or
 * "Item 1": alignment problems only show up when the figures have different
 * digit counts, when a building name is long enough to wrap, and when an Arabic
 * tenant name sits in the same column as a Latin one. Every table on this page
 * therefore reads the rows below.
 *
 * Names carry BOTH scripts where an office would hold both, and one script only
 * where it would not — an Omani tenant's name is typed once, from the ID card,
 * so it stays Arabic in the English view too, which is exactly the bidi case
 * the redesign has to survive. Money is baisa (§7), formatted only at the edge.
 */

type Bilingual = { en: string; ar: string }

/** Picks the reader's script, falling back to whichever one exists. */
export const pick = (value: Bilingual | string, locale: Locale): string =>
  typeof value === "string" ? value : (locale === "ar" ? value.ar : value.en)

export const buildings: Bilingual[] = [
  { en: "Al Manara Tower", ar: "برج المنارة" },
  { en: "Muscat Grand Residences", ar: "مساكن مسقط الكبرى" },
  { en: "Qurum Heights", ar: "مرتفعات القرم" },
  { en: "Al Khuwair Plaza", ar: "بلازا الخوير" },
  { en: "Shatti Villas", ar: "فلل الشاطئ" },
  { en: "Bawshar Gardens", ar: "حدائق بوشر" },
  { en: "Al Ghubra Residency", ar: "سكن الغبرة" },
  { en: "Azaiba Business Court", ar: "مجمع العذيبة التجاري" },
  { en: "Seeb Central", ar: "السيب المركزي" },
  { en: "Mawaleh Souq Block", ar: "مبنى سوق الموالح" },
  { en: "Ansab Heights", ar: "مرتفعات أنسب" },
  { en: "Darsait Court", ar: "مجمع دارسيت" },
]

export type ChequeRow = {
  id: string
  /** ISO, so the DatePicker demo and the table speak the same language. */
  due: string
  number: string
  /** A string stays a string in both scripts; a pair follows the reader. */
  tenant: Bilingual | string
  building: Bilingual
  unit: string
  baisa: number
  status: "cleared" | "pending" | "overdue" | "bounced"
}

export const cheques: ChequeRow[] = [
  {
    id: "chq-100482",
    due: "2026-08-05",
    number: "100482",
    tenant: { en: "Salim Al Habsi", ar: "سالم الحبسي" },
    building: buildings[0],
    unit: "402",
    baisa: 1_250_000,
    status: "cleared",
  },
  {
    id: "chq-100483",
    due: "2026-08-12",
    number: "100483",
    // An Indian accountant's name is not transliterated into Arabic by an
    // Omani office, so it stays Latin in both views.
    tenant: "Priya Raghavan",
    building: buildings[1],
    unit: "118",
    baisa: 375_500,
    status: "pending",
  },
  {
    id: "chq-100484",
    due: "2026-08-20",
    number: "100484",
    // Arabic in the English view too: the office typed it once, from the ID.
    tenant: "محمد بن سعيد البلوشي",
    building: buildings[2],
    unit: "7B",
    baisa: 12_400_000,
    status: "overdue",
  },
  {
    id: "chq-100485",
    due: "2026-09-01",
    number: "100485",
    tenant: { en: "Al Bahja Trading LLC", ar: "شركة البهجة للتجارة" },
    building: buildings[3],
    unit: "G2",
    baisa: 850_000,
    status: "bounced",
  },
  {
    id: "chq-100486",
    due: "2026-09-05",
    number: "100486",
    tenant: "فاطمة الزدجالية",
    building: buildings[4],
    unit: "V3",
    baisa: 2_075_250,
    status: "pending",
  },
]

export type RentRollRow = {
  building: Bilingual
  units: number
  occupied: number
  rentBaisa: number
  collectedBaisa: number
  outstandingBaisa: number
}

export const rentRoll: RentRollRow[] = [
  {
    building: buildings[0],
    units: 24,
    occupied: 21,
    rentBaisa: 18_450_000,
    collectedBaisa: 17_200_000,
    outstandingBaisa: 1_250_000,
  },
  {
    building: buildings[1],
    units: 12,
    occupied: 12,
    rentBaisa: 9_375_500,
    collectedBaisa: 9_375_500,
    outstandingBaisa: 0,
  },
  {
    building: buildings[2],
    units: 8,
    occupied: 5,
    rentBaisa: 12_400_000,
    collectedBaisa: 0,
    outstandingBaisa: 12_400_000,
  },
  {
    building: buildings[3],
    units: 36,
    occupied: 30,
    rentBaisa: 27_850_000,
    collectedBaisa: 27_000_000,
    outstandingBaisa: 850_000,
  },
]

export const rentRollTotals = rentRoll.reduce(
  (acc, row) => ({
    units: acc.units + row.units,
    occupied: acc.occupied + row.occupied,
    rentBaisa: acc.rentBaisa + row.rentBaisa,
    collectedBaisa: acc.collectedBaisa + row.collectedBaisa,
    outstandingBaisa: acc.outstandingBaisa + row.outstandingBaisa,
  }),
  { units: 0, occupied: 0, rentBaisa: 0, collectedBaisa: 0, outstandingBaisa: 0 }
)

/**
 * The figures the tabular-numerals demo compares. Same column, wildly different
 * digit widths — which is the only way to SEE that `numeric` is doing something.
 */
export const alignmentFigures = [
  1_250_000, 375_500, 12_400_000, 850_000, 2_075_250, 111_111_000, 9_000_000,
]
