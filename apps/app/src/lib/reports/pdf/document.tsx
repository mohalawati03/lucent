import { Document, Page, Text, View, Image, StyleSheet } from "@react-pdf/renderer"

import type { Locale } from "@/i18n/config"

import { PDF_FONT_FAMILY } from "@/lib/pdf/fonts"
import type { PdfPageOptions } from "@/lib/pdf/page-options"
import type { ReportBranding } from "../branding"
import type { ReportModel, ReportCell, ReportColumn } from "../model"
import type { ReportStrings } from "../strings"

/**
 * The one tabular report document (§8.9): a letterhead, the key figures, and any
 * number of sections of dense, right-aligned figures, drawn from the neutral
 * ReportModel so all five reports share one PDF. On the office's brand and
 * letterhead with the discreet Lucent footer (§6), and RTL-correct through the
 * proven receipt/statement approach (§5): `direction` on the Page hands Arabic
 * to react-pdf's textkit, the registered IBM Plex Sans Arabic font shapes the
 * letters, and structural mirroring (logo side, column order, leading edge) is
 * done with row/row-reverse and computed textAlign, not by leaning on
 * `direction` to flip flex. Money and dates arrive already formatted through
 * lib/format, so numerals stay Western and money is never re-derived from a float.
 */

const INK = "#1f2430"
const MUTED = "#6b7280"
const FAINT = "#9aa1ac"
const HAIRLINE = "#e6e9ef"
const ZEBRA = "#f7f8fa"
const LEADING = 1.45

type Layout = {
  isAr: boolean
  rowDir: "row" | "row-reverse"
  startAlign: "left" | "right"
  endAlign: "left" | "right"
  primary: string
  primaryFg: string
  ink: string
}

