import { Document, Page, Text, View, StyleSheet } from "@react-pdf/renderer"

import type { Locale } from "@/i18n/config"
import { formatDate, formatMoney, displayName } from "@/lib/format"

import { PDF_FONT_FAMILY } from "./fonts"
import type { InvoicePdfBranding, InvoicePdfData, InvoicePdfLine } from "./invoice-data"
import type { InvoicePdfStrings } from "./invoice-strings"

/**
 * Lucent's subscription invoice (§11, §8.15) — Lucent's own bill to the office,
 * on the LUCENT letterhead (discreet: a brand rule and a wordmark, not the
 * office's logo), in the CLIENT's language, one line per product, every figure
 * tabular baisa through lib/format so numerals stay Western and money is never
 * re-derived from a float.
 *
 * RTL is the proven receipt/contract approach (§5): `direction` on the Page hands
 * Arabic runs to react-pdf's textkit for bidi ordering, the registered IBM Plex
 * Sans Arabic font lets fontkit shape the letters, and structural mirroring (which
 * side a label sits on, the column order of the table) is done explicitly with
 * row/row-reverse and computed textAlign rather than leaning on `direction`.
 */

const INK = "#1f2430"
const MUTED = "#6b7280"
const BORDER = "#dfe3e9"
const ZEBRA = "#f6f8fa"

type Props = {
  locale: Locale
  strings: InvoicePdfStrings
  data: InvoicePdfData
  branding: InvoicePdfBranding
}

const styles = StyleSheet.create({
  page: {
    paddingTop: 44,
    paddingBottom: 56,
    paddingHorizontal: 44,
    fontFamily: PDF_FONT_FAMILY,
    fontSize: 9.5,
    lineHeight: 1.5,
    color: INK,
  },
  brandRule: { height: 3, borderRadius: 2, marginBottom: 14 },

  header: { flexDirection: "row", alignItems: "flex-start", marginBottom: 6 },
  issuerBlock: { flexGrow: 1, flexBasis: 0 },
  issuerName: { fontSize: 16, fontWeight: 600 },
  issuerMeta: { fontSize: 8.5, color: MUTED, marginTop: 2 },

  titleRow: { flexDirection: "row", alignItems: "flex-start", marginTop: 18, marginBottom: 6 },
  titleBlock: { flexGrow: 1, flexBasis: 0 },
  docTitle: { fontSize: 20, fontWeight: 600, lineHeight: 1.2, marginBottom: 3 },
  docSubtitle: { fontSize: 10, color: MUTED },
  numberBadge: {
    borderWidth: 1,
    borderRadius: 5,
    paddingVertical: 6,
    paddingHorizontal: 12,
    minWidth: 170,
  },
  numberLabel: { fontSize: 8, color: MUTED, marginBottom: 2 },
  numberValue: { fontSize: 15, fontWeight: 600 },
  numberMeta: { fontSize: 8, color: MUTED, marginTop: 3 },

  billRow: { flexDirection: "row", gap: 16, marginTop: 16 },
  card: { borderWidth: 1, borderColor: BORDER, borderRadius: 4, padding: 12, flexGrow: 1, flexBasis: 0 },
  cardHeading: { fontSize: 8.5, color: MUTED, marginBottom: 4, letterSpacing: 0.4 },
  cardName: { fontSize: 11, fontWeight: 600 },
  cardMeta: { fontSize: 8.5, color: MUTED, marginTop: 2 },

  table: { marginTop: 20, borderWidth: 1, borderColor: BORDER, borderRadius: 4 },
  tHead: { flexDirection: "row", paddingVertical: 7, paddingHorizontal: 10 },
  tHeadCell: { fontSize: 8, fontWeight: 600, color: "#ffffff" },
  tRow: { flexDirection: "row", paddingVertical: 8, paddingHorizontal: 10, borderTopWidth: 1, borderColor: BORDER },
  tCell: { fontSize: 9 },
  colProduct: { flexGrow: 1, flexBasis: 0 },
  colUnits: { width: 54 },
  colRate: { width: 92 },
  colPeriod: { width: 120 },
  colAmount: { width: 86 },

  /* alignItems is set per-render, not here: the stack has to stand under
     the amount column, which mirrors with the sheet (see the usage below). */
  totals: { marginTop: 14 },
  totalsInner: { width: 240 },
  totalLine: { flexDirection: "row", justifyContent: "space-between", paddingVertical: 3 },
  totalLabel: { fontSize: 9.5, color: MUTED },
  totalValue: { fontSize: 9.5 },
  grandRow: { marginTop: 6, borderRadius: 5, paddingVertical: 8, paddingHorizontal: 12, flexDirection: "row", justifyContent: "space-between", alignItems: "center" },
  grandLabel: { fontSize: 11, fontWeight: 600 },
  grandValue: { fontSize: 15, fontWeight: 600 },

  note: { fontSize: 8, color: MUTED, marginTop: 14 },
  working: { fontSize: 8, color: MUTED, paddingHorizontal: 10, paddingBottom: 3, marginTop: -3 },

  footer: {
    position: "absolute",
    bottom: 24,
    left: 44,
    right: 44,
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    borderTopWidth: 1,
    borderColor: BORDER,
    paddingTop: 6,
  },
  footerText: { fontSize: 7.5, color: MUTED },
})

