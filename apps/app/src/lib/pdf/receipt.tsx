import { Document, Page, Text, View, Image, StyleSheet } from "@react-pdf/renderer"

import type { Locale } from "@/i18n/config"
import { formatDate, formatMoney, displayName } from "@/lib/format"

import { PDF_FONT_FAMILY } from "./fonts"
import type { PdfPageOptions } from "./page-options"
import type { ReceiptPdfBranding, ReceiptPdfData } from "./receipt-data"
import type { ReceiptPdfStrings } from "./receipt-strings"

/**
 * The numbered payment receipt (§8.5), on the office's letterhead and in the
 * tenant's language. The offices this replaces write receipts from a carbon
 * book, so this must read like a proper receipt a tenant would keep, not a data
 * dump: a clear letterhead, the immutable receipt number, one prominent amount,
 * and a plain statement of what was received, how, and for which period.
 *
 * RTL is handled exactly as the tenancy contract (the proven approach, §5):
 * `direction` on the Page hands Arabic runs to react-pdf's textkit for Unicode
 * bidi ordering and right-alignment, the registered IBM Plex Sans Arabic
 * OpenType font lets fontkit join and shape the letters, and structural
 * mirroring (which side the logo and the leading edge sit on) is done
 * explicitly with row/row-reverse and computed textAlign rather than leaning on
 * `direction` to flip flex boxes. Money and dates go through lib/format so
 * numerals stay Western and money is never re-derived from a float.
 */

const INK = "#1f2430"
const MUTED = "#6b7280"
const BORDER = "#dfe3e9"

