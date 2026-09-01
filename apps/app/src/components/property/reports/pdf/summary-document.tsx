import {
  Circle,
  Document,
  Image,
  Page,
  Path,
  Polyline,
  StyleSheet,
  Svg,
  Text,
  View,
} from "@react-pdf/renderer"

import type { Locale } from "@/i18n/config"
import { PDF_FONT_FAMILY } from "@/lib/pdf/fonts"
import type { PdfPageOptions } from "@/lib/pdf/page-options"
import type { ReportBranding } from "@/lib/reports/branding"
import type { ReportStrings } from "@/lib/reports/strings"

/**
 * THE SUMMARY REPORT AS PRINTABLE PAPER (founder note 66): "printable papers
 * that contain the summary of everything … all in charts view, pie, bar,
 * progress, line." One document on the office letterhead — the same brand
 * rule, logo block, meta column and discreet Lucent footer as the tabular
 * ReportDocument — whose body is the summary band redrawn for print:
 *
 *   · the four HEADLINE figures in the reports' own key-figure band,
 *   · the collections trend as a grouped BAR chart,
 *   · the expense mix as a DONUT with a figure legend,
 *   · occupancy as a trend LINE plus PROGRESS bars per building,
 *   · the cheque pipeline as a proportional bar over its status legend,
 *   · the rent-roll totals closing the sheet.
 *
 * HOW THE CHARTS ARE DRAWN. react-pdf has no chart layer, so every mark here
 * is built from what its renderer actually supports: bars and progress rails
 * are plain Views with backgroundColor (the same trick the letterhead's brand
 * rule uses — a filled box is the most stable thing pdfkit draws), and only
 * the shapes a box cannot make — the donut's arcs, the trend line — use the
 * renderer's own <Svg> primitives (Path/Polyline/Circle, supported since v3).
 * No text ever sits inside an Svg: labels are ordinary <Text> beside or over
 * the shape, so Arabic shaping keeps working (textkit shapes Text, not SVG).
 *
 * COLOURS (note 65): the chart fills are the dashboard's own --series-1..4
 * pastels, at the exact 42%-into-white mix the screen's `soft()` computes —
 * pre-mixed to hex here because a PDF has no CSS custom properties to read.
 * The pastels are decorative by the same contract as on screen: every figure
 * a reader must trust is beside the mark as real text in the measured print
 * inks. The one brand-fed hue is the letterhead's own (branding.ink for the
 * trend line and progress fills). Paper parts company with the screen on that
 * one mark and knowingly: the screen's occupancy line is the sage pastel
 * `--series-1-soft` now (founder, this round — an occupancy line may not read
 * as a warning), but print has no card to sit a pastel against and a 1.5pt
 * hairline at 1.65:1 would not survive a laser printer or a photocopy. The
 * paper keeps the letterhead ink, which is the same choice every other line
 * on this document already makes.
 *
 * RTL exactly as ReportDocument: `direction` on the Page for textkit, and
 * structural mirroring (row-reverse, computed textAlign) for layout. The time
 * axes stay left-to-right in both languages — the same convention that keeps
 * digits Western on every Lucent paper.
 */

/* The screen's `soft(n)` = color-mix(in oklab, var(--series-N) 42%, white),
   resolved against the light-palette series hexes in globals.css
   (#5e8d77 / #a07406 / #c8745a / #9860a6). If globals.css moves the series,
   move these too — the same maintenance note the BrandPreview carries. */
const SERIES_SOFT = ["#bccfc5", "#d6c497", "#e8c6ba", "#d3bcda"] as const

const seriesSoft = (n: number) => SERIES_SOFT[n % SERIES_SOFT.length]

const INK = "#1f2430"
const MUTED = "#6b7280"
const FAINT = "#9aa1ac"
const HAIRLINE = "#e6e9ef"
const TRACK = "#eef0f3"
const LEADING = 1.45