/**
 * The sentences under one invoice line (0064). A line written before 0064
 * carries none of the working, and prints none.
 */
const workingLines = (line: InvoicePdfLine, strings: InvoicePdfStrings, locale: Locale): string[] => {
  if (line.kind === "restored") return [strings.working.restored]
  if (line.kind === "midterm") return [strings.working.midterm(String(line.paidMonths ?? "—"))]
  if (line.activeUnits === null) return []
  const out = [
    strings.working.counted({
      units: String(line.activeUnits),
      date: formatDate(line.countedAt ?? line.periodStart, locale),
      rate: money(line.unitRateBaisa, locale),
      subtotal: money(line.monthlySubtotalBaisa ?? line.activeUnits * line.unitRateBaisa, locale),
    }),
  ]
  if (line.archivedUnits !== null) out.push(strings.working.archivedFree(String(line.archivedUnits)))
  if (line.rateSource === "custom") out.push(strings.working.agreedRate)
  if (line.floorApplied && line.floorBaisa !== null)
    out.push(strings.working.minimumApplied(money(line.floorBaisa, locale)))
  if (line.capApplied && line.capBaisa !== null)
    out.push(strings.working.maximumApplied(money(line.capBaisa, locale)))
  if ((line.paidMonths ?? 1) > 1) out.push(strings.working.annual(String(line.paidMonths)))
  if (line.rampActive) {
    if (line.earningUnits !== null && line.totalActiveUnits !== null)
      out.push(strings.working.rampUnits(String(line.earningUnits), String(line.totalActiveUnits)))
    out.push(strings.working.rampSaving(money(line.rampSavingBaisa ?? 0, locale)))
  }
  return out
}

type Layout = {
  rowDir: "row" | "row-reverse"
  startAlign: "left" | "right"
  endAlign: "left" | "right"
}

const money = (baisa: number, locale: Locale) => formatMoney(baisa, locale)

