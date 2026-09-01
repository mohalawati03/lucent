"use client"

import { useEffect, useState } from "react"
import { useLocale } from "next-intl"
import {
  Area,
  AreaChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts"

import type { Locale } from "@/i18n/config"
import { formatPercent } from "@/lib/format"

import type { OccupancyPoint } from "./types"

/**
 * THE OCCUPANCY TREND — the one chart on this page that is genuinely a line,
 * and therefore the only one still drawn by recharts. The collections bars and
 * the income donut are now hand-drawn (collections-chart.tsx, donut.tsx),
 * because the Figma's treatment of them — radius-8 columns, a fixed pale track,
 * 30%-white hatching, a named tooltip colour, four arcs and a centred total —
 * is CSS, and going through a chart library to reach it costs a bundle, a
 * left-to-right layout that has to be mirrored by hand, and a shape override
 * per property. This module is what remains: reached through `charts-lazy.tsx`,
 * so recharts still never enters the dashboard's first-load bundle (§13).
 *
 * Everything it draws is a redesign token: the line is `--primary` (the
 * office's own colour, defaulting to the Figma's green), the gridlines are the
 * design's dashed rules at the measured `--chart-grid`, the axis labels are the
 * solid `--chart-axis` at the design's 16px — the Figma's own 60%-opacity ink
 * measures 4.06:1 and fails the gate — and the tooltip wears the one popup
 * dress (founder, note 17): the unit tile's hover card on the building page,
 * not the export's `#E3E4EA` card.
 *
 * RTL: recharts lays out left-to-right unconditionally, so in Arabic the time
 * axis is `reversed` and the value axis moves to the inline-end edge. Digits
 * stay Western and tabular; every figure is formatted through lib/format.ts.
 * The accessible number table lives in the server band beside this chart, so
 * the SVG is decorative and carries only a one-line summary label.
 */

/* The RUNTIME tokens, not the @theme inline names: --color-* never reaches the
   browser under @theme inline (the donut's ring rendered invisible on exactly
   this mistake), and everything this file paints goes out through SVG
   attributes and style objects, which are runtime CSS. */
const BRAND = "var(--primary)"
const GRID = "var(--chart-grid)"
const AXIS = "var(--chart-axis)"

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

/** Motion is close to none here (§12), and none at all when it is refused. */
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

/* THE ONE POPUP DRESS (founder, note 17): every hovering panel in the
   workspace speaks the unit tile's hover card language — popover surface on a
   hairline border, the lg panel radius (20), the md shadow, px-2.5/py-1.5, 15px
   type with a foreground heading over muted lines. The values are spelled out
   because recharts takes style objects, and the utility-side tokens
   (--radius-lg, --shadow-md) live under @theme inline and never reach the
   browser; the shadow below is --shadow-md's own value. */
const tooltipContentStyle: React.CSSProperties = {
  background: "var(--popover)",
  border: "1px solid var(--border)",
  borderRadius: 20,
  fontSize: 15,
  padding: "6px 10px",
  boxShadow: "0 4px 12px rgb(24 38 51 / 0.09), 0 2px 4px rgb(24 38 51 / 0.05)",
  /* A SERIES ROW IS ONE LINE, ALWAYS. recharts spells white-space: nowrap
     into its OWN default contentStyle and merges this object over it, so the
     nowrap survives today only because that merge is a merge. It is written
     out here so the guarantee is this file's and not the library's: a label
     must never break off its figure onto a second line, which is the same
     rule the reports tooltip enforces in its own markup.
     (See property/reports/overview/charts.tsx for why that one owns its
     markup outright: nowrap fixes the wrap, not the shape.) */
  whiteSpace: "nowrap",
}
const tooltipLabelStyle: React.CSSProperties = {
  color: "var(--foreground)",
  fontWeight: 500,
  marginBottom: 2,
}
const tooltipItemStyle: React.CSSProperties = {
  color: "var(--muted-foreground)",
  paddingTop: 2,
  paddingBottom: 0,
}

const AXIS_TICK = { fill: AXIS, fontSize: 15 }

const INITIAL_CHART_WIDTH = 480

/* A tabular, direction-aware frame. `direction: ltr` is deliberate: the RTL
   mirroring is done by the axes' `reversed` props, and an inherited rtl makes
   an SVG text-anchor="start" run its glyphs leftward from its anchor, which
   used to push Arabic labels off the axis and onto the plot. Arabic shaping is
   unaffected (bidi handles the runs) and the tooltip sets its own direction.

   initialDimension seeds ResponsiveContainer's first render, which otherwise
   measures {-1,-1} and paints an empty box for a frame. */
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
    style={{
      width: "100%",
      height,
      fontVariantNumeric: "tabular-nums",
      direction: "ltr",
    }}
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

export const OccupancyChart = ({
  data,
  ariaLabel,
  seriesLabel,
}: {
  data: OccupancyPoint[]
  ariaLabel: string
  seriesLabel: string
}) => {
  const locale = useLocale() as Locale
  const isRtl = locale === "ar"
  const reduced = useReducedMotion()

  return (
    <Frame height={200} ariaLabel={ariaLabel}>
      <AreaChart data={data} margin={{ top: 4, right: 6, bottom: 0, left: 0 }}>
        {/* The wash under the line is the office's own colour fading out. */}
        <defs>
          <linearGradient id="lucent-occupancy-fill" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor={BRAND} stopOpacity={0.2} />
            <stop offset="100%" stopColor={BRAND} stopOpacity={0.02} />
          </linearGradient>
        </defs>
        <CartesianGrid stroke={GRID} strokeDasharray="4 4" vertical={false} />
        <XAxis
          dataKey="month"
          reversed={isRtl}
          tickFormatter={(v: string) => monthShort(v, locale)}
          tick={AXIS_TICK}
          tickLine={false}
          tickMargin={10}
          axisLine={false}
        />
        <YAxis
          orientation={isRtl ? "right" : "left"}
          domain={[0, 100]}
          tickFormatter={(v: number) => formatPercent(v, locale)}
          tick={AXIS_TICK}
          tickLine={false}
          axisLine={false}
          width={52}
        />
        <Tooltip
          cursor={{ stroke: GRID }}
          separator=": "
          contentStyle={tooltipContentStyle}
          labelStyle={tooltipLabelStyle}
          itemStyle={tooltipItemStyle}
          wrapperStyle={{ direction: isRtl ? "rtl" : "ltr", outline: "none" }}
          labelFormatter={(v) => monthLong(String(v), locale)}
          formatter={(value) => [formatPercent(value as number, locale), seriesLabel]}
        />
        <Area
          type="monotone"
          dataKey="occupancyPercent"
          name={seriesLabel}
          stroke={BRAND}
          strokeWidth={2}
          fill="url(#lucent-occupancy-fill)"
          dot={false}
          activeDot={{ r: 4, strokeWidth: 0 }}
          isAnimationActive={!reduced}
          animationDuration={240}
        />
      </AreaChart>
    </Frame>
  )
}
