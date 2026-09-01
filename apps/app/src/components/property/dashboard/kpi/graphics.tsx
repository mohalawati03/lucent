import { cn } from "@/lib/utils"

import styles from "./graphics.module.css"

/**
 * The dashboard's micro-graphic kit (#2, #8): the small honest marks that let
 * every card carry a picture instead of a bare number. Server-rendered SVG-free
 * HTML — no recharts, no client JS, nothing to lazy-load (§13). The heavy
 * 12-month charts of Band 3 stay the only recharts payload on the page.
 *
 * Three rules hold across everything here:
 *
 *  • Colour is either the ORG'S OWN brand accent or one of the four measured
 *    semantic status tones (globals.css). Nothing invents a hue, so every mark
 *    re-themes with the client's palette and stays legible in both themes.
 *  • Touching marks are separated by a 2px gap in the surface colour, never by
 *    a stroke: a border would add ink that is not data.
 *  • Every mark is decorative. The figure beside it carries the meaning and the
 *    rows beneath carry the identity, so these are aria-hidden by construction
 *    and no screen reader meets a chart it cannot read.
 */

export type MarkTone = "brand" | "bounced" | "overdue" | "cleared" | "neutral" | "track"

/** The measured token per tone. `track` is the unfilled remainder of a meter. */
const TONE_FILL: Record<MarkTone, string> = {
  brand: "bg-brand-accent",
  bounced: "bg-bounced",
  overdue: "bg-overdue",
  cleared: "bg-cleared",
  neutral: "bg-muted-foreground/45",
  track: "bg-muted",
}

/** The same tone as a legend dot. Identical palette, so bar and key agree. */
export const ToneDot = ({ tone }: { tone: MarkTone }) => (
  <span
    aria-hidden
    className={cn("size-2 shrink-0 rounded-[3px]", TONE_FILL[tone])}
  />
)

export type Segment = {
  key: string
  value: number
  tone: MarkTone
}

/**
 * A part-to-whole segmented bar — the Reference-B "lease funnel" grain, in our
 * palette. One rounded segment per non-zero part, widths proportional, a 2px
 * surface gap between them.
 *
 * Honest by construction: it draws exactly the numbers handed to it and drops
 * zero parts rather than drawing a sliver that suggests something is there. A
 * non-zero part is floored at 3px so a single overdue cheque in a hundred is
 * still visible — the width stops being proportional below that, which is why
 * the legend always carries the real counts beside it.
 */
export const SegmentBar = ({
  segments,
  className,
  thickness = "h-2",
}: {
  segments: Segment[]
  className?: string
  thickness?: string
}) => {
  const parts = segments.filter((s) => s.value > 0)
  const total = parts.reduce((sum, s) => sum + s.value, 0)
  if (total <= 0) return null

  return (
    <span
      aria-hidden
      className={cn("flex w-full gap-[2px]", thickness, styles.fade, className)}
    >
      {parts.map((s) => (
        <span
          key={s.key}
          className={cn("block rounded-full", thickness, TONE_FILL[s.tone])}
          style={{
            flexGrow: s.value,
            flexBasis: 0,
            minInlineSize: "3px",
          }}
        />
      ))}
    </span>
  )
}

/**
 * A meter: one filled part against its own unfilled track, drawn as a single
 * rounded rail so a nearly-empty meter still reads as a bar rather than a dot.
 * Used where the remainder is itself the story ("collected against expected").
 */
export const Meter = ({
  value,
  total,
  tone = "brand",
  className,
}: {
  value: number
  total: number
  tone?: MarkTone
  className?: string
}) => {
  const pct = total > 0 ? Math.max(0, Math.min(100, (value / total) * 100)) : 0
  return (
    <span
      aria-hidden
      className={cn("block h-2 w-full overflow-hidden rounded-full bg-muted", styles.fade, className)}
    >
      <span
        className={cn("block h-full rounded-full", TONE_FILL[tone])}
        style={{ inlineSize: `${pct.toFixed(1)}%` }}
      />
    </span>
  )
}

/**
 * A micro column chart: one thin column per period, height proportional to its
 * value, 2px surface gaps between them. The right grain for a handful of
 * discrete days — seven daily totals read as seven days, where a line implies a
 * continuous quantity between them.
 *
 * A zero day keeps a 2px stub so the reader sees "that day exists and was
 * empty" rather than a hole in the strip (the exact failure mode #1 was about).
 * Columns are laid out with logical flex, so time runs with reading direction
 * and Arabic mirrors with no branch.
 */
export const MicroBars = ({
  data,
  className,
  tone = "brand",
}: {
  data: number[]
  className?: string
  tone?: MarkTone
}) => {
  if (data.length === 0) return null
  const max = Math.max(...data, 0)

  return (
    <span
      aria-hidden
      className={cn("flex w-full items-end gap-[2px]", styles.fade, className)}
    >
      {data.map((value, index) => {
        const pct = max > 0 ? (value / max) * 100 : 0
        return (
          <span
            key={index}
            className={cn(
              "block flex-1 rounded-t-[3px]",
              // An empty day wears a visible neutral stub, not --muted: at 3px
              // on a white card --muted is indistinguishable from the surface,
              // which reads as a MISSING day — exactly the "the chart has a hole
              // in it" impression #1 was reported for.
              value > 0 ? TONE_FILL[tone] : "bg-muted-foreground/25"
            )}
            style={{ blockSize: `max(3px, ${pct.toFixed(1)}%)` }}
          />
        )
      })}
    </span>
  )
}

/**
 * A legend row: a coloured dot, the count in the reader's eye-catching size,
 * and the label. Text always wears text tokens — identity comes from the dot
 * beside it, never from colouring the words, so a pale brand stays readable.
 */
export const LegendItem = ({
  tone,
  value,
  label,
}: {
  tone: MarkTone
  value: string
  label: string
}) => (
  <span className="flex min-w-0 items-center gap-1.5">
    <ToneDot tone={tone} />
    <span className="numeric text-sm font-semibold text-foreground tabular-nums">{value}</span>
    <span className="truncate text-xs text-muted-foreground">{label}</span>
  </span>
)
