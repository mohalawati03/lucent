"use client"

import { useEffect, useRef, useState } from "react"

import { RecordCardHeader } from "@/components/shared/record-card"
import { Segmented, SegmentedItem } from "@/components/ui/segmented"
import { cn } from "@/lib/utils"

/** One month of the landlord's combined, share-adjusted figures, straight out of
 *  owner_portal_monthly. `expected` is their share of the rent DUE that month,
 *  `collected` their share of what actually came in. */
export type TrendPoint = {
  month: string
  expectedBaisa: number
  collectedBaisa: number
}

/** A month with every string it needs already formatted, so this file — the one
 *  client island on the portfolio page — formats nothing and carries no Intl
 *  work of its own into the browser. */
export type TrendBar = {
  /** ISO first-of-month, the row key. */
  key: string
  /** The axis word: "Aug". */
  short: string
  /** The hover card's heading: "August 2026". */
  long: string
  expected: number
  collected: number
  /** Both figures already through formatMoney. */
  expectedText: string
  collectedText: string
  /** The month in progress: hatched, and never read as a closed month. */
  current: boolean
}

/** One entry per range the toggle offers, so the plot a landlord is looking at
 *  is scaled to the months on screen rather than to twelve months of history
 *  they have just asked to put away. */
export type TrendScale = {
  months: 6 | 12
  /** The value a full-height bar stands for, over the months in that range. */
  ceiling: number
}

/**
 * THE AXIS LABEL PROBLEM, in this card's narrower key.
 *
 * English abbreviates a month to "Aug". Arabic does not abbreviate at all —
 * Intl returns the whole word for `month: "short"`, so December is "ديسمبر" —
 * and twelve of those in a portal card that is about 318px wide on a phone
 * would be truncated into non-words. So the axis LABELS EVERY NTH MONTH instead
 * of cutting words in half; every month keeps its column, its hover card and
 * its row in the table below, and loses only its word.
 *
 * The estimate is this card's own axis type at --text-2xs/15px (about 8px an
 * em plus a gutter). The axis USED to be set at 10px, which bought a denser
 * label row by breaking the law globals.css states out loud — nothing in this
 * app renders below 15px, for a reader of 35 to 60 — and left this card the
 * one chart whose months were harder to read than the office's own. The
 * stride is what pays for the larger type: a month the stride skips keeps its
 * column, its hover card and its table row, and loses only its word.
 *
 * ASSUMED_PLOT is deliberately the PHONE width, not the laptop one
 * the office's collections chart assumes: a landlord's portfolio is read on a
 * phone more often than not, and assuming narrow means the first paint is
 * always legible while a wider card only ever ADDS labels back once measured —
 * it never has to take overlapping ones away.
 */
const ASSUMED_PLOT = 318
const labelInk = (chars: number) => chars * 8 + 10
const strideFor = (plotPx: number, count: number, chars: number): number => {
  if (count <= 1) return 1
  const per = (plotPx > 0 ? plotPx : ASSUMED_PLOT) / count
  return Math.max(1, Math.ceil(labelInk(chars) / Math.max(per, 1)))
}

/**
 * One row of the hover card: the series name at the inline-start behind its
 * swatch, the figure at the inline-end, on a single line that cannot break.
 * The collections chart's tooltip grammar exactly — except that this card is
 * handed the label and the figure separately, so there is no composed string to
 * split back apart.
 */
const HoverRow = ({
  swatch,
  label,
  figure,
}: {
  swatch: React.ReactNode
  label: string
  figure: string
}) => (
  <p className="numeric mt-0.5 flex items-center justify-between gap-6 whitespace-nowrap tabular-nums">
    <span className="flex items-center gap-2 whitespace-nowrap text-muted-foreground">
      {swatch}
      {label}
    </span>
    <span className="whitespace-nowrap font-medium text-foreground">{figure}</span>
  </p>
)

