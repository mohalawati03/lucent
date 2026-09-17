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

import type { UnitsGrowthPoint } from "./data"

/**
 * Units under management over time — the headline growth series of the §11
 * dashboard (units, not logos). The only place recharts loads on this surface,
 * reached through `units-growth-chart-lazy.tsx` so it stays out of the first
 * bundle (§13).
 *
 * The series carries the Lucent brand accent token, never a fixed hue (§6). RTL:
 * recharts always lays out left-to-right, so in Arabic the time axis is reversed
 * and the value axis moves to the right edge, and the chart then reads the same
 * direction as the page. Digits stay Western and tabular; the accessible number
 * table lives beside the chart in the server page, so this SVG is labelled and
 * otherwise decorative.
 */

/* Underlying tokens, never --color-*: @theme inline means the --color-* names
   exist only at Tailwind build time — inside a live style/SVG attribute they
   compute to nothing and the chart silently disappears (the dashboard donut
   already paid for this lesson). */
const BRAND = "var(--brand-accent)"
const GRID = "var(--border)"
const AXIS = "var(--muted-foreground)"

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

const numberTick = (value: number, locale: Locale) =>
  new Intl.NumberFormat(locale === "ar" ? "ar-OM-u-nu-latn" : "en-OM", {
    notation: "compact",
    maximumFractionDigits: 1,
  }).format(value)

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

/**
 * THE ONE POPUP DRESS, worn here too. This is the reports ChartTooltip's own
 * markup — property/reports/overview/charts.tsx is the origin and the file
 * that documents every choice in it (the `w-max min-w-64` sizing, the
 * caption-then-one-row-per-series shape, foreground ink with the hue kept on
 * the decorative swatch, `whitespace-nowrap` stated three times so no later
 * width can put a break back). A `content` render function rather than the
 * old `contentStyle` patch, for the same reason that file gives: styling
 * recharts' default rows fixes the wrap, not the shape, and the two panels of
 * one product must break at the same widths or not at all.
 */
const ChartTooltip = ({
  heading,
  rows,
}: {
  heading: string
  rows: { key: string; label: string; value: string; fill: string }[]
}) => (
  <div className="w-max min-w-64 max-w-none rounded-lg border border-border bg-popover px-2.5 py-1.5 text-start text-xs text-popover-foreground shadow-md">
    <p className="font-medium whitespace-nowrap text-foreground">{heading}</p>
    {rows.map((row) => (
      <p
        key={row.key}
        className="numeric mt-0.5 flex items-center justify-between gap-6 whitespace-nowrap tabular-nums"
      >
        <span className="flex items-center gap-1.5 whitespace-nowrap text-muted-foreground">
          <span
            aria-hidden
            className="inline-block size-2.5 rounded-[3px]"
            style={{ background: row.fill }}
          />
          {row.label}
        </span>
        <span className="whitespace-nowrap font-medium text-foreground">{row.value}</span>
      </p>
    ))}
  </div>
)

const AXIS_TICK = { fill: AXIS, fontSize: 11 }

export function UnitsGrowthChart({
  data,
  ariaLabel,
  seriesLabel,
}: {
  data: UnitsGrowthPoint[]
  ariaLabel: string
  seriesLabel: string
}) {
  const locale = useLocale() as Locale
  const isRtl = locale === "ar"
  const reduced = useReducedMotion()

  return (
    <div
      role="img"
      aria-label={ariaLabel}
      style={{ width: "100%", height: 260, fontVariantNumeric: "tabular-nums" }}
    >
      <ResponsiveContainer width="100%" height="100%">
        <AreaChart data={data} margin={{ top: 4, right: 6, bottom: 0, left: 0 }}>
          <defs>
            <linearGradient id="admin-units-fill" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor={BRAND} stopOpacity={0.28} />
              <stop offset="100%" stopColor={BRAND} stopOpacity={0.02} />
            </linearGradient>
          </defs>
          <CartesianGrid stroke={GRID} strokeDasharray="3 3" vertical={false} />
          <XAxis
            dataKey="month"
            reversed={isRtl}
            tickFormatter={(v: string) => monthShort(v, locale)}
            tick={AXIS_TICK}
            tickLine={false}
            axisLine={{ stroke: GRID }}
          />
          <YAxis
            orientation={isRtl ? "right" : "left"}
            allowDecimals={false}
            tickFormatter={(v: number) => numberTick(v, locale)}
            tick={AXIS_TICK}
            tickLine={false}
            axisLine={false}
            width={44}
          />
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
                    value: new Intl.NumberFormat(
                      locale === "ar" ? "ar-OM-u-nu-latn" : "en-OM"
                    ).format(Number(entry.value ?? 0)),
                    fill: BRAND,
                  }))}
                />
              ) : null
            }
          />
          <Area
            type="monotone"
            dataKey="units"
            name={seriesLabel}
            stroke={BRAND}
            strokeWidth={2}
            fill="url(#admin-units-fill)"
            dot={{ r: 2, fill: BRAND, strokeWidth: 0 }}
            activeDot={{ r: 4 }}
            isAnimationActive={!reduced}
            animationDuration={240}
          />
        </AreaChart>
      </ResponsiveContainer>
    </div>
  )
}