const styles = StyleSheet.create({
  // NO lineHeight on the page (or any wrapper the fixed footer could inherit
  // from): an inherited lineHeight reaches the `fixed` render-prop page-number
  // Text, and react-pdf's per-page re-layout of dynamic nodes compounds the
  // multiplier once per page until pdfkit is handed an absurd coordinate and
  // throws "unsupported number: -1.6e+22" — which 500'd the full cheque
  // register (~50 pages), the first report long enough to hit it. The leading
  // therefore lives on each flowing text style below (LEADING = 1.45), and the
  // footer styles carry none, starving the bug of its input. (The hairline
  // comment nearby records the same pdfkit fragility for CSS borders; long
  // tables are where react-pdf's corners live.)
  page: {
    paddingTop: 40,
    paddingBottom: 54,
    paddingHorizontal: 40,
    fontFamily: PDF_FONT_FAMILY,
    fontSize: 8.5,
    color: INK,
  },
  brandRule: { height: 3, marginBottom: 14 },

  header: { flexDirection: "row", alignItems: "flex-start", gap: 12 },
  logo: { width: 104, maxHeight: 46, objectFit: "contain" },
  // Explicit leading + a small gap below: Arabic descenders (ر، ي) reach well
  // under the baseline, and react-pdf's default line box lets the first meta
  // line (the CR number) strike through them without it.
  officeName: { fontSize: 13, fontWeight: 600, lineHeight: 1.4, marginBottom: 3 },
  officeMeta: { fontSize: 7.5, color: MUTED, marginTop: 1.5, lineHeight: LEADING },

  titleRow: { flexDirection: "row", alignItems: "flex-end", marginTop: 18 },
  titleBlock: { flexGrow: 1, flexBasis: 0 },
  docTitle: { fontSize: 18, fontWeight: 600, lineHeight: 1.15 },
  metaBlock: { minWidth: 180 },
  metaLine: { fontSize: 8, color: MUTED, marginTop: 1.5, lineHeight: LEADING },
  metaValue: { color: INK, fontWeight: 600 },

  // The Arabic masthead stacks instead of mirroring (see the render comment for
  // why a two-column title row cannot survive the mirror on a landscape sheet).
  // `alignItems: stretch` is the one override the column form actually needs.
  // titleRow sets `flex-end`, and that is a CROSS-axis rule: in the row form it
  // means "sit the two blocks on a common baseline", but the moment the axis
  // turns vertical it means "shrink each block to its own content width". The
  // title and the meta would then be two independently sized boxes that merely
  // happen to share a right edge. Stretch hands both the full measure, so a long
  // title wraps against exactly the margin the meta lines are aligned to and the
  // two read as one column. Note that titleBlock's `flexGrow: 1, flexBasis: 0`
  // needs no undoing here: in a column of auto height there is no free space to
  // resolve a flex basis against, so Yoga sizes the block to its content either
  // way — the row form's flex props are simply inert once stacked.
  titleColumn: { flexDirection: "column", alignItems: "stretch" },
  /* Stacked, the title block must size to its own content: the row form's
     `flexGrow: 1, flexBasis: 0` claims free space along the main axis, and on
     a vertical axis inside an auto-height parent that resolves to zero — the
     meta then printed on top of the title (seen in the Arabic rent roll). */
  titleBlockStacked: { flexGrow: 0, flexBasis: "auto" },
  // The breathing room the meta got for free in the row form by sitting beside
  // the title rather than beneath it.
  metaBlockStacked: { marginTop: 5 },

  figuresRow: {
    flexDirection: "row",
    marginTop: 16,
    borderRadius: 6,
    borderWidth: 1,
    borderColor: HAIRLINE,
    overflow: "hidden",
  },
  figureCell: { flexGrow: 1, flexBasis: 0, paddingVertical: 10, paddingHorizontal: 12 },
  figureLabel: { fontSize: 7, color: MUTED, textTransform: "uppercase", letterSpacing: 0.4, lineHeight: LEADING },
  figureValue: { fontSize: 13, fontWeight: 600, marginTop: 3, lineHeight: LEADING },

  section: { marginTop: 20 },
  sectionHeading: {
    fontSize: 8.5,
    fontWeight: 600,
    letterSpacing: 0.5,
    textTransform: "uppercase",
    color: MUTED,
    paddingBottom: 5,
    lineHeight: LEADING,
  },

  // Separators are filled 1pt rectangles, not CSS borders: react-pdf's border
  // clipping miscomputes a coordinate on tables that run past ~10 pages
  // ("unsupported number"), and a filled line renders through the background
  // path instead, which is stable at any length.
  hairline: { height: 1, backgroundColor: HAIRLINE, marginBottom: 3 },
  rule: { height: 1, backgroundColor: INK, marginTop: 1 },

  // gap: columns must breathe (phase 5, B): an end-aligned figure column
  // otherwise runs flush into the start-aligned column beside it — the rent
  // roll printed "405.000Quarterly" as one word.
  tHead: { flexDirection: "row", paddingBottom: 4, gap: 8 },
  tHeadCell: { fontSize: 7, color: FAINT, letterSpacing: 0.3, textTransform: "uppercase", lineHeight: LEADING },
  tRow: {
    flexDirection: "row",
    alignItems: "center",
    paddingVertical: 3.5,
    paddingHorizontal: 3,
    gap: 8,
  },
  tRowZebra: { backgroundColor: ZEBRA },
  tCell: { fontSize: 8, lineHeight: LEADING },
  tTotalRow: {
    flexDirection: "row",
    alignItems: "center",
    paddingTop: 5,
    paddingHorizontal: 3,
    gap: 8,
  },
  tTotalCell: { fontSize: 8.5, fontWeight: 600, lineHeight: LEADING },

  emptyNote: { fontSize: 8.5, color: FAINT, paddingVertical: 6, lineHeight: LEADING },
  note: { fontSize: 7.5, color: FAINT, marginTop: 18, paddingTop: 7, lineHeight: LEADING },

  footer: {
    position: "absolute",
    bottom: 24,
    left: 40,
    right: 40,
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    paddingTop: 6,
  },
  footerText: { fontSize: 7, color: MUTED },
})

const alignOf = (l: Layout, col: ReportColumn): "left" | "right" =>
  col.align === "end" ? l.endAlign : l.startAlign

const HeadCell = ({ l, col }: { l: Layout; col: ReportColumn }) => (
  <Text
    style={[styles.tHeadCell, { flexGrow: col.weight ?? 1, flexBasis: 0, textAlign: alignOf(l, col) }]}
  >
    {col.label}
  </Text>
)

