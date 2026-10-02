import { Document, Page, Text, View, Image, StyleSheet } from "@react-pdf/renderer"

import type { Locale } from "@/i18n/config"
import { formatBaisa, formatDate, formatMoney, formatPercent, displayName } from "@/lib/format"
import { isIncomeSource } from "@/lib/units"

import { PDF_FONT_FAMILY } from "./fonts"
import type {
  OwnerStatementBranding,
  OwnerStatementData,
  StatementBuildingLine,
} from "./owner-statement-data"
import type { OwnerStatementStrings } from "./owner-statement-strings"
import type { PdfPageOptions } from "./page-options"

/**
 * The owner statement (§8.9), the single most-shared artifact in the product
 * (§8.15 point 1). It must read like a private bank statement, not a spreadsheet
 * export: the office's letterhead and colour, generous white space, one headline
 * number (net payable) with the detail beneath, tabular aligned figures, and no
 * gridline clutter — rows are separated by hairline rules and whitespace, never
 * boxed cells. A discreet "Powered by Lucent" line is the entire referral
 * channel (§6 place #3).
 *
 * Every figure printed here is already the owner's share for the share in force
 * on that row's own date; the share and period arithmetic is the owner_portal_*
 * views' doing (0007), not this component's and not the data loader's. This file
 * only lays numbers out.
 *
 * RTL is the proven receipt/contract approach (§5): `direction` on the Page hands
 * Arabic runs to react-pdf's textkit for bidi ordering and right-alignment, the
 * registered IBM Plex Sans Arabic OpenType font lets fontkit join and shape the
 * letters, and structural mirroring (logo side, leading edge, column order) is
 * done explicitly with row/row-reverse and computed textAlign rather than leaning
 * on `direction` to flip flex boxes. Money and dates go through lib/format so
 * numerals stay Western and money is never re-derived from a float.
 */

const INK = "#1f2430"
const MUTED = "#6b7280"
const FAINT = "#9aa1ac"
const HAIRLINE = "#e6e9ef"
const LEADING = 1.5
const ZEBRA = "#f7f8fa"

type Props = {
  locale: Locale
  strings: OwnerStatementStrings
  data: OwnerStatementData
  branding: OwnerStatementBranding
  /** Reader-chosen paper/orientation (phase 5, B); portrait A4 when absent. */
  page?: PdfPageOptions
}

type Layout = {
  locale: Locale
  isAr: boolean
  rowDir: "row" | "row-reverse"
  startAlign: "left" | "right"
  endAlign: "left" | "right"
  s: OwnerStatementStrings
  primary: string
  primaryFg: string
  ink: string
}

