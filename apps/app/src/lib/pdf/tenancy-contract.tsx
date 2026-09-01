import { Document, Page, Text, View, Image, StyleSheet } from "@react-pdf/renderer"

import type { Locale } from "@/i18n/config"
import { formatDate, formatMoney, displayName } from "@/lib/format"

import { PDF_FONT_FAMILY } from "./fonts"
import type { ContractPdfBranding, ContractPdfData } from "./contract-data"
import type { PdfPageOptions } from "./page-options"
import type { ContractPdfStrings } from "./strings"

/**
 * The tenancy contract document (§8.3), bilingual on the office's letterhead.
 *
 * RTL is not a per-string reversal, it is the whole document: `direction` on the
 * page hands Arabic runs to react-pdf's textkit for Unicode bidi ordering and
 * right-alignment, while the registered Arabic OpenType font (see fonts.ts) lets
 * fontkit join and shape the letters. Structural mirroring, which side the logo
 * and the leading edge sit on, is done explicitly with row/row-reverse and
 * computed text alignment rather than leaning on `direction` to flip flex boxes,
 * so the layout is deterministic in both languages.
 *
 * All text arrives pre-translated in `strings`; all money and dates are formatted
 * through lib/format so numerals stay Western (§5) and money is never re-derived
 * from a float (§7, §14 rule 2).
 */

const INK = "#1f2430"
const MUTED = "#6b7280"
const BORDER = "#dfe3e9"
const LEADING = 1.5
const SOFT = "#f5f6f8"

type Props = {
  locale: Locale
  strings: ContractPdfStrings
  data: ContractPdfData
  branding: ContractPdfBranding
  /** Reader-chosen paper/orientation (phase 5, B); portrait A4 when absent. */
  page?: PdfPageOptions
}