const BodyCell = ({ l, col, cell }: { l: Layout; col: ReportColumn; cell: ReportCell }) => (
  <Text
    style={[
      styles.tCell,
      {
        flexGrow: col.weight ?? 1,
        flexBasis: 0,
        textAlign: alignOf(l, col),
        color: cell.muted ? MUTED : INK,
      },
    ]}
  >
    {cell.text}
  </Text>
)

const TotalCell = ({ l, col, cell }: { l: Layout; col: ReportColumn; cell: ReportCell }) => (
  <Text
    style={[
      styles.tTotalCell,
      { flexGrow: col.weight ?? 1, flexBasis: 0, textAlign: alignOf(l, col), color: l.ink },
    ]}
  >
    {cell.text}
  </Text>
)

const SectionBlock = ({
  l,
  section,
}: {
  l: Layout
  section: ReportModel["sections"][number]
}) => (
  <View style={styles.section}>
    {section.heading ? (
      <>
        <Text style={[styles.sectionHeading, { textAlign: l.startAlign }]}>{section.heading}</Text>
        <View style={styles.hairline} />
      </>
    ) : null}
    {section.rows.length === 0 ? (
      <Text style={[styles.emptyNote, { textAlign: l.startAlign }]}>
        {section.emptyText ?? ""}
      </Text>
    ) : (
      <>
        <View style={[styles.tHead, { flexDirection: l.rowDir }]}>
          {section.columns.map((col, i) => (
            <HeadCell key={i} l={l} col={col} />
          ))}
        </View>
        <View style={styles.hairline} />
        {section.rows.map((row, ri) => (
          <View
            key={ri}
            style={[styles.tRow, { flexDirection: l.rowDir }, ri % 2 === 1 ? styles.tRowZebra : {}]}
            // The total (rule + row, ~26pt) must never orphan onto a fresh page
            // alone with the footnote: if the LAST data row starts with less
            // than that left on the sheet, break before it, so the total always
            // lands with at least one figure row above it.
            minPresenceAhead={
              section.total && ri === section.rows.length - 1 ? 30 : undefined
            }
          >
            {row.map((cell, ci) => (
              <BodyCell key={ci} l={l} col={section.columns[ci]} cell={cell} />
            ))}
          </View>
        ))}
        {section.total ? (
          <View wrap={false}>
            <View style={styles.rule} />
            <View style={[styles.tTotalRow, { flexDirection: l.rowDir }]}>
              {section.total.map((cell, ci) => (
                <TotalCell key={ci} l={l} col={section.columns[ci]} cell={cell} />
              ))}
            </View>
          </View>
        ) : null}
      </>
    )}
  </View>
)