/* Page boxes in pt, so the SVG charts can be given real numbers: react-pdf
   cannot size an <Svg> from flex, only Views. Content = page − 2×40 padding. */
const PAGE_PT: Record<"A4" | "LETTER", { portrait: number; landscape: number }> = {
  A4: { portrait: 595.28, landscape: 841.89 },
  LETTER: { portrait: 612, landscape: 792 },
}

export type SummaryPdfModel = {
  title: string
  meta: { label: string; value: string }[]
  headline: { label: string; value: string }[]
  /** Shown in place of a chart whose source has no rows yet. */
  empty: string
  collections: {
    heading: string
    statLabel: string
    stat: string
    legend: { collected: string; expected: string }
    points: { label: string; expectedBaisa: number; collectedBaisa: number }[]
  }
  expenses: {
    heading: string
    windowNote: string
    totalLabel: string
    total: string
    groups: { label: string; amountBaisa: number; amount: string }[]
  }
  occupancy: {
    heading: string
    now: string | null
    trend: { label: string; percent: number }[]
    byBuildingHeading: string
    buildings: { name: string; occupied: number; total: number }[]
  }
  cheques: {
    heading: string
    countLabel: string
    count: number
    totalAmount: string
    groups: { label: string; count: number; amount: string; value: number }[]
  }
  rentRoll: {
    heading: string
    figures: { label: string; value: string }[]
  }
  /** The lost-revenue formula, stated on the paper like the vacancy report. */
  note: string
}

type Layout = {
  isAr: boolean
  rowDir: "row" | "row-reverse"
  startAlign: "left" | "right"
  endAlign: "left" | "right"
  ink: string
}