/**
 * THE LANDLORD'S INCOME CARD: expected against collected, month by month, over
 * six or twelve — the office's own collections chart, spoken in the portal's
 * smaller voice and share-adjusted throughout.
 *
 * ── two bars a month (founder, this round) ──────────────────────────────────
 *
 * The card used to draw one series: collected income, a column on a quiet
 * track. It now draws the PAIR the workspace's collections chart draws, because
 * one column cannot answer the question a landlord actually opens this to ask —
 * "did what was owed on my buildings actually arrive?"
 *
 *   Collected — `--chart-bar`, the landlord's share of rent RECEIVED that month.
 *   Expected  — `--chart-track`, their share of the rent DUE that month:
 *               contracted charges by due date, waived ones excluded, at the
 *               share in force on that date.
 *
 * Both come out of owner_portal_monthly, which derives them exactly as the
 * office's dashboard derives its gross pair, so the two pictures cannot drift
 * apart. They answer from different tables, so a month can collect MORE than it
 * expected when arrears land late: the bars therefore stand SIDE BY SIDE, never
 * nested and never stacked, and over-collection simply reads as the collected
 * bar standing taller. Both figures are gross of the management fee — the
 * card's note says so out loud, so this chart cannot be read against the
 * statement's net payable and appear to contradict it.
 *
 * THE OLD 40% TRACK BEHIND EACH BAR IS GONE, and had to go: its own note said
 * the empty remainder of a column is not a second series — but `--chart-track`
 * IS the second series now, so keeping the remainder in that token would have
 * drawn "expected rent" and "nothing at all" in one colour. The collections
 * chart draws no per-bar track either.
 *
 * ── six or twelve, and why it costs nothing ─────────────────────────────────
 *
 * The toggle is the SHARED Segmented — the same control, in the same corner of
 * the card header, with the same sliding brand pill as the office's chart — and
 * it is PURE CLIENT STATE. The page already reads every month the landlord has
 * ever had, so both ranges are slices of a series this component is already
 * holding: no URL param, no cookie, no second query, no server round trip. That
 * is the whole reason this one component is an island while the page around it
 * stays a server component; its strings and figures are all formatted on the
 * server and handed down, so the island slices and renders and does nothing
 * else.
 *
 * The plot's inner row is KEYED ON THE RANGE, so a toggle re-deals every column
 * — the entrance replays for all of them rather than patching in only the
 * months new to the screen.
 *
 * ── the rest is unchanged ───────────────────────────────────────────────────
 *
 * The hover is still the collections chart's: the pointed-at month's whole
 * column lights in the brand wash, its bars deepen 15% toward the foreground,
 * and a small popover hangs above it — now carrying BOTH figures, one row each,
 * name at the inline-start and figure at the inline-end. It is still CSS only,
 * on a named group, so the range is the only state in the file. Every colour is
 * a RUNTIME token in an arbitrary value; nothing spells `--color-*`, which is
 * the compile-time alias and resolves to nothing.
 */