const styles = StyleSheet.create({
  // NO lineHeight on the page: an inherited lineHeight reaches the fixed
  // render-prop page-number Text and react-pdf's per-page re-layout of dynamic
  // nodes compounds the multiplier until pdfkit throws "unsupported number" —
  // a long statement (a big portfolio's month) would 500 exactly like the full
  // cheque register did. The leading lives on each flowing text style instead
  // (LEADING), and the footer styles carry none. Same fix as
  // lib/reports/pdf/document.tsx.
  page: {
    paddingTop: 46,
    paddingBottom: 60,
    paddingHorizontal: 46,
    fontFamily: PDF_FONT_FAMILY,
    fontSize: 9,
    color: INK,
  },
  brandRule: { height: 3, borderRadius: 2, marginBottom: 18 },

  header: { flexDirection: "row", alignItems: "flex-start", gap: 14 },
  logo: { width: 108, maxHeight: 48, objectFit: "contain" },
  officeName: { fontSize: 14, fontWeight: 600, lineHeight: LEADING },
  officeMeta: { fontSize: 8, color: MUTED, marginTop: 1.5, lineHeight: LEADING },

  titleRow: { flexDirection: "row", alignItems: "flex-end", marginTop: 22 },
  titleBlock: { flexGrow: 1, flexBasis: 0 },
  docTitle: { fontSize: 20, fontWeight: 600, lineHeight: 1.15 },
  docPreparedFor: { fontSize: 10.5, marginTop: 4, fontWeight: 600, lineHeight: LEADING },
  metaBlock: { minWidth: 168 },
  metaLine: { fontSize: 8.5, color: MUTED, lineHeight: LEADING },
  metaValue: { color: INK, fontWeight: 600 },

  // The Arabic masthead stacks rather than mirrors (see the render comment).
  // `alignItems: stretch` cancels titleRow's `flex-end`, which is a CROSS-axis
  // rule: it seats the two blocks on a common baseline while the axis is
  // horizontal, but shrinks each to its own content width once the column turns
  // it vertical. Stretch gives the title and the meta a single shared measure so
  // both resolve against the same right margin. titleBlock's `flexGrow: 1,
  // flexBasis: 0` is left as it is — a column of auto height has no free space
  // to resolve a flex basis against, so those props go inert once stacked.
  // The margin here is wider than the reports' (7 vs 5): this title block
  // carries a second line, the prepared-for name, and the meta has to read as a
  // new group rather than as a third line of the same one.
  titleColumn: { flexDirection: "column", alignItems: "stretch" },
  /* Stacked, the title block must size to its own content: the row form's
     `flexGrow: 1, flexBasis: 0` claims free space along the main axis, and on
     a vertical axis inside an auto-height parent that resolves to zero — the
     meta then printed on top of the title (seen in the Arabic rent roll). */
  titleBlockStacked: { flexGrow: 0, flexBasis: "auto" },
  metaBlockStacked: { marginTop: 7 },

  // The headline: one prominent tinted band carrying net payable. The single
  // most important number on the page.
  headlineBand: {
    marginTop: 20,
    borderRadius: 8,
    paddingVertical: 16,
    paddingHorizontal: 20,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  headlineLabel: { fontSize: 10.5, opacity: 0.92, maxWidth: "56%", lineHeight: LEADING },
  headlineFigure: { fontSize: 26, fontWeight: 600, lineHeight: LEADING },

  section: { marginTop: 22 },
  sectionHeading: {
    fontSize: 8.5,
    fontWeight: 600,
    letterSpacing: 0.6,
    textTransform: "uppercase",
    color: MUTED,
    paddingBottom: 5,
    marginBottom: 8,
    borderBottomWidth: 1,
    borderBottomColor: HAIRLINE,
    lineHeight: LEADING,
  },

  // Summary ledger: a quiet two-column list, label leading, figure trailing.
  ledgerRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingVertical: 3.5,
  },
  ledgerLabel: { fontSize: 10, lineHeight: LEADING },
  ledgerLabelMuted: { fontSize: 10, color: MUTED, lineHeight: LEADING },
  ledgerValue: { fontSize: 10.5, lineHeight: LEADING },
  ledgerRule: { borderTopWidth: 1, borderTopColor: INK, marginTop: 5, marginBottom: 3 },
  ledgerTotalLabel: { fontSize: 11, fontWeight: 600, lineHeight: LEADING },
  ledgerTotalValue: { fontSize: 12.5, fontWeight: 600, lineHeight: LEADING },
  ledgerNote: { fontSize: 8.5, color: FAINT, marginTop: 8, lineHeight: LEADING },

  // Tables: header row of muted small-caps, body rows separated by whitespace
  // and a faint zebra, never boxed. Figures right (trailing) aligned.
  tHead: {
    flexDirection: "row",
    paddingBottom: 5,
    marginBottom: 2,
    borderBottomWidth: 1,
    borderBottomColor: HAIRLINE,
  },
  tHeadCell: { fontSize: 7.5, color: FAINT, letterSpacing: 0.4, textTransform: "uppercase", lineHeight: LEADING },
  tRow: { flexDirection: "row", alignItems: "center", paddingVertical: 4.5, paddingHorizontal: 4 },
  tRowZebra: { backgroundColor: ZEBRA, borderRadius: 3 },
  tCell: { fontSize: 8.5, lineHeight: LEADING },
  tCellMuted: { fontSize: 8.5, color: MUTED, lineHeight: LEADING },
  tTotalRow: {
    flexDirection: "row",
    alignItems: "center",
    paddingTop: 6,
    marginTop: 2,
    paddingHorizontal: 4,
    borderTopWidth: 1,
    borderTopColor: INK,
  },
  tTotalCell: { fontSize: 9, fontWeight: 600, lineHeight: LEADING },

  emptyNote: { fontSize: 9, color: FAINT, paddingVertical: 6, lineHeight: LEADING },
  shareNote: {
    lineHeight: LEADING,
    fontSize: 8,
    color: FAINT,
    marginTop: 22,
    paddingTop: 8,
    borderTopWidth: 1,
    borderTopColor: HAIRLINE,
  },

  footer: {
    position: "absolute",
    bottom: 26,
    left: 46,
    right: 46,
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    borderTopWidth: 1,
    borderTopColor: HAIRLINE,
    paddingTop: 7,
  },
  footerText: { fontSize: 7.5, color: MUTED },
})