export const ReportDocument = ({
  locale,
  model,
  branding,
  strings,
  page,
}: {
  locale: Locale
  model: ReportModel
  branding: ReportBranding
  strings: ReportStrings
  /** Reader-chosen paper/orientation (phase 5, B). The dense tabular reports
   *  default to landscape A4, the shape they have always shipped in. */
  page?: PdfPageOptions
}) => {
  const isAr = locale === "ar"
  const dir: "rtl" | "ltr" = isAr ? "rtl" : "ltr"
  const l: Layout = {
    isAr,
    rowDir: isAr ? "row-reverse" : "row",
    startAlign: isAr ? "right" : "left",
    endAlign: isAr ? "left" : "right",
    primary: branding.primaryColor,
    primaryFg: branding.primaryForeground,
    ink: branding.ink,
  }

  const officeMeta = [
    branding.crNumber ? `CR ${branding.crNumber}` : null,
    branding.vatNumber ? `VAT ${branding.vatNumber}` : null,
    branding.phone,
    branding.email,
    branding.address,
  ].filter(Boolean) as string[]

  return (
    <Document title={`${model.title} — ${branding.officeName}`}>
      <Page
        size={page?.size ?? "A4"}
        orientation={page?.orientation ?? "landscape"}
        style={[styles.page, { direction: dir }]}
        wrap
      >
        <View style={[styles.brandRule, { backgroundColor: branding.primaryColor }]} fixed />

        {/* Letterhead */}
        <View style={[styles.header, { flexDirection: l.rowDir }]}>
          {branding.logoDataUrl ? (
            // react-pdf <Image> is a drawing primitive with no alt channel; the
            // office identity is carried as real text beside it.
            // eslint-disable-next-line jsx-a11y/alt-text
            <Image src={branding.logoDataUrl} style={styles.logo} />
          ) : null}
          <View style={{ flexGrow: 1, flexBasis: 0 }}>
            <Text style={[styles.officeName, { textAlign: l.startAlign }]}>
              {branding.officeName}
            </Text>
            {officeMeta.map((line, i) => (
              <Text key={i} style={[styles.officeMeta, { textAlign: l.startAlign }]}>
                {line}
              </Text>
            ))}
          </View>
        </View>

        {/* Title + meta (period, scope, prepared on).
            English keeps the two-column masthead it has always had: the title
            claims the leading edge, the meta lines sit end-aligned against the
            right margin, and the eye reads the two as one band across the top.
            Arabic cannot simply mirror that row. Mirroring sends the meta block
            into the LEFT half of a LANDSCAPE sheet and `endAlign` then pins its
            text to the far left margin — so the office name, the title and every
            figure below hug the right while "الفترة / النطاق / أُعد في" sit
            marooned the full width of the page away. A mirrored pair only reads
            as a pair when the halves are close enough to take in together; at
            landscape measure they are not, and the dates read as debris rather
            than as the document's own header.
            So Arabic stacks: title first, meta directly beneath it, both on
            `startAlign`, and the whole masthead — logo, office, title, dates —
            descends the right edge as a single column with nothing orphaned.
            The row form, and therefore the English page, is untouched. */}
        <View
          style={
            l.isAr ? [styles.titleRow, styles.titleColumn] : [styles.titleRow, { flexDirection: l.rowDir }]
          }
        >
          <View style={l.isAr ? [styles.titleBlock, styles.titleBlockStacked] : styles.titleBlock}>
            <Text style={[styles.docTitle, { textAlign: l.startAlign }]}>{model.title}</Text>
          </View>
          <View style={l.isAr ? [styles.metaBlock, styles.metaBlockStacked] : styles.metaBlock}>
            {model.meta.map((m, i) => (
              <Text
                key={i}
                style={[styles.metaLine, { textAlign: l.isAr ? l.startAlign : l.endAlign }]}
              >
                {m.label}: <Text style={styles.metaValue}>{m.value}</Text>
              </Text>
            ))}
          </View>
        </View>

        {/* Key figures */}
        {model.keyFigures.length > 0 ? (
          <View style={[styles.figuresRow, { flexDirection: l.rowDir }]}>
            {model.keyFigures.map((f, i) => (
              <View
                key={i}
                style={[
                  styles.figureCell,
                  i > 0
                    ? l.isAr
                      ? { borderRightWidth: 1, borderRightColor: HAIRLINE }
                      : { borderLeftWidth: 1, borderLeftColor: HAIRLINE }
                    : {},
                ]}
              >
                <Text style={[styles.figureLabel, { textAlign: l.startAlign }]}>{f.label}</Text>
                <Text style={[styles.figureValue, { textAlign: l.startAlign, color: l.ink }]}>
                  {f.value}
                </Text>
              </View>
            ))}
          </View>
        ) : null}

        {/* Sections */}
        {model.sections.map((section, i) => (
          <SectionBlock key={i} l={l} section={section} />
        ))}

        {model.note ? (
          <View>
            <View style={styles.hairline} />
            <Text style={[styles.note, { textAlign: l.startAlign }]}>{model.note}</Text>
          </View>
        ) : null}

        {/* §6, §8.15: the one discreet Lucent mark a PDF is allowed to carry.
            The footer styles deliberately carry NO lineHeight: the render-prop
            page number must never see one (see the styles.page comment for the
            pdfkit blow-up that would cause on long registers). */}
        <View style={styles.footer} fixed>
          <Text style={styles.footerText}>{strings.poweredBy}</Text>
          <Text
            style={styles.footerText}
            render={({ pageNumber, totalPages }) => strings.page(pageNumber, totalPages)}
          />
        </View>
      </Page>
    </Document>
  )
}