const styles = StyleSheet.create({
  /* NO lineHeight on the page — the fixed footer's render-prop page number
     must never inherit one (see ReportDocument's history: the compounding
     multiplier 500'd the cheque register). Leading rides each text style. */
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
  officeName: { fontSize: 13, fontWeight: 600, lineHeight: 1.4, marginBottom: 3 },
  officeMeta: { fontSize: 7.5, color: MUTED, marginTop: 1.5, lineHeight: LEADING },

  titleRow: { flexDirection: "row", alignItems: "flex-end", marginTop: 18 },
  titleBlock: { flexGrow: 1, flexBasis: 0 },
  docTitle: { fontSize: 18, fontWeight: 600, lineHeight: 1.15 },
  metaBlock: { minWidth: 180 },
  metaLine: { fontSize: 8, color: MUTED, marginTop: 1.5, lineHeight: LEADING },
  metaValue: { color: INK, fontWeight: 600 },

  /* The Arabic masthead stacks rather than mirrors — the same correction the
     tabular ReportDocument carries, and for the same reason (see the render
     comment). `alignItems: stretch` overrides titleRow's `flex-end`, which is a
     CROSS-axis rule: it means "share a baseline" while the axis is horizontal,
     but "shrink to content width" once the column turns it vertical. Stretch
     gives the title and the meta one shared measure so they align to the same
     right margin. titleBlock's `flexGrow: 1, flexBasis: 0` is left alone — in a
     column of auto height there is no free space to resolve a basis against, so
     those props are inert once stacked. */
  titleColumn: { flexDirection: "column", alignItems: "stretch" },
  /* Stacked, the title block must size to its own content: the row form's
     `flexGrow: 1, flexBasis: 0` claims free space along the main axis, and on
     a vertical axis inside an auto-height parent that resolves to zero — the
     meta then printed on top of the title (seen in the Arabic rent roll). */
  titleBlockStacked: { flexGrow: 0, flexBasis: "auto" },
  /* The breathing room the meta had for free while it sat beside the title. */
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
  figureLabel: {
    fontSize: 7,
    color: MUTED,
    textTransform: "uppercase",
    letterSpacing: 0.4,
    lineHeight: LEADING,
  },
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
  /* Filled 1pt rectangles, never CSS borders (the pdfkit fragility the
     tabular document records). */
  hairline: { height: 1, backgroundColor: HAIRLINE, marginBottom: 3 },

  stat: { fontSize: 13, fontWeight: 600, lineHeight: LEADING },
  statLabel: { fontSize: 7, color: MUTED, lineHeight: LEADING },

  legendRow: { flexDirection: "row", alignItems: "center", gap: 10, marginTop: 2 },
  legendItem: { flexDirection: "row", alignItems: "center", gap: 3 },
  legendSwatch: { width: 7, height: 7, borderRadius: 2 },
  legendText: { fontSize: 7.5, color: MUTED, lineHeight: LEADING },

  axisLabel: { fontSize: 6.5, color: FAINT, lineHeight: 1.2 },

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

/* ── the grouped bar chart (collections) ─────────────────────────────────── */

const BAR_CHART_H = 96

const CollectionsBars = ({
  l,
  data,
}: {
  l: Layout
  data: SummaryPdfModel["collections"]
}) => {
  const max = Math.max(
    ...data.points.map((p) => Math.max(p.expectedBaisa, p.collectedBaisa)),
    1
  )
  const h = (v: number) => Math.max(v > 0 ? 2 : 0, (v / max) * BAR_CHART_H)

  return (
    <View>
      {/* One column per month: the two bars side by side over the label —
          collected first, in the screen's own series order. */}
      <View style={{ flexDirection: "row", gap: 3, alignItems: "flex-end" }}>
        {data.points.map((p, i) => (
          <View key={i} style={{ flexGrow: 1, flexBasis: 0 }}>
            <View
              style={{
                height: BAR_CHART_H,
                flexDirection: "row",
                alignItems: "flex-end",
                justifyContent: "center",
                gap: 1.5,
              }}
            >
              <View
                style={{
                  width: "38%",
                  height: h(p.collectedBaisa),
                  backgroundColor: seriesSoft(0),
                  borderTopLeftRadius: 2,
                  borderTopRightRadius: 2,
                }}
              />
              <View
                style={{
                  width: "38%",
                  height: h(p.expectedBaisa),
                  backgroundColor: seriesSoft(1),
                  borderTopLeftRadius: 2,
                  borderTopRightRadius: 2,
                }}
              />
            </View>
            <Text style={[styles.axisLabel, { textAlign: "center", marginTop: 2 }]}>
              {p.label}
            </Text>
          </View>
        ))}
      </View>
      {/* The baseline, drawn as a filled rule under the columns. */}
      <View
        style={{
          position: "absolute",
          left: 0,
          right: 0,
          top: BAR_CHART_H - 1,
          height: 1,
          backgroundColor: HAIRLINE,
        }}
      />
      <View style={[styles.legendRow, { flexDirection: l.rowDir, marginTop: 5 }]}>
        <View style={[styles.legendItem, { flexDirection: l.rowDir }]}>
          <View style={[styles.legendSwatch, { backgroundColor: seriesSoft(0) }]} />
          <Text style={styles.legendText}>{data.legend.collected}</Text>
        </View>
        <View style={[styles.legendItem, { flexDirection: l.rowDir }]}>
          <View style={[styles.legendSwatch, { backgroundColor: seriesSoft(1) }]} />
          <Text style={styles.legendText}>{data.legend.expected}</Text>
        </View>
      </View>
    </View>
  )
}

/* ── the donut (expense mix) ─────────────────────────────────────────────── */

const DONUT = 108
const DONUT_R = 40
const DONUT_STROKE = 15

const polar = (deg: number, r: number): [number, number] => {
  const rad = ((deg - 90) * Math.PI) / 180
  return [DONUT / 2 + r * Math.cos(rad), DONUT / 2 + r * Math.sin(rad)]
}

const arcPath = (startDeg: number, endDeg: number): string => {
  const [sx, sy] = polar(startDeg, DONUT_R)
  const [ex, ey] = polar(endDeg, DONUT_R)
  const large = endDeg - startDeg > 180 ? 1 : 0
  return `M ${sx.toFixed(2)} ${sy.toFixed(2)} A ${DONUT_R} ${DONUT_R} 0 ${large} 1 ${ex.toFixed(2)} ${ey.toFixed(2)}`
}

const ExpenseDonut = ({ groups }: { groups: SummaryPdfModel["expenses"]["groups"] }) => {
  const total = groups.reduce((sum, g) => sum + g.amountBaisa, 0)
  if (total <= 0) return null

  /* One category owns the ring: an arc whose start equals its end is a zero-
     length path, so the full circle is drawn as the circle it is. */
  const parts = groups.filter((g) => g.amountBaisa > 0)
  if (parts.length === 1) {
    return (
      <Svg width={DONUT} height={DONUT} viewBox={`0 0 ${DONUT} ${DONUT}`}>
        <Circle
          cx={DONUT / 2}
          cy={DONUT / 2}
          r={DONUT_R}
          fill="none"
          stroke={seriesSoft(groups.indexOf(parts[0]))}
          strokeWidth={DONUT_STROKE}
        />
      </Svg>
    )
  }

  /* 1.5° of air between wedges — the 2px surface gap of the screen's marks,
     spent as angle. Slices too thin to give it up keep their full sweep. */
  const sweepOf = (g: (typeof parts)[number]) => (g.amountBaisa / total) * 360
  const wedges = parts.map((g, i) => {
    const angle = parts.slice(0, i).reduce((sum, p) => sum + sweepOf(p), 0)
    const sweep = sweepOf(g)
    const pad = sweep > 6 ? 1.5 : 0
    return {
      colour: seriesSoft(groups.indexOf(g)),
      start: angle + pad,
      end: angle + sweep - pad,
    }
  })

  return (
    <Svg width={DONUT} height={DONUT} viewBox={`0 0 ${DONUT} ${DONUT}`}>
      {wedges.map((w, i) => (
        <Path
          key={i}
          d={arcPath(w.start, w.end)}
          fill="none"
          stroke={w.colour}
          strokeWidth={DONUT_STROKE}
          strokeLinecap="butt"
        />
      ))}
    </Svg>
  )
}

/* ── the trend line (occupancy) ──────────────────────────────────────────── */

const LINE_H = 64

const OccupancyLine = ({
  l,
  width,
  trend,
}: {
  l: Layout
  width: number
  trend: SummaryPdfModel["occupancy"]["trend"]
}) => {
  if (trend.length < 2) return null
  const pad = 3
  const x = (i: number) => pad + (i / (trend.length - 1)) * (width - pad * 2)
  const y = (pct: number) => pad + (1 - pct / 100) * (LINE_H - pad * 2)
  const points = trend.map((p, i) => `${x(i).toFixed(2)},${y(p.percent).toFixed(2)}`)

  return (
    <View>
      <Svg width={width} height={LINE_H} viewBox={`0 0 ${width} ${LINE_H}`}>
        <Polyline
          points={points.join(" ")}
          fill="none"
          stroke={l.ink}
          strokeWidth={1.5}
          strokeLinejoin="round"
          strokeLinecap="round"
        />
        {trend.map((p, i) => (
          <Circle key={i} cx={x(i)} cy={y(p.percent)} r={1.6} fill={l.ink} />
        ))}
      </Svg>
      <View style={styles.hairline} />
      {/* First and last month name the axis; the exact figures live in the
          vacancy report the screen links to. Physical LTR like the plot. */}
      <View style={{ flexDirection: "row", justifyContent: "space-between" }}>
        <Text style={styles.axisLabel}>{trend[0].label}</Text>
        <Text style={styles.axisLabel}>{trend[trend.length - 1].label}</Text>
      </View>
    </View>
  )
}

/* ── the progress rail (occupancy per building, and any part-to-whole) ───── */

const ProgressRail = ({ l, share }: { l: Layout; share: number }) => (
  <View
    style={{
      height: 5,
      borderRadius: 2.5,
      backgroundColor: TRACK,
      overflow: "hidden",
      flexDirection: l.rowDir,
    }}
  >
    <View
      style={{
        width: `${Math.max(0, Math.min(100, share * 100)).toFixed(1)}%`,
        height: 5,
        borderRadius: 2.5,
        backgroundColor: l.ink,
      }}
    />
  </View>
)

/* ── the proportional status bar (cheque pipeline) ───────────────────────── */

const ChequeBar = ({
  l,
  groups,
}: {
  l: Layout
  groups: SummaryPdfModel["cheques"]["groups"]
}) => {
  const parts = groups.filter((g) => g.value > 0)
  if (parts.length === 0) return null
  return (
    <View style={{ flexDirection: l.rowDir, gap: 2, marginTop: 2 }}>
      {parts.map((g) => (
        <View
          key={g.label}
          style={{
            flexGrow: g.value,
            flexBasis: 0,
            minWidth: 3,
            height: 8,
            borderRadius: 4,
            backgroundColor: seriesSoft(groups.indexOf(g)),
          }}
        />
      ))}
    </View>
  )
}

/* ── small shared pieces ─────────────────────────────────────────────────── */

const SectionHeading = ({ l, children }: { l: Layout; children: string }) => (
  <>
    <Text style={[styles.sectionHeading, { textAlign: l.startAlign }]}>{children}</Text>
    <View style={styles.hairline} />
  </>
)

const LegendFigureRow = ({
  l,
  swatch,
  label,
  count,
  amount,
}: {
  l: Layout
  swatch: string
  label: string
  count?: string
  amount: string
}) => (
  <View
    style={{
      flexDirection: l.rowDir,
      alignItems: "center",
      gap: 5,
      marginTop: 3,
    }}
  >
    <View style={[styles.legendSwatch, { backgroundColor: swatch }]} />
    <Text
      style={{
        fontSize: 8,
        color: INK,
        flexGrow: 1,
        flexBasis: 0,
        lineHeight: LEADING,
        textAlign: l.startAlign,
      }}
    >
      {label}
      {count ? `  ·  ${count}` : ""}
    </Text>
    <Text style={{ fontSize: 8, fontWeight: 600, color: INK, lineHeight: LEADING }}>
      {amount}
    </Text>
  </View>
)

/* ── the document ────────────────────────────────────────────────────────── */

export const SummaryReportDocument = ({
  locale,
  model,
  branding,
  strings,
  page,
}: {
  locale: Locale
  model: SummaryPdfModel
  branding: ReportBranding
  strings: ReportStrings
  page?: PdfPageOptions
}) => {
  const isAr = locale === "ar"
  const dir: "rtl" | "ltr" = isAr ? "rtl" : "ltr"
  const l: Layout = {
    isAr,
    rowDir: isAr ? "row-reverse" : "row",
    startAlign: isAr ? "right" : "left",
    endAlign: isAr ? "left" : "right",
    ink: branding.ink,
  }

  const size = page?.size ?? "A4"
  const orientation = page?.orientation ?? "portrait"
  const contentW = PAGE_PT[size][orientation] - 80
  /* The two-column row: donut column and occupancy column part the content
     width with a 14pt gutter; the line chart gets its column's real number. */
  const colW = (contentW - 14) / 2

  const officeMeta = [
    branding.crNumber ? `CR ${branding.crNumber}` : null,
    branding.vatNumber ? `VAT ${branding.vatNumber}` : null,
    branding.phone,
    branding.email,
    branding.address,
  ].filter(Boolean) as string[]

  return (
    <Document title={`${model.title} — ${branding.officeName}`}>
      <Page size={size} orientation={orientation} style={[styles.page, { direction: dir }]} wrap>
        <View style={[styles.brandRule, { backgroundColor: branding.primaryColor }]} fixed />

        {/* Letterhead — the tabular reports' own, unchanged. */}
        <View style={[styles.header, { flexDirection: l.rowDir }]}>
          {branding.logoDataUrl ? (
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

        {/* Title + meta (scope, prepared on).
            English keeps the two-column masthead: title on the leading edge,
            meta end-aligned against the right margin. Arabic stacks instead of
            mirroring, because mirroring drives the meta block into the opposite
            half of the sheet and `endAlign` then pins the scope and the prepared-on
            date to the far LEFT margin, while the office, the title and every
            figure below sit on the right — the dates end up reading as strays
            rather than as this document's own header. Stacked, the masthead
            descends the right edge as one column: title, then the meta lines
            directly beneath it, all on `startAlign`. The English row is
            untouched. */}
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

        {/* The headline band — the band's ROW 1, in the reports' figure dress. */}
        {model.headline.length > 0 ? (
          <View style={[styles.figuresRow, { flexDirection: l.rowDir }]}>
            {model.headline.map((f, i) => (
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

        {/* Collections trend — the hero bar chart. wrap={false}: a chart cut
            across a page break is not a chart. */}
        <View style={styles.section} wrap={false}>
          <SectionHeading l={l}>{model.collections.heading}</SectionHeading>
          {model.collections.points.length === 0 ? (
            <Text style={[styles.emptyNote, { textAlign: l.startAlign }]}>{model.empty}</Text>
          ) : (
            <>
              <View
                style={{
                  flexDirection: l.rowDir,
                  alignItems: "flex-end",
                  justifyContent: "space-between",
                  marginBottom: 6,
                }}
              >
                <View>
                  <Text style={[styles.stat, { color: l.ink, textAlign: l.startAlign }]}>
                    {model.collections.stat}
                  </Text>
                  <Text style={[styles.statLabel, { textAlign: l.startAlign }]}>
                    {model.collections.statLabel}
                  </Text>
                </View>
              </View>
              <CollectionsBars l={l} data={model.collections} />
            </>
          )}
        </View>

        {/* Expense mix (donut) beside occupancy (line + progress head). */}
        <View style={[styles.section, { flexDirection: l.rowDir, gap: 14 }]} wrap={false}>
          <View style={{ flexGrow: 1, flexBasis: 0 }}>
            <SectionHeading l={l}>{model.expenses.heading}</SectionHeading>
            <Text style={[styles.statLabel, { textAlign: l.startAlign, marginBottom: 4 }]}>
              {model.expenses.windowNote}
            </Text>
            {model.expenses.groups.length === 0 ? (
              <Text style={[styles.emptyNote, { textAlign: l.startAlign }]}>{model.empty}</Text>
            ) : (
              <View style={{ flexDirection: l.rowDir, gap: 12, alignItems: "center" }}>
                <View style={{ width: DONUT, alignItems: "center" }}>
                  <ExpenseDonut groups={model.expenses.groups} />
                  <Text style={[styles.stat, { color: l.ink, marginTop: 4 }]}>
                    {model.expenses.total}
                  </Text>
                  <Text style={styles.statLabel}>{model.expenses.totalLabel}</Text>
                </View>
                <View style={{ flexGrow: 1, flexBasis: 0 }}>
                  {model.expenses.groups.map((g, i) => (
                    <LegendFigureRow
                      key={g.label}
                      l={l}
                      swatch={seriesSoft(i)}
                      label={g.label}
                      amount={g.amount}
                    />
                  ))}
                </View>
              </View>
            )}
          </View>

          <View style={{ flexGrow: 1, flexBasis: 0 }}>
            <SectionHeading l={l}>{model.occupancy.heading}</SectionHeading>
            {model.occupancy.now !== null && (
              <View style={{ marginBottom: 6 }}>
                <Text style={[styles.stat, { color: l.ink, textAlign: l.startAlign }]}>
                  {model.occupancy.now}
                </Text>
              </View>
            )}
            {model.occupancy.trend.length >= 2 ? (
              <OccupancyLine l={l} width={colW} trend={model.occupancy.trend} />
            ) : (
              <Text style={[styles.emptyNote, { textAlign: l.startAlign }]}>{model.empty}</Text>
            )}
          </View>
        </View>

        {/* Occupancy per building — progress rails, one honest row each.
            This block may run long for a large office, so it is allowed to
            break BETWEEN rows; each row itself stays whole. */}
        {model.occupancy.buildings.length > 0 && (
          <View style={styles.section}>
            <View minPresenceAhead={60}>
              <SectionHeading l={l}>{model.occupancy.byBuildingHeading}</SectionHeading>
            </View>
            {model.occupancy.buildings.map((b, bi) => (
              <View
                key={`${bi}-${b.name}`}
                wrap={false}
                style={{
                  flexDirection: l.rowDir,
                  alignItems: "center",
                  gap: 8,
                  marginTop: 4,
                }}
              >
                <Text
                  style={{
                    fontSize: 8,
                    color: INK,
                    lineHeight: LEADING,
                    flexGrow: 1,
                    flexBasis: 0,
                    textAlign: l.startAlign,
                  }}
                >
                  {b.name}
                </Text>
                <View style={{ flexGrow: 2, flexBasis: 0 }}>
                  <ProgressRail l={l} share={b.total > 0 ? b.occupied / b.total : 0} />
                </View>
                <Text
                  style={{
                    fontSize: 8,
                    color: MUTED,
                    lineHeight: LEADING,
                    minWidth: 34,
                    textAlign: l.endAlign,
                  }}
                >
                  {b.occupied}/{b.total}
                </Text>
              </View>
            ))}
          </View>
        )}

        {/* Cheque pipeline — the proportional status bar over its legend. */}
        <View style={styles.section} wrap={false}>
          <SectionHeading l={l}>{model.cheques.heading}</SectionHeading>
          {model.cheques.count === 0 ? (
            <Text style={[styles.emptyNote, { textAlign: l.startAlign }]}>{model.empty}</Text>
          ) : (
            <>
              <View
                style={{
                  flexDirection: l.rowDir,
                  alignItems: "flex-end",
                  justifyContent: "space-between",
                  marginBottom: 4,
                }}
              >
                <View>
                  <Text style={[styles.stat, { color: l.ink, textAlign: l.startAlign }]}>
                    {model.cheques.totalAmount}
                  </Text>
                  <Text style={[styles.statLabel, { textAlign: l.startAlign }]}>
                    {model.cheques.countLabel}: {model.cheques.count}
                  </Text>
                </View>
              </View>
              <ChequeBar l={l} groups={model.cheques.groups} />
              <View style={{ marginTop: 4 }}>
                {model.cheques.groups.map((g, i) => (
                  <LegendFigureRow
                    key={g.label}
                    l={l}
                    swatch={seriesSoft(i)}
                    label={g.label}
                    count={String(g.count)}
                    amount={g.amount}
                  />
                ))}
              </View>
            </>
          )}
        </View>

        {/* Rent-roll totals close the sheet, in the same figure band the
            headline opened it with. */}
        <View style={styles.section} wrap={false}>
          <SectionHeading l={l}>{model.rentRoll.heading}</SectionHeading>
          <View style={[styles.figuresRow, { marginTop: 6, flexDirection: l.rowDir }]}>
            {model.rentRoll.figures.map((f, i) => (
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
        </View>

        {model.note ? (
          <View>
            <View style={[styles.hairline, { marginTop: 18 }]} />
            <Text style={[styles.note, { marginTop: 0, textAlign: l.startAlign }]}>
              {model.note}
            </Text>
          </View>
        ) : null}

        {/* §6, §8.15: the one discreet Lucent mark. NO lineHeight on the
            footer styles — the render-prop page number must never see one. */}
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