const SectionHeading = ({ l, children }: { l: Layout; children: string }) => (
  <Text style={[styles.sectionHeading, { textAlign: l.startAlign }]}>{children}</Text>
)

/** A summary ledger line: label on the leading edge, figure on the trailing. */
const LedgerRow = ({
  l,
  label,
  value,
  muted,
}: {
  l: Layout
  label: string
  value: string
  muted?: boolean
}) => (
  <View style={[styles.ledgerRow, { flexDirection: l.rowDir }]}>
    <Text style={[muted ? styles.ledgerLabelMuted : styles.ledgerLabel, { textAlign: l.startAlign }]}>
      {label}
    </Text>
    <Text style={[styles.ledgerValue, { textAlign: l.endAlign, color: muted ? MUTED : INK }]}>
      {value}
    </Text>
  </View>
)

/** A generic table cell whose flex weight and alignment are supplied by column. */
type Col = { w: number; align: "start" | "end" }

const HeadCell = ({ l, col, text }: { l: Layout; col: Col; text: string }) => (
  <Text
    style={[
      styles.tHeadCell,
      { flexGrow: col.w, flexBasis: 0, textAlign: col.align === "end" ? l.endAlign : l.startAlign },
    ]}
  >
    {text}
  </Text>
)

const BodyCell = ({
  l,
  col,
  text,
  muted,
}: {
  l: Layout
  col: Col
  text: string
  muted?: boolean
}) => (
  <Text
    style={[
      muted ? styles.tCellMuted : styles.tCell,
      { flexGrow: col.w, flexBasis: 0, textAlign: col.align === "end" ? l.endAlign : l.startAlign },
    ]}
  >
    {text}
  </Text>
)

const buildingName = (l: Layout, en: string, ar: string | null): string =>
  displayName(en, ar, l.locale)

