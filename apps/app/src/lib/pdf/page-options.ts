/**
 * The reader's page choice for any generated PDF (phase 5, B): orientation and
 * paper size, carried as `?orientation=` and `?size=` on the PDF routes and
 * threaded into @react-pdf's <Page>. Values are strict allowlists — anything
 * else on the query string silently falls back to the document's own default
 * (portrait/A4 everywhere except the table-heavy reports, which default to
 * landscape), so a tampered URL can never pick an unknown paper size.
 *
 * Copies and colour are deliberately NOT here: a web app cannot set printer
 * copies or force monochrome — those live in the browser's print dialog, and
 * the options popover says so instead of pretending otherwise.
 */

export const PDF_PAPER_SIZES = ["A4", "LETTER"] as const
export const PDF_ORIENTATIONS = ["portrait", "landscape"] as const

export type PdfPaperSize = (typeof PDF_PAPER_SIZES)[number]
export type PdfOrientation = (typeof PDF_ORIENTATIONS)[number]

export type PdfPageOptions = {
  size: PdfPaperSize
  orientation: PdfOrientation
}

export const DEFAULT_PDF_PAGE: PdfPageOptions = { size: "A4", orientation: "portrait" }

const isPaperSize = (value: string): value is PdfPaperSize =>
  (PDF_PAPER_SIZES as readonly string[]).includes(value)

const isOrientation = (value: string): value is PdfOrientation =>
  (PDF_ORIENTATIONS as readonly string[]).includes(value)

/**
 * Read `?size=` / `?orientation=` off a route's query string. Case-insensitive
 * on size ("letter" and "LETTER" both arrive from links in the wild); each
 * field falls back independently so one bad value never discards the other.
 */
export const resolvePdfPageOptions = (
  searchParams: URLSearchParams,
  defaults: PdfPageOptions = DEFAULT_PDF_PAGE
): PdfPageOptions => {
  const rawSize = (searchParams.get("size") ?? "").toUpperCase()
  const rawOrientation = (searchParams.get("orientation") ?? "").toLowerCase()
  return {
    size: isPaperSize(rawSize) ? rawSize : defaults.size,
    orientation: isOrientation(rawOrientation) ? rawOrientation : defaults.orientation,
  }
}