export const InvoiceDocument = ({ locale, strings, data, branding }: Props) => {
  const isAr = locale === "ar"
  const dir: "rtl" | "ltr" = isAr ? "rtl" : "ltr"
  const startAlign: Layout["startAlign"] = isAr ? "right" : "left"
  const endAlign: Layout["endAlign"] = isAr ? "left" : "right"
  const rowDir: Layout["rowDir"] = isAr ? "row-reverse" : "row"

  const billedToName = displayName(data.billedTo.nameEn, data.billedTo.nameAr, locale)

  const billedMeta = [
    data.billedTo.crNumber ? `${strings.crNo}: ${data.billedTo.crNumber}` : null,
    data.billedTo.vatNumber ? `${strings.vatNo}: ${data.billedTo.vatNumber}` : null,
    data.billedTo.address,
  ].filter(Boolean) as string[]

  const periodText = `${formatDate(data.periodStart, locale)} ${"–"} ${formatDate(data.periodEnd, locale)}`

  return (
    <Document title={`${strings.documentTitle} ${data.invoiceNumber}`}>
      <Page size="A4" style={[styles.page, { direction: dir }]} wrap>
        <View style={[styles.brandRule, { backgroundColor: branding.primaryColor }]} fixed />

        {/* Lucent letterhead — the issuer of the bill, discreet wordmark. */}
        <View style={[styles.header, { flexDirection: rowDir }]}>
          <View style={styles.issuerBlock}>
            <Text style={[styles.issuerName, { textAlign: startAlign, color: branding.ink }]}>
              {strings.issuer.name}
            </Text>
            <Text style={[styles.issuerMeta, { textAlign: startAlign }]}>
              {strings.issuer.tagline}
            </Text>
            <Text style={[styles.issuerMeta, { textAlign: startAlign }]}>
              {strings.issuer.contact}
            </Text>
          </View>
        </View>

        {/* Title + the immutable, trigger-assigned invoice number. */}
        <View style={[styles.titleRow, { flexDirection: rowDir }]}>
          <View style={styles.titleBlock}>
            <Text style={[styles.docTitle, { textAlign: startAlign }]}>{strings.documentTitle}</Text>
            <Text style={[styles.docSubtitle, { textAlign: startAlign }]}>
              {strings.documentSubtitle}
            </Text>
          </View>
          <View style={[styles.numberBadge, { borderColor: branding.primaryColor }]}>
            <Text style={[styles.numberLabel, { textAlign: startAlign }]}>{strings.invoiceNo}</Text>
            <Text style={[styles.numberValue, { textAlign: startAlign, color: branding.ink }]}>
              {data.invoiceNumber}
            </Text>
            <Text style={[styles.numberMeta, { textAlign: startAlign }]}>
              {strings.issued}: {formatDate(data.issuedAt, locale)}
            </Text>
            <Text style={[styles.numberMeta, { textAlign: startAlign }]}>
              {strings.due}: {formatDate(data.dueAt, locale)}
            </Text>
          </View>
        </View>

        {/* Billed-to (the office) + billing period. */}
        <View style={[styles.billRow, { flexDirection: rowDir }]}>
          <View style={styles.card}>
            <Text style={[styles.cardHeading, { textAlign: startAlign }]}>{strings.billedTo}</Text>
            <Text style={[styles.cardName, { textAlign: startAlign }]}>{billedToName}</Text>
            {billedMeta.map((line, i) => (
              <Text key={i} style={[styles.cardMeta, { textAlign: startAlign }]}>
                {line}
              </Text>
            ))}
          </View>
          <View style={styles.card}>
            <Text style={[styles.cardHeading, { textAlign: startAlign }]}>{strings.period}</Text>
            <Text style={[styles.cardName, { textAlign: startAlign }]}>{periodText}</Text>
            <Text style={[styles.cardMeta, { textAlign: startAlign }]}>
              {strings.statusLabel(data.status)}
            </Text>
          </View>
        </View>

        {/* One row per product. */}
        <View style={styles.table}>
          <View style={[styles.tHead, { flexDirection: rowDir, backgroundColor: branding.primaryColor }]}>
            <Text style={[styles.tHeadCell, styles.colProduct, { textAlign: startAlign, color: branding.primaryForeground }]}>
              {strings.columns.product}
            </Text>
            <Text style={[styles.tHeadCell, styles.colUnits, { textAlign: endAlign, color: branding.primaryForeground }]}>
              {strings.columns.units}
            </Text>
            <Text style={[styles.tHeadCell, styles.colRate, { textAlign: endAlign, color: branding.primaryForeground }]}>
              {strings.columns.rate}
            </Text>
            <Text style={[styles.tHeadCell, styles.colPeriod, { textAlign: startAlign, color: branding.primaryForeground }]}>
              {strings.columns.period}
            </Text>
            <Text style={[styles.tHeadCell, styles.colAmount, { textAlign: endAlign, color: branding.primaryForeground }]}>
              {strings.columns.amount}
            </Text>
          </View>

          {data.lines.map((line, i) => (
            <View key={i} style={{ backgroundColor: i % 2 === 1 ? ZEBRA : "#ffffff" }} wrap={false}>
            <View style={[styles.tRow, { flexDirection: rowDir }]}>
              <Text style={[styles.tCell, styles.colProduct, { textAlign: startAlign }]}>
                {strings.productLabel(line.product)}
              </Text>
              <Text style={[styles.tCell, styles.colUnits, { textAlign: endAlign }]}>
                {String(line.quantity)}
              </Text>
              <Text style={[styles.tCell, styles.colRate, { textAlign: endAlign }]}>
                {money(line.unitRateBaisa, locale)}
              </Text>
              <Text style={[styles.tCell, styles.colPeriod, { textAlign: startAlign }]}>
                {formatDate(line.periodStart, locale)} – {formatDate(line.periodEnd, locale)}
              </Text>
              <Text style={[styles.tCell, styles.colAmount, { textAlign: endAlign }]}>
                {money(line.amountBaisa, locale)}
              </Text>
            </View>
            {/* 0064: how the line was reached, in the client's language — the
                count and its date, the rate, the archived units (free), and
                the minimum or maximum when one decided the month. */}
            {workingLines(line, strings, locale).map((sentence, j) => (
              <Text key={j} style={[styles.working, { textAlign: startAlign }]}>
                {sentence}
              </Text>
            ))}
            </View>
          ))}
        </View>

        {/* Totals — gross and net capable; tax computes zero (VAT out of scope). */}
        <View style={[styles.totals, { alignItems: isAr ? "flex-start" : "flex-end" }]}>
          <View style={styles.totalsInner}>
            <View style={[styles.totalLine, { flexDirection: rowDir }]}>
              <Text style={styles.totalLabel}>{strings.totals.subtotal}</Text>
              <Text style={styles.totalValue}>{money(data.subtotalBaisa, locale)}</Text>
            </View>
            {data.discountBaisa > 0 ? (
              <View style={[styles.totalLine, { flexDirection: rowDir }]}>
                {/* 0066: the only discount Lucent issues is an annual ramp-up's credit */}
                <Text style={styles.totalLabel}>{strings.totals.rampCredit}</Text>
                <Text style={styles.totalValue}>−{money(data.discountBaisa, locale)}</Text>
              </View>
            ) : null}
            <View style={[styles.totalLine, { flexDirection: rowDir }]}>
              <Text style={styles.totalLabel}>{strings.totals.tax}</Text>
              <Text style={styles.totalValue}>{money(data.taxBaisa, locale)}</Text>
            </View>
            <View style={[styles.grandRow, { flexDirection: rowDir, backgroundColor: branding.primaryColor }]}>
              <Text style={[styles.grandLabel, { color: branding.primaryForeground }]}>
                {strings.totals.total}
              </Text>
              <Text style={[styles.grandValue, { color: branding.primaryForeground }]}>
                {money(data.totalBaisa, locale)}
              </Text>
            </View>
          </View>
        </View>

        <Text style={[styles.note, { textAlign: startAlign }]}>{strings.vatNote}</Text>

        <View style={styles.footer} fixed>
          <Text style={styles.footerText}>{strings.footer.poweredBy}</Text>
          <Text
            style={styles.footerText}
            render={({ pageNumber, totalPages }) => strings.footer.pageLabel(pageNumber, totalPages)}
          />
        </View>
      </Page>
    </Document>
  )
}