const ByBuildingTable = ({ l, lines }: { l: Layout; lines: StatementBuildingLine[] }) => {
  const cols: Record<string, Col> = {
    name: { w: 3, align: "start" },
    share: { w: 1.2, align: "end" },
    collected: { w: 1.8, align: "end" },
    expenses: { w: 1.8, align: "end" },
    fee: { w: 1.6, align: "end" },
    net: { w: 1.8, align: "end" },
  }
  const total = lines.reduce(
    (a, x) => ({
      collected: a.collected + x.collectedBaisa,
      expenses: a.expenses + x.ownerExpensesBaisa,
      fee: a.fee + x.managementFeeBaisa,
      net: a.net + x.netBaisa,
    }),
    { collected: 0, expenses: 0, fee: 0, net: 0 }
  )
  return (
    <View style={styles.section}>
      <SectionHeading l={l}>{l.s.byBuilding.heading}</SectionHeading>
      <View style={[styles.tHead, { flexDirection: l.rowDir }]}>
        <HeadCell l={l} col={cols.name} text={l.s.byBuilding.building} />
        <HeadCell l={l} col={cols.share} text={l.s.byBuilding.share} />
        <HeadCell l={l} col={cols.collected} text={l.s.byBuilding.collected} />
        <HeadCell l={l} col={cols.expenses} text={l.s.byBuilding.expenses} />
        <HeadCell l={l} col={cols.fee} text={l.s.byBuilding.fee} />
        <HeadCell l={l} col={cols.net} text={l.s.byBuilding.net} />
      </View>
      {lines.map((line, i) => (
        <View
          key={line.buildingId}
          style={[styles.tRow, { flexDirection: l.rowDir }, i % 2 === 1 ? styles.tRowZebra : {}]}
        >
          <BodyCell l={l} col={cols.name} text={buildingName(l, line.nameEn, line.nameAr)} />
          <BodyCell l={l} col={cols.share} text={formatPercent(line.sharePercent, l.locale, 2)} />
          <BodyCell l={l} col={cols.collected} text={formatBaisa(line.collectedBaisa, l.locale)} />
          <BodyCell l={l} col={cols.expenses} text={formatBaisa(line.ownerExpensesBaisa, l.locale)} />
          <BodyCell l={l} col={cols.fee} text={formatBaisa(line.managementFeeBaisa, l.locale)} />
          <BodyCell l={l} col={cols.net} text={formatBaisa(line.netBaisa, l.locale)} />
        </View>
      ))}
      <View style={[styles.tTotalRow, { flexDirection: l.rowDir }]}>
        <Text
          style={[
            styles.tTotalCell,
            { flexGrow: cols.name.w + cols.share.w, flexBasis: 0, textAlign: l.startAlign },
          ]}
        >
          {l.s.byBuilding.total}
        </Text>
        <Text style={[styles.tTotalCell, { flexGrow: cols.collected.w, flexBasis: 0, textAlign: l.endAlign }]}>
          {formatBaisa(total.collected, l.locale)}
        </Text>
        <Text style={[styles.tTotalCell, { flexGrow: cols.expenses.w, flexBasis: 0, textAlign: l.endAlign }]}>
          {formatBaisa(total.expenses, l.locale)}
        </Text>
        <Text style={[styles.tTotalCell, { flexGrow: cols.fee.w, flexBasis: 0, textAlign: l.endAlign }]}>
          {formatBaisa(total.fee, l.locale)}
        </Text>
        <Text style={[styles.tTotalCell, { flexGrow: cols.net.w, flexBasis: 0, textAlign: l.endAlign }]}>
          {formatBaisa(total.net, l.locale)}
        </Text>
      </View>
    </View>
  )
}

