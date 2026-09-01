"use client"

import { useEffect, useState } from "react"
import { useLocale } from "next-intl"
import {
  Bar,
  BarChart,
  CartesianGrid,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts"

import type { Locale } from "@/i18n/config"
import { formatBaisa, formatPercent } from "@/lib/format"

/**
 * The summary band's charts (§8.9, founder notes 18/19): compact recharts SVGs,
 * loaded ONLY through ./charts-lazy so recharts stays out of the reports
 * landing's first-load bundle (§13). Same dataviz system as the dashboard's
 * Band 3 — the pastel series fills (notes 19 and 36, see SERIES_* below),
 * recessive grid, tabular figures, compact axis
 * ticks with exact amounts in the tooltip. Each chart takes its height from
 * the card that mounts it, because the summary draws the collections trend at
 * a hero grain while the occupancy line stays a mini.
 *
 * TOKENS ARE THE RUNTIME NAMES, never --color-*: globals.css declares its
 * palette with `@theme inline`, so the --color-* aliases exist only at build
 * time inside Tailwind classes. A var(--color-*) inside a live style attribute
 * or a recharts prop resolves to nothing and the mark silently vanishes —
 * and a style attribute or a recharts prop is exactly where every colour in
 * this file is spent, so it reads the raw custom properties that are actually
 * on the page (--brand-accent, --border, --series-N, --card).
 *
 * RTL: recharts lays out left-to-right unconditionally, so in Arabic the time
 * axis is `reversed` and the value axis moves to the right edge. Digits stay
 * Western; every figure goes through lib/format.ts. The accessible number
 * tables live in the server band beside each chart.
 */

const GRID = "var(--border)"
const AXIS = "var(--muted-foreground)"

/* ── THE COLLECTIONS PAIR IS THE BRAND'S PASTEL FAMILY (founder, this round,
   superseding round 10's donut pair) ──
   Still the dashboard's identical two tokens — Collected in `--chart-bar`,
   Expected in `--chart-track`, the same pair the dashboard's own collections
   chart spends (dashboard/analytics/collections-chart.tsx) — so the two
   charts of the same figures cannot be different colours on two pages of one
   product. What changed is what the tokens POINT AT: globals.css now derives
   both from the ORG CHAIN — the office primary mixed ~38% into the card for
   Collected, the office accent ~40% for Expected by day; at night the pair is
   restated in oklch instead — each hue at its own fixed lightness and a chroma
   that mixing toward white used to drain out of both (globals.css carries the
   numbers) — so a Branding save recolours both charts in both palettes. ONE derivation, stated at the chart-furniture block in
   globals.css, feeds both bar charts; this file never learns of it. The
   cost-breakdown donut keeps the fixed categorical `--series-N-soft` family
   untouched (ruling 2: categories are never client-themed).

   THE OCCUPANCY LINE IS SAGE, AND IT IS A PASTEL (founder, this round). It
   used to be `--series-3` — full-strength clay, #c8745a — which is a
   TERRACOTTA at chart weight and read as a warning about a building that was
   in fact 90% full. Two things were wrong with it and both are fixed here:
   the hue said the opposite of what the number said, and the full-strength
   fill was the loudest mark on a page whose every other chart is pastel.

   It rides `--series-1-soft` now: the sage rung of the very token the
   cost-breakdown donut spends for its first arc (dashboard/analytics/donut.tsx
   → `donutSliceFill`), so a full building reads as healthy and the two marks
   CANNOT drift — this is not a matching value, it is the same token, and
   globals.css states the derivation once (`--series-N` mixed 42% into white by
   day; that pastel re-sunk 75/25 into the dark card at night). Measured:
   #bacec4 on the white card, 1.65:1 — the weight of a hairline rule, which is
   what a pastel IS; #8da1a2 on the navy card at night, 5.53:1. The stroke goes
   2px → 3 and the dots 2 → 2.5 to buy back at line weight the presence the
   donut gets free from an 18px arc.

   No warning tone is spent here on purpose. A low building is a FIGURE, and
   the figure is already on the card twice over — the Stat above the plot and
   the exact percentage in the tooltip — so the line is left to say one calm
   thing about the shape of the year. If a red is ever wanted for a low month
   it belongs to a state token, not to the series.

   Runtime names on purpose: --color-* aliases are compile-time Tailwind names
   that resolve to nothing inside a recharts prop. The meaning is still carried
   by the legend labels and tooltips in the measured text tones at 4.5:1+. */
const CHART_BAR = "var(--chart-bar)"
const CHART_TRACK = "var(--chart-track)"
const OCCUPANCY = "var(--series-1-soft)"
const localeTag = (locale: Locale) =>
  locale === "ar" ? "ar-OM-u-nu-latn-ca-gregory" : "en-GB"

const monthShort = (iso: string, locale: Locale) => {
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return iso
  return new Intl.DateTimeFormat(localeTag(locale), { month: "short" }).format(d)
}

const monthLong = (iso: string, locale: Locale) => {
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return iso
  return new Intl.DateTimeFormat(localeTag(locale), {
    month: "long",
    year: "numeric",
  }).format(d)
}

/* Axis ticks are labels, not ledger figures: compact "12K" reads at a glance.
   Exact amounts stay in the tooltip, through formatBaisa (no rounding). */
const omrTick = (baisa: number, locale: Locale) =>
  new Intl.NumberFormat(locale === "ar" ? "ar-OM-u-nu-latn" : "en-OM", {
    notation: "compact",
    maximumFractionDigits: 1,
  }).format(baisa / 1000)

const useReducedMotion = () => {
  const [reduced, setReduced] = useState(true)
  useEffect(() => {
    const mq = window.matchMedia("(prefers-reduced-motion: reduce)")
    const sync = () => setReduced(mq.matches)
    sync()
    mq.addEventListener("change", sync)
    return () => mq.removeEventListener("change", sync)
  }, [])
  return reduced
}

const AXIS_TICK = { fill: AXIS, fontSize: 10.5 }

/* Seeded initial size so the SVG draws on first paint instead of a grey box;
   the ResizeObserver's true measurement lands a frame later. */
const INITIAL_CHART_WIDTH = 420

const Frame = ({
  height,
  ariaLabel,
  children,
}: {
  height: number
  ariaLabel: string
  children: React.ReactElement
}) => (
  <div
    role="img"
    aria-label={ariaLabel}
    className="overflow-hidden"
    style={{ width: "100%", height, fontVariantNumeric: "tabular-nums" }}
  >
    <ResponsiveContainer
      width="100%"
      height="100%"
      initialDimension={{ width: INITIAL_CHART_WIDTH, height }}
    >
      {children}
    </ResponsiveContainer>
  </div>
)

const Swatch = ({ color, faded }: { color: string; faded?: boolean }) => (
  <span
    aria-hidden
    className="inline-block size-2.5 rounded-[3px]"
    style={{ background: color, opacity: faded ? 0.35 : 1 }}
  />
)

/**
 * THE TOOLTIP IS THIS FILE'S OWN MARKUP NOW (founder, this round: the
 * collections hover "wraps Collected/Expected onto four lines").
 *
 * WHY IT WRAPPED. Recharts' default tooltip carries `white-space: nowrap` in
 * its OWN default `contentStyle`, and a partial `contentStyle` handed in from
 * outside MERGES over that default rather than replacing it (recharts 3.8.0,
 * DefaultTooltipContent builds `finalStyle` as default-then-yours). So that
 * nowrap only ever covers rows that are RECHARTS' OWN. The rows here are this
 * file's: each broke its label off its figure, and one month with two series
 * read as four lines.
 *
 * Patching `whiteSpace` back on would fix the symptom and leave the shape to
 * recharts, whose row is a `name : value` list item that cannot put a figure
 * at the inline-end. A `content` render function fixes the shape at source:
 *
 *   line 1   the month, one compact caption, never wrapped
 *   line 2+  ONE row per series — swatch and label at the inline-start, the
 *            figure at the inline-end, `justify-between` on a small gap,
 *            `whitespace-nowrap` and tabular figures so the digits can never
 *            break mid-column.
 *
 * A caption and one unbroken line per series, in both languages — including
 * the long Arabic month words Intl refuses to abbreviate ("ديسمبر") standing
 * beside a full OMR figure. `w-max` is what buys that: an absolutely
 * positioned box otherwise shrink-wraps against the CHART's width and squeezes
 * its rows, so the panel is sized from its own widest row instead, with
 * `max-w-none` so nothing can cap it back and a 16rem floor so a short month
 * still reads as a panel. The floor is measured on the longest string these
 * charts really print — an Arabic month word over `OMR 25,795.000` at the
 * panel's 15px, with the swatch, the gap-6 seam and px-2.5 counted — and it is
 * the SAME floor the dashboard's own collections tooltip stands on, so the two
 * panels of one figure cannot break at two different widths (founder, third
 * report). `whitespace-nowrap` is stated on the row AND on each of its two
 * text boxes for the same reason: no later width can put the break back.
 *
 * The dress is the workspace's ONE POPUP DRESS (founder, note 17) — the same
 * popover surface, hairline, lg radius and md shadow the dashboard's own
 * collections chart hangs beside its columns, so the two charts of the same
 * figures also hover the same panel.
 *
 * THE ROWS SPEAK IN FOREGROUND INK (founder, round 10): recharts paints a
 * default row in its series colour, and a pastel on a card is invisible. The
 * hue stays on the decorative swatch — every word and every digit takes the
 * measured text tones, which is the 4.5:1 gate a tooltip line answers to.
 *
 * Payload order is the order the Bars are declared (recharts only sorts inside
 * its own default content), so the rows read Collected then Expected, exactly
 * as the legend above the plot does.
 */
type TooltipRow = { key: string; label: string; value: string; fill: string }

const ChartTooltip = ({ heading, rows }: { heading: string; rows: TooltipRow[] }) => (
  <div className="w-max min-w-64 max-w-none rounded-lg border border-border bg-popover px-2.5 py-1.5 text-start text-xs text-popover-foreground shadow-md">
    <p className="font-medium whitespace-nowrap text-foreground">{heading}</p>
    {rows.map((row) => (
      <p
        key={row.key}
        className="numeric mt-0.5 flex items-center justify-between gap-6 whitespace-nowrap tabular-nums"
      >
        <span className="flex items-center gap-1.5 whitespace-nowrap text-muted-foreground">
          <Swatch color={row.fill} />
          {row.label}
        </span>
        <span className="whitespace-nowrap font-medium text-foreground">{row.value}</span>
      </p>
    ))}
  </div>
)

// ── Collections: expected vs collected, 12-month grouped bar, mini ──────────

export type MiniCollectionsPoint = {
  month: string // "YYYY-MM"
  expectedBaisa: number
  collectedBaisa: number
}

export const MiniCollectionsChart = ({
  data,
  ariaLabel,
  labels,
  height = 150,
}: {
  data: MiniCollectionsPoint[]
  ariaLabel: string
  labels: { expected: string; collected: string }
  /** The plot's height. The summary's hero card asks for more than the mini default. */
  height?: number
}) => {
  const locale = useLocale() as Locale
  const isRtl = locale === "ar"
  const reduced = useReducedMotion()

  return (
    <div className="flex flex-col gap-1.5">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted-foreground">
        {/* The dots wear the RESTING fills the bars actually stand in (note
            26a): the brand ink for Collected, the pale track for Expected. */}
        <span className="inline-flex items-center gap-1.5">
          <Swatch color={CHART_BAR} />
          {labels.collected}
        </span>
        <span className="inline-flex items-center gap-1.5">
          <Swatch color={CHART_TRACK} />
          {labels.expected}
        </span>
      </div>
      <Frame height={height} ariaLabel={ariaLabel}>
        <BarChart data={data} margin={{ top: 4, right: 4, bottom: 0, left: 0 }}>
          <CartesianGrid stroke={GRID} strokeDasharray="3 3" vertical={false} />
          <XAxis
            dataKey="month"
            reversed={isRtl}
            tickFormatter={(v: string) => monthShort(v, locale)}
            tick={AXIS_TICK}
            tickLine={false}
            axisLine={{ stroke: GRID }}
            interval="preserveStartEnd"
            minTickGap={18}
          />
          <YAxis
            orientation={isRtl ? "right" : "left"}
            tickFormatter={(v: number) => omrTick(v, locale)}
            tick={AXIS_TICK}
            tickLine={false}
            axisLine={false}
            width={40}
          />
          {/* One row per series, never a wrapped pair — see ChartTooltip. The
              fill is read off the payload entry (the Bar's own `fill`), with
              the declared token as the fallback, so a swatch can never drift
              from the column it stands for. */}
          <Tooltip
            cursor={{ fill: "var(--muted)", opacity: 0.4 }}
            wrapperStyle={{ direction: isRtl ? "rtl" : "ltr", outline: "none" }}
            content={({ active, payload, label }) =>
              active && payload.length > 0 ? (
                <ChartTooltip
                  heading={monthLong(String(label), locale)}
                  rows={payload.map((entry, index) => ({
                    key: String(entry.dataKey ?? index),
                    label: String(entry.name ?? ""),
                    value: `${formatBaisa(Number(entry.value ?? 0), locale)} OMR`,
                    fill:
                      entry.fill ??
                      (entry.dataKey === "collectedBaisa" ? CHART_BAR : CHART_TRACK),
                  }))}
                />
              ) : null
            }
          />
          <Bar
            dataKey="collectedBaisa"
            name={labels.collected}
            fill={CHART_BAR} /* the brand primary's pastel, by token (this round) */
            radius={[3, 3, 0, 0]}
            isAnimationActive={!reduced}
            animationDuration={240}
          />
          <Bar
            dataKey="expectedBaisa"
            name={labels.expected}
            fill={CHART_TRACK} /* the brand accent's pastel — the second, clearly visible comparator */
            radius={[3, 3, 0, 0]}
            isAnimationActive={!reduced}
            animationDuration={240}
          />
        </BarChart>
      </Frame>
    </div>
  )
}

// ── Occupancy trend, mini line ──────────────────────────────────────────────

export type MiniOccupancyPoint = {
  month: string // "YYYY-MM"
  occupancyPercent: number
}

export const MiniOccupancyChart = ({
  data,
  ariaLabel,
  seriesLabel,
  height = 140,
}: {
  data: MiniOccupancyPoint[]
  ariaLabel: string
  seriesLabel: string
  /** The plot's height, owned by the card that mounts it. */
  height?: number
}) => {
  const locale = useLocale() as Locale
  const isRtl = locale === "ar"
  const reduced = useReducedMotion()

  return (
    <Frame height={height} ariaLabel={ariaLabel}>
      <LineChart data={data} margin={{ top: 6, right: 4, bottom: 0, left: 0 }}>
        <CartesianGrid stroke={GRID} strokeDasharray="3 3" vertical={false} />
        <XAxis
          dataKey="month"
          reversed={isRtl}
          tickFormatter={(v: string) => monthShort(v, locale)}
          tick={AXIS_TICK}
          tickLine={false}
          axisLine={{ stroke: GRID }}
          interval="preserveStartEnd"
          minTickGap={18}
        />
        <YAxis
          orientation={isRtl ? "right" : "left"}
          domain={[0, 100]}
          tickFormatter={(v: number) => formatPercent(v, locale)}
          tick={AXIS_TICK}
          tickLine={false}
          axisLine={false}
          width={40}
        />
        {/* The same single-line panel the collections chart hangs, for the
            same reason: "Occupancy" and its percentage are one row, not two
            lines, and the two charts of one band hover one dress. */}
        <Tooltip
          cursor={{ stroke: GRID }}
          wrapperStyle={{ direction: isRtl ? "rtl" : "ltr", outline: "none" }}
          content={({ active, payload, label }) =>
            active && payload.length > 0 ? (
              <ChartTooltip
                heading={monthLong(String(label), locale)}
                rows={payload.map((entry, index) => ({
                  key: String(entry.dataKey ?? index),
                  label: seriesLabel,
                  value: formatPercent(Number(entry.value ?? 0), locale),
                  fill: OCCUPANCY,
                }))}
              />
            ) : null
          }
        />
        <Line
          type="monotone"
          dataKey="occupancyPercent"
          name={seriesLabel}
          stroke={OCCUPANCY}
          strokeWidth={3} /* a pastel needs body at line weight — see OCCUPANCY */
          dot={{ r: 2.5, fill: OCCUPANCY, strokeWidth: 0 }}
          activeDot={{ r: 4 }}
          isAnimationActive={!reduced}
          animationDuration={240}
        />
      </LineChart>
    </Frame>
  )
}