const styles = StyleSheet.create({
  // NO lineHeight on the page: an inherited lineHeight reaches the fixed
  // render-prop page-number Text and react-pdf's per-page re-layout of dynamic
  // nodes compounds the multiplier until pdfkit throws "unsupported number" —
  // a contract with a long schedule (an hourly or weekly let) would 500 exactly
  // like the full cheque register did. The leading lives on each flowing text
  // style instead (LEADING), and the footer styles carry none. Same fix as
  // lib/reports/pdf/document.tsx.
  page: {
    paddingTop: 44,
    paddingBottom: 56,
    paddingHorizontal: 44,
    fontFamily: PDF_FONT_FAMILY,
    fontSize: 9.5,
    color: INK,
  },
  brandRule: { height: 3, borderRadius: 2, marginBottom: 14 },
  header: { flexDirection: "row", alignItems: "flex-start", gap: 14, marginBottom: 6 },
  logo: { width: 116, maxHeight: 52, objectFit: "contain" },
  officeName: { fontSize: 15, fontWeight: 600, lineHeight: LEADING },
  officeMeta: { fontSize: 8.5, color: MUTED, marginTop: 2, lineHeight: LEADING },
  titleBlock: { marginTop: 16, marginBottom: 10 },
  docTitle: { fontSize: 17, fontWeight: 600, lineHeight: 1.2, marginBottom: 3 },
  docSubtitle: { fontSize: 10, color: MUTED, lineHeight: LEADING },
  metaRow: { flexDirection: "row", flexWrap: "wrap", gap: 4, marginTop: 8 },
  metaChip: {
    lineHeight: LEADING,
    fontSize: 8.5,
    color: INK,
    backgroundColor: SOFT,
    borderRadius: 3,
    paddingVertical: 2,
    paddingHorizontal: 6,
  },
  notice: {
    lineHeight: LEADING,
    fontSize: 8.5,
    color: MUTED,
    marginTop: 8,
    paddingVertical: 5,
    paddingHorizontal: 8,
    borderWidth: 1,
    borderColor: BORDER,
    borderRadius: 3,
    borderStyle: "dashed",
  },
  section: { marginTop: 14 },
  sectionHeading: {
    lineHeight: LEADING,
    fontSize: 10.5,
    fontWeight: 600,
    paddingBottom: 3,
    marginBottom: 7,
    borderBottomWidth: 1.5,
  },
  twoCol: { flexDirection: "row", gap: 16 },
  col: { flexGrow: 1, flexBasis: 0 },
  partyBox: {
    borderWidth: 1,
    borderColor: BORDER,
    borderRadius: 4,
    padding: 10,
    flexGrow: 1,
    flexBasis: 0,
  },
  partyRole: { fontSize: 8, color: MUTED, marginBottom: 4, lineHeight: LEADING },
  field: { flexDirection: "row", gap: 6, marginBottom: 2 },
  fieldLabel: { fontSize: 9, color: MUTED, width: 96, flexShrink: 0, lineHeight: LEADING },
  fieldValue: { fontSize: 9, flexGrow: 1, flexBasis: 0, lineHeight: LEADING },
  factGrid: { flexDirection: "row", flexWrap: "wrap" },
  fact: { width: "33.33%", marginBottom: 6, paddingRight: 8 },
  factLabel: { fontSize: 8, color: MUTED, lineHeight: LEADING },
  factValue: { fontSize: 9.5, lineHeight: LEADING },
  tableHead: { flexDirection: "row", backgroundColor: SOFT, borderWidth: 1, borderColor: BORDER },
  tableRow: {
    flexDirection: "row",
    borderLeftWidth: 1,
    borderRightWidth: 1,
    borderBottomWidth: 1,
    borderColor: BORDER,
  },
  th: { fontSize: 8, fontWeight: 600, color: MUTED, paddingVertical: 4, paddingHorizontal: 5, lineHeight: LEADING },
  td: { fontSize: 9, paddingVertical: 4, paddingHorizontal: 5, lineHeight: LEADING },
  totalRow: {
    flexDirection: "row",
    borderLeftWidth: 1,
    borderRightWidth: 1,
    borderBottomWidth: 1,
    borderColor: BORDER,
    backgroundColor: SOFT,
  },
  clause: { flexDirection: "row", gap: 6, marginBottom: 5 },
  clauseNum: { fontSize: 9, fontWeight: 600, width: 16, flexShrink: 0, lineHeight: LEADING },
  clauseText: { fontSize: 9, flexGrow: 1, flexBasis: 0, lineHeight: LEADING },
  signRow: { flexDirection: "row", gap: 24, marginTop: 10 },
  signBox: { flexGrow: 1, flexBasis: 0 },
  signRole: { fontSize: 9, fontWeight: 600, marginBottom: 20, lineHeight: LEADING },
  signLine: { borderTopWidth: 1, borderColor: INK, paddingTop: 4 },
  signMeta: { fontSize: 8, color: MUTED, lineHeight: LEADING },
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
 * The document's reading direction, resolved once from the locale and threaded to
 * the sub-components below. They live at module scope, not inside the render body,
 * so react-pdf never sees a fresh component identity per render (which is both a
 * lint rule, react/no-unstable-nested-components, and a real remount cost).
 */
type Layout = {
  rowDir: "row" | "row-reverse"
  startAlign: "left" | "right"
  endAlign: "left" | "right"
  primaryColor: string
}

// Field row: label then value, mirrored as a whole under RTL so the label still
// leads the reading edge.
const Field = ({ l, label, value }: { l: Layout; label: string; value: string }) => (
  <View style={[styles.field, { flexDirection: l.rowDir }]}>
    <Text style={[styles.fieldLabel, { textAlign: l.startAlign }]}>{label}</Text>
    <Text style={[styles.fieldValue, { textAlign: l.startAlign }]}>{value || "-"}</Text>
  </View>
)

const Fact = ({ l, label, value }: { l: Layout; label: string; value: string }) => (
  <View style={styles.fact}>
    <Text style={[styles.factLabel, { textAlign: l.startAlign }]}>{label}</Text>
    <Text style={[styles.factValue, { textAlign: l.startAlign }]}>{value || "-"}</Text>
  </View>
)

const SectionHeading = ({ l, children }: { l: Layout; children: string }) => (
  <Text
    style={[
      styles.sectionHeading,
      { borderBottomColor: l.primaryColor, textAlign: l.startAlign },
    ]}
  >
    {children}
  </Text>
)

export const TenancyContractDocument = ({ locale, strings, data, branding, page }: Props) => {
  const isAr = locale === "ar"
  const dir: "rtl" | "ltr" = isAr ? "rtl" : "ltr"
  const startAlign: Layout["startAlign"] = isAr ? "right" : "left"
  const endAlign: Layout["endAlign"] = isAr ? "left" : "right"
  const rowDir: Layout["rowDir"] = isAr ? "row-reverse" : "row"
  const l: Layout = { rowDir, startAlign, endAlign, primaryColor: branding.primaryColor }

  const officeName = displayName(branding.nameEn, branding.nameAr, locale)
  const tenantName = data.tenant
    ? displayName(data.tenant.nameEn, data.tenant.nameAr, locale)
    : "-"
  const buildingName = data.unit
    ? displayName(data.unit.buildingNameEn, data.unit.buildingNameAr, locale)
    : "-"
  const buildingAddress = data.unit
    ? isAr
      ? data.unit.addressAr || data.unit.addressEn
      : data.unit.addressEn || data.unit.addressAr
    : null

  const depositHeld = Math.max(0, data.depositBaisa - data.depositReturnedBaisa)
  const scheduleTotal = data.schedule.reduce((sum, r) => sum + r.amountBaisa, 0)

  const officeMetaLines = [
    branding.crNumber ? `${strings.parties.cr}: ${branding.crNumber}` : null,
    branding.phone,
    branding.email,
    branding.address,
  ].filter(Boolean) as string[]

  // Column widths for the schedule; declared start-to-end and mirrored by the
  // row direction so the reading order is correct in both languages.
  const cols = { no: "8%", period: "36%", due: "20%", amount: "20%", cheque: "16%" } as const

  return (
    <Document title={`${strings.documentTitle} ${data.contractNumber}`}>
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
            // react-pdf's <Image> is a PDF drawing primitive, not a DOM <img>:
            // its prop type has no `alt`, and a PDF has no alt-text channel, so
            // jsx-a11y/alt-text is a false positive on it. The office identity is
            // already carried as real text in the letterhead beside the logo.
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

        {/* Title, number, status, issue date. */}
        <View style={styles.titleBlock}>
          <Text style={[styles.docTitle, { textAlign: startAlign }]}>{strings.documentTitle}</Text>
          <Text style={[styles.docSubtitle, { textAlign: startAlign }]}>
            {strings.documentSubtitle}
          </Text>
          <View style={[styles.metaRow, { flexDirection: rowDir }]}>
            <Text style={styles.metaChip}>
              {strings.contractNo}: {data.contractNumber}
            </Text>
            <Text style={styles.metaChip}>
              {strings.statusLabel}: {strings.statusValue}
            </Text>
            <Text style={styles.metaChip}>
              {strings.issued}: {formatDate(new Date(), locale)}
            </Text>
          </View>
          {/* The notice is a full-measure paragraph, so it needs the leading edge
              named explicitly. Leaving textAlign off does NOT inherit the Page's
              `direction`: react-pdf resolves a Text's alignment as
              `textAlign || (direction === "rtl" ? "right" : "left")`, but reads
              that direction from the Text's OWN style, and `direction` is not in
              its inheritable-property list — so an unaligned Text falls through
              to "left" even on an RTL page. In Arabic that stranded this notice
              on the left while the title, the chips and every clause below it sat
              on the right. `startAlign` is the same idiom the rest of the document
              already uses. (The meta chips above need no such treatment: they are
              content-sized boxes in a mirrored row, so their internal alignment
              has nothing to push against.) */}
          <Text style={[styles.notice, { textAlign: startAlign }]}>
            {strings.templateNotice}
          </Text>
        </View>

        {/* Parties. */}
        <View style={styles.section}>
          <SectionHeading l={l}>{strings.parties.heading}</SectionHeading>
          <View style={[styles.twoCol, { flexDirection: rowDir }]}>
            <View style={styles.partyBox}>
              <Text style={[styles.partyRole, { textAlign: startAlign }]}>
                {strings.parties.firstParty}
              </Text>
              <Field l={l} label={strings.parties.name} value={officeName} />
              {branding.crNumber ? <Field l={l} label={strings.parties.cr} value={branding.crNumber} /> : null}
              {branding.phone ? <Field l={l} label={strings.parties.phone} value={branding.phone} /> : null}
              {branding.email ? <Field l={l} label={strings.parties.email} value={branding.email} /> : null}
              {branding.address ? (
                <Field l={l} label={strings.parties.address} value={branding.address} />
              ) : null}
            </View>
            <View style={styles.partyBox}>
              <Text style={[styles.partyRole, { textAlign: startAlign }]}>
                {strings.parties.secondParty}
              </Text>
              <Field l={l} label={strings.parties.name} value={tenantName} />
              {data.tenant?.civilId ? (
                <Field l={l} label={strings.parties.civilId} value={data.tenant.civilId} />
              ) : null}
              {data.tenant?.passportNumber ? (
                <Field l={l} label={strings.parties.passport} value={data.tenant.passportNumber} />
              ) : null}
              {data.tenant?.nationality ? (
                <Field l={l} label={strings.parties.nationality} value={data.tenant.nationality} />
              ) : null}
              {data.tenant?.phone ? (
                <Field l={l} label={strings.parties.phone} value={data.tenant.phone} />
              ) : null}
            </View>
          </View>
        </View>

        {/* Property. */}
        <View style={styles.section}>
          <SectionHeading l={l}>{strings.property.heading}</SectionHeading>
          <View style={styles.factGrid}>
            <Fact l={l} label={strings.property.building} value={buildingName} />
            <Fact l={l} label={strings.property.unit} value={data.unit?.unitNumber ?? "-"} />
            <Fact l={l}
              label={strings.property.floor}
              value={data.unit?.floor != null ? String(data.unit.floor) : "-"}
            />
            <Fact l={l} label={strings.property.type} value={strings.property.typeValue || "-"} />
            <Fact l={l}
              label={strings.property.area}
              value={data.unit?.areaSqm != null ? strings.property.areaLabel(data.unit.areaSqm) : "-"}
            />
            <Fact l={l} label={strings.property.address} value={buildingAddress || "-"} />
          </View>
        </View>

        {/* Term and rent. */}
        <View style={styles.section}>
          <SectionHeading l={l}>{strings.term.heading}</SectionHeading>
          <View style={styles.factGrid}>
            <Fact l={l} label={strings.term.start} value={formatDate(data.startDate, locale)} />
            <Fact l={l} label={strings.term.end} value={formatDate(data.endDate, locale)} />
            <Fact l={l} label={strings.term.duration} value={strings.term.durationValue} />
          </View>
        </View>

        <View style={styles.section}>
          <SectionHeading l={l}>{strings.financial.heading}</SectionHeading>
          <View style={styles.factGrid}>
            <Fact l={l}
              label={strings.financial.rent}
              value={`${formatMoney(data.rentBaisa, locale)} ${strings.financial.perMonth}`}
            />
            <Fact l={l} label={strings.financial.frequency} value={strings.financial.frequencyValue} />
            <Fact l={l}
              label={strings.financial.deposit}
              value={
                data.depositReturnedBaisa > 0
                  ? `${formatMoney(depositHeld, locale)} ${strings.financial.depositHeld}`
                  : formatMoney(data.depositBaisa, locale)
              }
            />
          </View>
        </View>

        {/* Payment schedule (read from the generated rent_charges ledger). Kept
            together so the header never orphans at a page break; a term is at
            most twelve periods, which fits within a single page. */}
        <View style={styles.section} wrap={false}>
          <SectionHeading l={l}>{strings.schedule.heading}</SectionHeading>
          {data.schedule.length === 0 ? (
            <Text style={[styles.factLabel, { textAlign: startAlign }]}>{strings.schedule.empty}</Text>
          ) : (
            <View>
              <View style={[styles.tableHead, { flexDirection: rowDir }]} wrap={false}>
                <Text style={[styles.th, { width: cols.no, textAlign: startAlign }]}>
                  {strings.schedule.no}
                </Text>
                <Text style={[styles.th, { width: cols.period, textAlign: startAlign }]}>
                  {strings.schedule.period}
                </Text>
                <Text style={[styles.th, { width: cols.due, textAlign: startAlign }]}>
                  {strings.schedule.dueDate}
                </Text>
                <Text style={[styles.th, { width: cols.amount, textAlign: endAlign }]}>
                  {strings.schedule.amount}
                </Text>
                <Text style={[styles.th, { width: cols.cheque, textAlign: startAlign }]}>
                  {strings.schedule.cheque}
                </Text>
              </View>
              {data.schedule.map((r) => (
                <View key={r.index} style={[styles.tableRow, { flexDirection: rowDir }]} wrap={false}>
                  <Text style={[styles.td, { width: cols.no, textAlign: startAlign }]}>
                    {String(r.index)}
                  </Text>
                  <Text style={[styles.td, { width: cols.period, textAlign: startAlign }]}>
                    {formatDate(r.periodStart, locale)} {strings.schedule.to}{" "}
                    {formatDate(r.periodEnd, locale)}
                  </Text>
                  <Text style={[styles.td, { width: cols.due, textAlign: startAlign }]}>
                    {formatDate(r.dueDate, locale)}
                  </Text>
                  <Text style={[styles.td, { width: cols.amount, textAlign: endAlign }]}>
                    {formatMoney(r.amountBaisa, locale)}
                  </Text>
                  <Text style={[styles.td, { width: cols.cheque, textAlign: startAlign }]}>
                    {r.chequeNumber ?? "-"}
                  </Text>
                </View>
              ))}
              <View style={[styles.totalRow, { flexDirection: rowDir }]} wrap={false}>
                <Text
                  style={[
                    styles.td,
                    { width: `${8 + 36 + 20}%`, fontWeight: 600, textAlign: endAlign },
                  ]}
                >
                  {strings.schedule.total}
                </Text>
                <Text style={[styles.td, { width: cols.amount, fontWeight: 600, textAlign: endAlign }]}>
                  {formatMoney(scheduleTotal, locale)}
                </Text>
                <Text style={[styles.td, { width: cols.cheque }]}> </Text>
              </View>
            </View>
          )}
        </View>

        {/* Municipality registration (§8.3). */}
        <View style={styles.section}>
          <SectionHeading l={l}>{strings.attestation.heading}</SectionHeading>
          <Text style={[styles.factValue, { textAlign: startAlign }]}>
            {strings.attestation.statusText}
            {data.attestationNumber ? ` · ${strings.attestation.number}: ${data.attestationNumber}` : ""}
          </Text>
        </View>

        {/* Standard clauses (template). */}
        <View style={styles.section}>
          <SectionHeading l={l}>{strings.clauses.heading}</SectionHeading>
          {strings.clauses.items.map((clause, i) => (
            <View key={i} style={[styles.clause, { flexDirection: rowDir }]}>
              <Text style={[styles.clauseNum, { textAlign: startAlign }]}>{String(i + 1)}.</Text>
              <Text style={[styles.clauseText, { textAlign: startAlign }]}>{clause}</Text>
            </View>
          ))}
        </View>

        {/* Signatures. */}
        <View style={styles.section} wrap={false}>
          <SectionHeading l={l}>{strings.signatures.heading}</SectionHeading>
          <View style={[styles.signRow, { flexDirection: rowDir }]}>
            <View style={styles.signBox}>
              <Text style={[styles.signRole, { textAlign: startAlign }]}>
                {strings.signatures.firstParty}
              </Text>
              <View style={styles.signLine}>
                <Text style={[styles.signMeta, { textAlign: startAlign }]}>
                  {strings.signatures.signature} / {strings.signatures.date}
                </Text>
              </View>
            </View>
            <View style={styles.signBox}>
              <Text style={[styles.signRole, { textAlign: startAlign }]}>
                {strings.signatures.secondParty}
              </Text>
              <View style={styles.signLine}>
                <Text style={[styles.signMeta, { textAlign: startAlign }]}>
                  {strings.signatures.signature} / {strings.signatures.date}
                </Text>
              </View>
            </View>
          </View>
        </View>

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