export const IncomeTrend = ({
  title,
  description,
  bars,
  scales,
  labels,
}: {
  /** The card's own title, so the header row — title at the start, range toggle
   *  at the end — is one row owned by one component. */
  title: string
  description: string
  /** Oldest month first. */
  bars: TrendBar[]
  scales: TrendScale[]
  labels: {
    expected: string
    collected: string
    range6: string
    range12: string
    rangeLabel: string
    inProgress: string
    /** The one line a screen reader hears in place of the plot. */
    summary: string
    tableCaption: string
    monthColumn: string
  }
}) => {
  // Opens on the widest range offered, which is the whole series.
  const [months, setMonths] = useState<6 | 12>(
    scales[scales.length - 1]?.months ?? 12
  )

  const plotRef = useRef<HTMLDivElement | null>(null)
  const [plotWidth, setPlotWidth] = useState(0)
  useEffect(() => {
    const el = plotRef.current
    if (!el) return
    const measure = () => setPlotWidth(el.getBoundingClientRect().width)
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(el)
    return () => observer.disconnect()
  }, [])

  const scale = scales.find((s) => s.months === months) ?? scales[scales.length - 1]
  const ceiling = Math.max(1, scale?.ceiling ?? 1)
  const shown = bars.slice(Math.max(0, bars.length - months))

  const longest = shown.reduce((max, bar) => Math.max(max, bar.short.length), 1)
  const stride = strideFor(plotWidth, shown.length, longest)
  // Counted from the END, so the month a landlord cares about most — the one
  // they are living in — always keeps its word.
  const labelled = (index: number) => (shown.length - 1 - index) % stride === 0

  return (
    <>
      {/* The card's header row, in the workspace's own grammar: the title at the
          inline-start over its quiet note, one control at the inline-end. The
          toggle changes how much of the SAME series is drawn — no new query, no
          new figure — which is why it says months and not dates.

          It wears the SHARED Segmented rather than a re-statement of it: the
          same control the office's collections chart puts in the same corner, so
          a landlord and the manager walking them through their building are
          working the same switch. `type="button"` overrides Segmented's form-era
          submit, because this toggle submits nothing. Offered only when there is
          more than one range to choose between — a control with a single option
          is furniture, not a choice. */}
      <RecordCardHeader
        title={title}
        description={description}
        action={
          scales.length > 1 ? (
            <Segmented aria-label={labels.rangeLabel} className="shrink-0">
              {scales.map(({ months: value }) => (
                <SegmentedItem
                  key={value}
                  type="button"
                  aria-pressed={months === value}
                  onClick={() => setMonths(value)}
                  className="numeric"
                >
                  {value === 6 ? labels.range6 : labels.range12}
                </SegmentedItem>
              ))}
            </Segmented>
          ) : undefined
        }
      />

      {/* Two shades need a key. It sits under the header as one quiet line, in
          the collections chart's own legend dress: the dots wear the RESTING
          fills, and the track dot alone keeps a `--chart-grid` edge, because a
          borderless pastel at pastel contrast could sink into the card. The
          negative top margin pulls it into the header's own gap so the key
          reads as part of the title block rather than as a third band. */}
      <div
        aria-hidden
        className="-mt-2.5 flex flex-wrap items-center gap-x-4 gap-y-1 text-2xs text-tertiary-foreground"
      >
        <span className="inline-flex items-center gap-1.5">
          <span className="size-2.5 rounded-full bg-[var(--chart-bar)]" />
          {labels.collected}
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="size-2.5 rounded-full border border-[var(--chart-grid)] bg-[var(--chart-track)]" />
          {labels.expected}
        </span>
      </div>

      {/* The plot is one decorative image: every figure in it is spelled out in
          the visually-hidden table below, which lists the FULL series whatever
          the toggle is showing. `role="img"` also makes the hover cards inside
          it presentational, so nothing here is announced twice. */}
      <div ref={plotRef} role="img" aria-label={labels.summary} className="min-w-0">
        {/* Keyed on the RANGE: a 6 ⇄ 12 toggle remounts every column, so the
            entrance below replays for ALL bars — the card deals itself again
            rather than patching in only the newly visible months. */}
        <div key={months} className="flex items-end gap-1">
          {shown.map((bar, index) => {
            // A share of the range's own ceiling, floored at 1% so a lean month
            // still reads as a column that exists. No generous floor here: with
            // a pair of bars, inflating a small figure would distort the very
            // comparison the card is drawn for.
            const collectedPct = Math.max((bar.collected / ceiling) * 100, 1)
            const expectedPct = Math.max((bar.expected / ceiling) * 100, 1)
            // WHERE THE HOVER CARD OPENS, decided by where the column sits in
            // the plot: the leading third opens toward the inline-end, the
            // trailing third toward the inline-start, and only the middle third
            // centres. The card is wider than one of twelve columns, so a
            // centred card at either edge would hang off the porcelain.
            // Deterministic on the index — no measuring, no flicker — and
            // `justify-start`/`justify-end` are flex's writing-mode-relative
            // ends, so the rule mirrors itself under Arabic without a second
            // branch.
            const centre = (index + 0.5) / Math.max(shown.length, 1)
            return (
              <div
                key={bar.key}
                /* The whole column is the hover target — both bars, the seam
                   between them and the month word — so a 1%-tall month is as
                   easy to point at as a full one. `isolate` pins a stacking
                   context so the wash below can sit at -z-10 without falling
                   behind the card surface itself; `hover:z-20` lifts the
                   pointed-at column over its siblings, which are stacking
                   contexts of their own, so its popup is never painted over by
                   a later month's bars.

                   The entrance: each column rises a touch and fades in —
                   breathing into place, nothing travelling far — and
                   `motion-safe` on every entrance class hands a reduced-motion
                   reader the finished chart at once. */
                className="group/month relative isolate z-0 flex min-w-0 flex-1 flex-col items-center gap-1.5 hover:z-20 motion-safe:animate-in motion-safe:fade-in-0 motion-safe:slide-in-from-bottom-2 motion-safe:duration-500"
              >
                {/* THE MONTH WASH: the collections chart's cursor band, in the
                    same tone (`--brand-wash`, the 10%-of-ink surface fitted per
                    office and per palette, at 70%) and the same manners —
                    behind everything at -z-10, never able to steal the hover it
                    answers to, and a fade rather than a snap unless the reader
                    has asked for less motion. Revealed by DISPLAY, not by
                    opacity: the band leaves at once, and the display flip
                    re-runs the keyframe on every hover without a line of
                    state. */}
                <span
                  aria-hidden
                  className="pointer-events-none absolute -inset-x-0.5 -inset-y-1 -z-10 hidden rounded-md bg-brand-wash/70 group-hover/month:block motion-safe:animate-in motion-safe:fade-in-0 motion-safe:duration-150"
                />

                {/* THE PAIR, side by side on the plot's floor. Each bar carries
                    its own figure as an inline % height against the range's
                    ceiling — no envelope, no nested percentage — and the 16px
                    cap keeps a six-month view on a wide card from drawing two
                    slabs. Both bars deepen together on hover, each pastel
                    leaning 15% toward the foreground, which is theme-relative by
                    construction since night flips both ends of the mix.
                    Emphasis by ink, never by dimming the neighbours. */}
                <div className="flex h-20 w-full items-end justify-center gap-0.5">
                  <div
                    className={cn(
                      "w-full max-w-4 rounded-sm bg-[var(--chart-bar)] transition-colors duration-150 group-hover/month:bg-[color-mix(in_oklab,var(--chart-bar)_85%,var(--foreground))] motion-reduce:transition-none",
                      /* The hatching carries meaning rather than decoration: it
                         marks the month IN PROGRESS, whose collected figure is
                         not final — the one column that deserves a caveat, which
                         the hover card then spells out in words. */
                      bar.current && "bar-hatch"
                    )}
                    style={{ height: `${collectedPct}%` }}
                  />
                  <div
                    className="w-full max-w-4 rounded-sm bg-[var(--chart-track)] transition-colors duration-150 group-hover/month:bg-[color-mix(in_oklab,var(--chart-track)_85%,var(--foreground))] motion-reduce:transition-none"
                    style={{ height: `${expectedPct}%` }}
                  />
                </div>

                {/* A month whose turn the stride skips keeps its column and
                    loses only its word — it is never abbreviated into one. The
                    span holds its height either way, so the plot's floor cannot
                    shift as the stride changes. */}
                <span className="numeric min-h-5 text-2xs whitespace-nowrap text-muted-foreground">
                  {labelled(index) ? bar.short : ""}
                </span>

                {/* The card hangs ABOVE the column (`bottom-full`), not inside
                    it: a card anchored within an 80px plot would cover the very
                    bars being read. Above, it clears them and still sits inside
                    the porcelain — the card's own header is the only thing
                    beneath it. */}
                <div
                  className={cn(
                    "pointer-events-none absolute inset-x-0 bottom-full z-10 mb-2 hidden group-hover/month:flex",
                    centre < 1 / 3
                      ? "justify-start"
                      : centre > 2 / 3
                        ? "justify-end"
                        : "justify-center"
                  )}
                >
                  {/* THE ONE POPUP DRESS (note 17): popover surface on a
                      hairline, the lg radius, the md shadow, px-2.5/py-1.5, a
                      foreground heading over measured lines. The entrance is a
                      small fade and rise at 150ms, never a pop, and
                      motion-reduce hands the finished card over at once.

                      `w-max` with `max-w-none` is what makes wrapping
                      impossible — the panel takes its width from its own widest
                      row rather than from the sliver of a column it is anchored
                      in, and every text box in it says `whitespace-nowrap` out
                      loud.

                      `shrink-0` is the third of those three, and here it is
                      load-bearing rather than belt-and-braces. The collections
                      chart puts `w-max` on its POSITIONER, so nothing ever
                      squeezes its panel; this card cannot, because the
                      positioner has to span the column (`inset-x-0`) for the
                      justify-start/centre/end anchoring above to mean anything.
                      That leaves the panel a flex item in a box about twenty
                      pixels wide — and a flex item shrinks past its own
                      max-content width, floored only by its `min-width`. Without
                      `shrink-0` the panel would be squeezed to the 12rem floor
                      and both nowrap rows would spill straight out through its
                      own border. The floor is only a floor now: it is what keeps
                      a lean month reading as a panel rather than as a label. */}
                  <div className="w-max min-w-48 max-w-none shrink-0 rounded-lg border border-border bg-popover px-2.5 py-1.5 text-start text-xs text-popover-foreground shadow-md animate-in fade-in-0 slide-in-from-bottom-1 duration-150 motion-reduce:animate-none">
                    <p className="font-medium whitespace-nowrap text-foreground">
                      {bar.long}
                    </p>
                    <HoverRow
                      label={labels.collected}
                      figure={bar.collectedText}
                      swatch={
                        <span className="size-3 shrink-0 rounded-full bg-[var(--chart-bar)]" />
                      }
                    />
                    <HoverRow
                      label={labels.expected}
                      figure={bar.expectedText}
                      swatch={
                        <span className="size-3 shrink-0 rounded-full border border-[var(--chart-grid)] bg-[var(--chart-track)]" />
                      }
                    />
                    {bar.current && (
                      <p className="mt-0.5 whitespace-nowrap text-muted-foreground">
                        {labels.inProgress}
                      </p>
                    )}
                  </div>
                </div>
              </div>
            )
          })}
        </div>
      </div>

      {/* The figures behind the plot, for a reader who cannot use it: every
          month, both series, whatever the toggle happens to be showing — the
          table is the record, not a mirror of the current view.

          `block`, not the bare sr-only: a display:table box cannot be clamped
          below its min-content width, and sr-only's own white-space:nowrap
          makes that the full unwrapped row, which would push the page sideways
          on a phone. Screen readers still get the table semantics from the
          role. */}
      <table role="table" className="sr-only block">
        <caption>{labels.tableCaption}</caption>
        <thead>
          <tr>
            <th scope="col">{labels.monthColumn}</th>
            <th scope="col">{labels.expected}</th>
            <th scope="col">{labels.collected}</th>
          </tr>
        </thead>
        <tbody>
          {bars.map((bar) => (
            <tr key={bar.key}>
              <th scope="row">{bar.long}</th>
              <td>{bar.expectedText}</td>
              <td>{bar.collectedText}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </>
  )
}