type Props = {
  locale: Locale
  strings: ReceiptPdfStrings
  data: ReceiptPdfData
  branding: ReceiptPdfBranding
  /** Reader-chosen paper/orientation (phase 5, B); portrait A4 when absent. */
  page?: PdfPageOptions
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
  header: { flexDirection: "row", alignItems: "flex-start", gap: 14, marginBottom: 6 },
  logo: { width: 116, maxHeight: 52, objectFit: "contain" },
  // Explicit leading + a small gap below: Arabic descenders (ر، ي) reach well
  // under the baseline, and react-pdf's default line box lets the first meta
  // line (the CR number) strike through them without it.
  officeName: { fontSize: 15, fontWeight: 600, lineHeight: 1.4, marginBottom: 3 },
  officeMeta: { fontSize: 8.5, color: MUTED, marginTop: 2 },

  // Title row: the document title on the leading edge, the receipt number badge
  // on the trailing edge so the number a tenant quotes is the eye's anchor.
  titleRow: { flexDirection: "row", alignItems: "flex-start", marginTop: 18, marginBottom: 6 },
  titleBlock: { flexGrow: 1, flexBasis: 0 },
  docTitle: { fontSize: 18, fontWeight: 600, lineHeight: 1.2, marginBottom: 3 },
  docSubtitle: { fontSize: 10, color: MUTED },
  numberBadge: {
    borderWidth: 1,
    borderRadius: 5,
    paddingVertical: 6,
    paddingHorizontal: 12,
    minWidth: 150,
  },
  numberLabel: { fontSize: 8, color: MUTED, marginBottom: 2 },
  numberValue: { fontSize: 15, fontWeight: 600 },
  numberIssued: { fontSize: 8, color: MUTED, marginTop: 3 },

  // The amount: one prominent tinted band, the single most important figure on
  // the page.
  amountBand: {
    marginTop: 12,
    marginBottom: 4,
    borderRadius: 6,
    padding: 14,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  // Colour is applied inline from the contrast-resolved brand foreground, never
  // assumed white: a pale brand fill needs dark ink to stay readable (§6).
  amountThanks: { fontSize: 10, opacity: 0.92, maxWidth: "58%" },
  amountFigure: { fontSize: 22, fontWeight: 600 },

  section: { marginTop: 16 },
  sectionHeading: {
    fontSize: 10.5,
    fontWeight: 600,
    paddingBottom: 3,
    marginBottom: 8,
    borderBottomWidth: 1.5,
  },
  twoCol: { flexDirection: "row", gap: 16 },
  card: {
    borderWidth: 1,
    borderColor: BORDER,
    borderRadius: 4,
    padding: 12,
    flexGrow: 1,
    flexBasis: 0,
  },
  field: { flexDirection: "row", gap: 6, marginBottom: 4 },
  fieldLabel: { fontSize: 9, color: MUTED, width: 104, flexShrink: 0 },
  fieldValue: { fontSize: 9.5, flexGrow: 1, flexBasis: 0 },
  signRow: { flexDirection: "row", gap: 24, marginTop: 28 },
  signBox: { flexGrow: 1, flexBasis: 0 },
  signLine: { borderTopWidth: 1, borderColor: INK, paddingTop: 4 },
  signMeta: { fontSize: 8, color: MUTED },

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
 * Reading direction resolved once from the locale and threaded to the module
 * scope sub-components (they live outside the render body so react-pdf never
 * sees a fresh component identity per render, avoiding both the lint rule and a
 * real remount cost).
 */
type Layout = {
  isAr: boolean
  rowDir: "row" | "row-reverse"
  startAlign: "left" | "right"
  endAlign: "left" | "right"
  primaryColor: string
}

/**
 * Bidi guard for a value-only text run. react-pdf resolves each <Text> run's
 * base direction from its own first strong character, not from the Page's
 * `direction`, so an Arabic value that STARTS with a digit ("14 أغسطس 2026")
 * is laid out LTR and prints garbled ("أغسطس 2026 14") — while the issued
 * line, whose run begins with an Arabic label, orders correctly. A leading
 * U+200F (Right-to-Left Mark) is an invisible strong-RTL character that
 * anchors the run to the document direction; it renders as nothing in either
 * font, so it is safe on every value.
 */
const RLM = "\u200F"

const bidiValue = (l: Layout, value: string) =>
  l.isAr && value ? RLM + value : value

const Field = ({ l, label, value }: { l: Layout; label: string; value: string }) => (
  <View style={[styles.field, { flexDirection: l.rowDir }]}>
    <Text style={[styles.fieldLabel, { textAlign: l.startAlign }]}>{label}</Text>
    <Text
      style={[
        styles.fieldValue,
        { textAlign: l.startAlign, direction: l.isAr ? "rtl" : "ltr" },
      ]}
    >
      {bidiValue(l, value) || "-"}
    </Text>
  </View>
)

const SectionHeading = ({ l, children }: { l: Layout; children: string }) => (
  <Text
    style={[styles.sectionHeading, { borderBottomColor: l.primaryColor, textAlign: l.startAlign }]}
  >
    {children}
  </Text>
)

export const ReceiptDocument = ({ locale, strings, data, branding, page }: Props) => {
  const isAr = locale === "ar"
  const dir: "rtl" | "ltr" = isAr ? "rtl" : "ltr"
  const startAlign: Layout["startAlign"] = isAr ? "right" : "left"
  const endAlign: Layout["endAlign"] = isAr ? "left" : "right"
  const rowDir: Layout["rowDir"] = isAr ? "row-reverse" : "row"
  const l: Layout = { isAr, rowDir, startAlign, endAlign, primaryColor: branding.primaryColor }

  const officeName = displayName(branding.nameEn, branding.nameAr, locale)
  const tenantName = data.tenant
    ? displayName(data.tenant.nameEn, data.tenant.nameAr, locale)
    : "-"
  const buildingName = data.unit
    ? displayName(data.unit.buildingNameEn, data.unit.buildingNameAr, locale)
    : "-"

  const officeMetaLines = [
    branding.crNumber ? `${strings.officeCr}: ${branding.crNumber}` : null,
    branding.vatNumber ? `${strings.officeVat}: ${branding.vatNumber}` : null,
    branding.phone,
    branding.email,
    branding.address,
  ].filter(Boolean) as string[]

  const hasReference =
    (data.method === "bank_transfer" ||
      data.method === "card" ||
      data.method === "online" ||
      data.method === "cheque") &&
    !!data.reference

  const settledValue = data.settled
    ? `${formatDate(data.settled.periodStart, locale)} ${strings.details.to} ${formatDate(
        data.settled.periodEnd,
        locale
      )}`
    : null

  return (
    <Document title={`${strings.documentTitle} ${data.receiptNumber}`}>
      <Page
        size={page?.size ?? "A4"}
        orientation={page?.orientation ?? "portrait"}
        style={[styles.page, { direction: dir }]}
        wrap
      >
        <View style={[styles.brandRule, { backgroundColor: branding.primaryColor }]} fixed />

        {/* Letterhead: logo on the leading edge, office identity beside it. */}
        <View style={[styles.header, { flexDirection: rowDir }]}>
          {branding.logoDataUrl ? (
            // react-pdf's <Image> is a PDF drawing primitive, not a DOM <img>: it
            // has no alt channel, so jsx-a11y/alt-text is a false positive. The
            // office identity is carried as real text beside it.
            // eslint-disable-next-line jsx-a11y/alt-text
            <Image src={branding.logoDataUrl} style={styles.logo} />
          ) : null}
          <View style={{ flexGrow: 1, flexBasis: 0 }}>
            <Text style={[styles.officeName, { textAlign: startAlign }]}>{officeName}</Text>
            {officeMetaLines.map((line, i) => (
              <Text key={i} style={[styles.officeMeta, { textAlign: startAlign }]}>
                {line}
              </Text>
            ))}
          </View>
        </View>

        {/* Title + the immutable, trigger-assigned receipt number badge. */}
        <View style={[styles.titleRow, { flexDirection: rowDir }]}>
          <View style={styles.titleBlock}>
            <Text style={[styles.docTitle, { textAlign: startAlign }]}>
              {strings.documentTitle}
            </Text>
            <Text style={[styles.docSubtitle, { textAlign: startAlign }]}>
              {strings.documentSubtitle}
            </Text>
          </View>
          <View style={[styles.numberBadge, { borderColor: branding.primaryColor }]}>
            <Text style={[styles.numberLabel, { textAlign: startAlign }]}>
              {strings.receiptNo}
            </Text>
            <Text style={[styles.numberValue, { textAlign: startAlign, color: branding.ink }]}>
              {data.receiptNumber}
            </Text>
            <Text style={[styles.numberIssued, { textAlign: startAlign }]}>
              {strings.issued}: {formatDate(data.receivedAt, locale)}
            </Text>
          </View>
        </View>

        {/* The amount: the one figure the tenant is here for. */}
        <View style={[styles.amountBand, { flexDirection: rowDir, backgroundColor: branding.primaryColor }]}>
          <Text style={[styles.amountThanks, { textAlign: startAlign, color: branding.primaryForeground }]}>
            {strings.receivedWithThanks}
          </Text>
          <Text style={[styles.amountFigure, { color: branding.primaryForeground }]}>
            {formatMoney(data.amountBaisa, locale)}
          </Text>
        </View>

        {/* Who paid, and the payment particulars, side by side. */}
        <View style={styles.section}>
          <View style={[styles.twoCol, { flexDirection: rowDir }]}>
            <View style={styles.card}>
              <SectionHeading l={l}>{strings.from.heading}</SectionHeading>
              <Field l={l} label={strings.from.tenant} value={tenantName} />
              <Field l={l} label={strings.from.contract} value={data.contractNumber} />
              <Field l={l} label={strings.from.building} value={buildingName} />
              <Field l={l} label={strings.from.unit} value={data.unit?.unitNumber ?? "-"} />
            </View>
            <View style={styles.card}>
              <SectionHeading l={l}>{strings.details.heading}</SectionHeading>
              <Field
                l={l}
                label={strings.details.amount}
                value={formatMoney(data.amountBaisa, locale)}
              />
              <Field l={l} label={strings.details.method} value={strings.details.methodValue} />
              {hasReference ? (
                <Field l={l} label={strings.details.reference} value={data.reference ?? "-"} />
              ) : null}
              <Field
                l={l}
                label={strings.details.receivedOn}
                value={formatDate(data.receivedAt, locale)}
              />
              {data.receivedByName ? (
                <Field l={l} label={strings.details.receivedBy} value={data.receivedByName} />
              ) : null}
              {settledValue ? (
                <Field l={l} label={strings.details.settled} value={settledValue} />
              ) : null}
              {data.settled ? (
                <Field
                  l={l}
                  label={strings.details.dueDate}
                  value={formatDate(data.settled.dueDate, locale)}
                />
              ) : null}
            </View>
          </View>
        </View>

        {/* Received-by signature line: a receipt is a document the office issues. */}
        <View style={[styles.signRow, { flexDirection: rowDir }]}>
          <View style={styles.signBox} />
          <View style={styles.signBox}>
            <View style={styles.signLine}>
              <Text style={[styles.signMeta, { textAlign: startAlign }]}>
                {officeName}
              </Text>
            </View>
          </View>
        </View>

        {/* §6, §8.15: the one discreet Lucent mark a PDF is allowed to carry. */}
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