export const OwnerStatementDocument = ({ locale, strings, data, branding, page }: Props) => {
  const isAr = locale === "ar"
  const dir: "rtl" | "ltr" = isAr ? "rtl" : "ltr"
  const startAlign: Layout["startAlign"] = isAr ? "right" : "left"
  const endAlign: Layout["endAlign"] = isAr ? "left" : "right"
  const rowDir: Layout["rowDir"] = isAr ? "row-reverse" : "row"
  const l: Layout = {
    locale,
    isAr,
    rowDir,
    startAlign,
    endAlign,
    s: strings,
    primary: branding.primaryColor,
    primaryFg: branding.primaryForeground,
    ink: branding.ink,
  }

  const officeName = displayName(branding.nameEn, branding.nameAr, locale)
  const ownerName = displayName(data.ownerNameEn, data.ownerNameAr, locale)
  const scopeName =
    data.scope === "building"
      ? displayName(data.buildingNameEn, data.buildingNameAr, locale)
      : strings.allBuildings

  // Office letterhead contact lines, under the CR/VAT line.
  const metaLines = [branding.phone, branding.email, branding.address].filter(
    Boolean
  ) as string[]

  const periodText = `${formatDate(data.periodStart, locale)} – ${formatDate(
    data.periodEnd,
    locale
  )}`

  const multiBuilding = data.lines.length > 1

  const incomeCols: Record<string, Col> = {
    date: { w: 1.5, align: "start" },
    building: { w: 2.2, align: "start" },
    unit: { w: 1, align: "start" },
    receipt: { w: 1.6, align: "start" },
    method: { w: 1.5, align: "start" },
    amount: { w: 1.6, align: "end" },
  }
  const outCols: Record<string, Col> = {
    due: { w: 1.5, align: "start" },
    building: { w: 2.4, align: "start" },
    unit: { w: 1, align: "start" },
    amount: { w: 1.6, align: "end" },
  }
  const expCols: Record<string, Col> = {
    date: { w: 1.5, align: "start" },
    building: { w: 2, align: "start" },
    category: { w: 1.6, align: "start" },
    vendor: { w: 2, align: "start" },
    billable: { w: 1.2, align: "start" },
    amount: { w: 1.5, align: "end" },
  }

  return (
    <Document title={`${strings.documentTitle} — ${ownerName}`}>
      <Page
        size={page?.size ?? "A4"}
        orientation={page?.orientation ?? "portrait"}
        style={[styles.page, { direction: dir }]}
        wrap
      >
        <View style={[styles.brandRule, { backgroundColor: branding.primaryColor }]} fixed />

        {/* Letterhead */}
        <View style={[styles.header, { flexDirection: rowDir }]}>
          {branding.logoDataUrl ? (
            // react-pdf <Image> is a drawing primitive with no alt channel; the
            // office identity is carried as real text beside it.
            // eslint-disable-next-line jsx-a11y/alt-text
            <Image src={branding.logoDataUrl} style={styles.logo} />
          ) : null}
          <View style={{ flexGrow: 1, flexBasis: 0 }}>
            <Text style={[styles.officeName, { textAlign: startAlign }]}>{officeName}</Text>
            {branding.crNumber ? (
              <Text style={[styles.officeMeta, { textAlign: startAlign }]}>
                {`CR ${branding.crNumber}`}
                {branding.vatNumber ? `   ·   VAT ${branding.vatNumber}` : ""}
              </Text>
            ) : null}
            {metaLines.map((line, i) => (
              <Text key={i} style={[styles.officeMeta, { textAlign: startAlign }]}>
                {line}
              </Text>
            ))}
          </View>
        </View>

        {/* Title + who and when.
            English keeps the two-column masthead: the title and the owner's name
            on the leading edge, the period / scope / generated-on lines
            end-aligned against the right margin. Arabic stacks them instead of
            mirroring the row. Mirrored, the meta block lands in the opposite half
            of the sheet and `endAlign` drives the period and the generated-on date
            hard against the LEFT margin, while the office, the title, the owner's
            name and the whole ledger below sit on the right — the one owner asked
            "when is this from?" has to cross the page to find out. Stacked, the
            masthead reads down the right edge as one column and no line is left
            behind on the far side. The English row is untouched. */}
        <View
          style={
            isAr ? [styles.titleRow, styles.titleColumn] : [styles.titleRow, { flexDirection: rowDir }]
          }
        >
          <View style={l.isAr ? [styles.titleBlock, styles.titleBlockStacked] : styles.titleBlock}>
            <Text style={[styles.docTitle, { textAlign: startAlign }]}>
              {strings.documentTitle}
            </Text>
            <Text style={[styles.docPreparedFor, { textAlign: startAlign }]}>
              {strings.preparedFor}: {ownerName}
            </Text>
          </View>
          <View style={isAr ? [styles.metaBlock, styles.metaBlockStacked] : styles.metaBlock}>
            <Text style={[styles.metaLine, { textAlign: isAr ? startAlign : endAlign }]}>
              {strings.period}: <Text style={styles.metaValue}>{periodText}</Text>
            </Text>
            <Text style={[styles.metaLine, { textAlign: isAr ? startAlign : endAlign, marginTop: 2 }]}>
              {scopeName}
            </Text>
            <Text style={[styles.metaLine, { textAlign: isAr ? startAlign : endAlign, marginTop: 2 }]}>
              {strings.generatedOn}: {formatDate(new Date().toISOString(), locale)}
            </Text>
          </View>
        </View>

        {/* Headline: net payable */}
        <View
          style={[
            styles.headlineBand,
            { flexDirection: rowDir, backgroundColor: branding.primaryColor },
          ]}
        >
          <Text style={[styles.headlineLabel, { textAlign: startAlign, color: branding.primaryForeground }]}>
            {strings.headline}
          </Text>
          <Text style={[styles.headlineFigure, { color: branding.primaryForeground }]}>
            {formatMoney(data.totals.netBaisa, locale)}
          </Text>
        </View>

        {/* Summary ledger */}
        <View style={styles.section}>
          <SectionHeading l={l}>{strings.summary.heading}</SectionHeading>
          <LedgerRow
            l={l}
            label={strings.summary.rentCollected}
            value={formatMoney(data.totals.collectedBaisa, locale)}
          />
          <LedgerRow
            l={l}
            label={strings.summary.lessExpenses}
            value={formatMoney(data.totals.ownerExpensesBaisa, locale)}
            muted
          />
          <LedgerRow
            l={l}
            label={
              data.managementFeePercent === null
                ? strings.summary.lessManagementFeePlain
                : strings.summary.lessManagementFee(
                    formatPercent(data.managementFeePercent, locale, 2)
                  )
            }
            value={formatMoney(data.totals.managementFeeBaisa, locale)}
            muted
          />
          <View style={styles.ledgerRule} />
          <View style={[styles.ledgerRow, { flexDirection: rowDir }]}>
            <Text style={[styles.ledgerTotalLabel, { textAlign: startAlign }]}>
              {strings.summary.netPayable}
            </Text>
            <Text style={[styles.ledgerTotalValue, { textAlign: endAlign, color: branding.ink }]}>
              {formatMoney(data.totals.netBaisa, locale)}
            </Text>
          </View>
          <Text style={[styles.ledgerNote, { textAlign: startAlign }]}>
            {strings.summary.outstandingNote}: {formatMoney(data.totals.outstandingBaisa, locale)}
          </Text>
        </View>

        {/* By building — only when the statement spans more than one */}
        {multiBuilding ? <ByBuildingTable l={l} lines={data.lines} /> : null}

        {/* Rent collected */}
        <View style={styles.section}>
          <SectionHeading l={l}>{strings.income.heading}</SectionHeading>
          {data.income.length === 0 ? (
            <Text style={[styles.emptyNote, { textAlign: startAlign }]}>{strings.income.empty}</Text>
          ) : (
            <>
              <View style={[styles.tHead, { flexDirection: rowDir }]}>
                <HeadCell l={l} col={incomeCols.date} text={strings.income.date} />
                {multiBuilding ? (
                  <HeadCell l={l} col={incomeCols.building} text={strings.income.building} />
                ) : null}
                <HeadCell l={l} col={incomeCols.unit} text={strings.income.unit} />
                <HeadCell l={l} col={incomeCols.receipt} text={strings.income.receipt} />
                <HeadCell l={l} col={incomeCols.method} text={strings.income.method} />
                <HeadCell l={l} col={incomeCols.amount} text={strings.income.amount} />
              </View>
              {data.income.map((row, i) => (
                <View
                  key={`${row.receiptNumber}-${i}`}
                  style={[styles.tRow, { flexDirection: rowDir }, i % 2 === 1 ? styles.tRowZebra : {}]}
                >
                  <BodyCell l={l} col={incomeCols.date} text={formatDate(row.date, locale)} muted />
                  {multiBuilding ? (
                    <BodyCell
                      l={l}
                      col={incomeCols.building}
                      text={buildingName(l, row.buildingNameEn, row.buildingNameAr)}
                    />
                  ) : null}
                  <BodyCell
                    l={l}
                    col={incomeCols.unit}
                    text={
                      /* "Billboard · R1": income that is not rent says what it is (0057). */
                      isIncomeSource(row.unitType)
                        ? `${strings.incomeKinds(row.unitType ?? "")} · ${row.unitNumber ?? ""}`
                        : (row.unitNumber ?? "–")
                    }
                    muted
                  />
                  <BodyCell l={l} col={incomeCols.receipt} text={row.receiptNumber ?? "–"} muted />
                  <BodyCell l={l} col={incomeCols.method} text={strings.methods(row.method)} muted />
                  <BodyCell l={l} col={incomeCols.amount} text={formatBaisa(row.shareBaisa, locale)} />
                </View>
              ))}
            </>
          )}
        </View>

        {/* Outstanding */}
        <View style={styles.section}>
          <SectionHeading l={l}>{strings.outstanding.heading}</SectionHeading>
          {data.outstanding.length === 0 ? (
            <Text style={[styles.emptyNote, { textAlign: startAlign }]}>
              {strings.outstanding.empty}
            </Text>
          ) : (
            <>
              <View style={[styles.tHead, { flexDirection: rowDir }]}>
                <HeadCell l={l} col={outCols.due} text={strings.outstanding.dueDate} />
                {multiBuilding ? (
                  <HeadCell l={l} col={outCols.building} text={strings.outstanding.building} />
                ) : null}
                <HeadCell l={l} col={outCols.unit} text={strings.outstanding.unit} />
                <HeadCell l={l} col={outCols.amount} text={strings.outstanding.amount} />
              </View>
              {data.outstanding.map((row, i) => (
                <View
                  key={`${row.dueDate}-${i}`}
                  style={[styles.tRow, { flexDirection: rowDir }, i % 2 === 1 ? styles.tRowZebra : {}]}
                >
                  <BodyCell l={l} col={outCols.due} text={formatDate(row.dueDate, locale)} muted />
                  {multiBuilding ? (
                    <BodyCell
                      l={l}
                      col={outCols.building}
                      text={buildingName(l, row.buildingNameEn, row.buildingNameAr)}
                    />
                  ) : null}
                  <BodyCell l={l} col={outCols.unit} text={row.unitNumber ?? "–"} muted />
                  <BodyCell l={l} col={outCols.amount} text={formatBaisa(row.outstandingBaisa, locale)} />
                </View>
              ))}
            </>
          )}
        </View>

        {/* Expenses */}
        <View style={styles.section}>
          <SectionHeading l={l}>{strings.expenses.heading}</SectionHeading>
          {data.expenses.length === 0 ? (
            <Text style={[styles.emptyNote, { textAlign: startAlign }]}>
              {strings.expenses.empty}
            </Text>
          ) : (
            <>
              <View style={[styles.tHead, { flexDirection: rowDir }]}>
                <HeadCell l={l} col={expCols.date} text={strings.expenses.date} />
                {multiBuilding ? (
                  <HeadCell l={l} col={expCols.building} text={strings.expenses.building} />
                ) : null}
                <HeadCell l={l} col={expCols.category} text={strings.expenses.category} />
                <HeadCell l={l} col={expCols.vendor} text={strings.expenses.vendor} />
                <HeadCell l={l} col={expCols.billable} text={strings.expenses.billable} />
                <HeadCell l={l} col={expCols.amount} text={strings.expenses.amount} />
              </View>
              {data.expenses.map((row, i) => (
                <View
                  key={`${row.date}-${i}`}
                  style={[styles.tRow, { flexDirection: rowDir }, i % 2 === 1 ? styles.tRowZebra : {}]}
                >
                  <BodyCell l={l} col={expCols.date} text={formatDate(row.date, locale)} muted />
                  {multiBuilding ? (
                    <BodyCell
                      l={l}
                      col={expCols.building}
                      text={buildingName(l, row.buildingNameEn, row.buildingNameAr)}
                    />
                  ) : null}
                  <BodyCell l={l} col={expCols.category} text={strings.categories(row.category)} />
                  <BodyCell l={l} col={expCols.vendor} text={row.vendor ?? "–"} muted />
                  <BodyCell
                    l={l}
                    col={expCols.billable}
                    text={row.billableToOwner ? strings.expenses.owner : strings.expenses.other}
                    muted
                  />
                  <BodyCell l={l} col={expCols.amount} text={formatBaisa(row.shareBaisa, locale)} />
                </View>
              ))}
            </>
          )}
        </View>

        <Text style={[styles.shareNote, { textAlign: startAlign }]}>{strings.shareNote}</Text>

        {/* §6, §8.15: the one discreet Lucent mark a PDF is allowed to carry.
            The footer styles deliberately carry NO lineHeight: the render-prop
            page number must never see one (see the styles.page comment). */}
        <View style={styles.footer} fixed>
          <Text style={styles.footerText}>{strings.footer.poweredBy}</Text>
          <Text
            style={styles.footerText}
            render={({ pageNumber, totalPages }) =>
              strings.footer.pageLabel(pageNumber, totalPages)
            }
          />
        </View>
      </Page>
    </Document>
  )
}
