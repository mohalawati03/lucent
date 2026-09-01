"use client"

import { useEffect, useRef, useState } from "react"

import { cn } from "@/lib/utils"
import { Segmented, SegmentedItem } from "@/components/ui/segmented"

import { DashCardHeader } from "../shell/card"
import styles from "../shell/dashboard.module.css"

/**
 * THE COLLECTIONS CHART — the reference's bar chart, in the reference's exact
 * treatment, over the twelve-month series this page has always charted.
 *
 * ── why this is not recharts ────────────────────────────────────────────────
 *
 * The design asks for radius-8 columns, a pale fixed track behind the active
 * fill, 30%-white diagonal hatching on one column, dashed gridlines and a
 * tooltip in a named colour. Every one of those is a CSS property. Recharts
 * would draw the same picture through a shape override, an SVG pattern def and
 * a custom tooltip — and would still lay the plot out left-to-right under
 * Arabic, which is why the old chart had to force `direction: ltr` on its frame
 * and mirror its axes by hand. Plain flex columns mirror for free, weigh
 * nothing, and hit the design's numbers exactly. The occupancy trend, which is
 * a real line chart, keeps recharts.
 *
 * ── the numbers, de-scaled from the export (÷ 0.754861) ─────────────────────
 *
 *   card        816 × 322, 24 of padding, radius 27
 *   title       20/500 at the top inline-start
 *   selector    147 × 40, white, 1px hairline, radius 8, at the top inline-end
 *   plot        150 tall, four dashed rules 50 apart
 *   columns     54 wide on a 105 pitch (a 51 gutter), radius 8
 *   axis        16 (both axes), 24 below the plot
 *   tooltip     radius 8 on the design's #E3E4EA, 16 of padding, a 12px dot
 *
 * The tooltip row above is the export's record, not the treatment: the founder
 * later named the unit tile's hover card on the building page as the one dress
 * every info popup wears (note 17), so the tooltip here speaks that square's
 * language — popover surface, hairline, lg radius, md shadow — instead of the
 * export's grey card.
 *
 * The columns are 54 WIDE ON A PITCH, not 54 wide full stop: each month owns an
 * equal share of the plot and its bar is centred in that share, capped at the
 * design's 54. That is what makes seven months read like the drawing and twelve
 * months still fill the card, instead of seven bars bunching at one edge with a
 * third of the plot left empty — which is what the old fixed-width columns did
 * the moment the range was anything but twelve.
 *
 * ── two bars a month, side by side (founder note k) ─────────────────────────
 *
 * This page charts two figures a month — expected rent and collected rent.
 * The GEOMETRY is the split's (two grouped bars per month, side by side,
 * over-collection showing as the collected bar simply standing taller), and
 * the COLOURS are the BRAND'S OWN PASTELS now (founder, this round,
 * superseding round 10's donut pair): Collected wears `--chart-bar` and
 * Expected wears `--chart-track`, and globals.css derives those from the org
 * chain — the primary mixed ~38% into the card and the accent ~40% by day;
 * at night the pair is restated in oklch, each hue at a fixed lightness and a
 * chroma the old white-mixing drained away — so re-branding the office
 * recolours this chart and the reports summary's twin in the same save, in
 * both palettes.
 * ONE derivation feeds both pages, so they cannot drift apart. Every figure
 * is still spelled out in the tooltip and the data table in measured text
 * tones — a pastel is decorative by the standing rule.
 *
 * The hatching still carries meaning instead of decoration: it marks the month
 * IN PROGRESS, whose collected figure is not final — the one column that
 * deserves a caveat.
 *
 * ── hover, in the reports chart's manners (founder notes 38/51) ─────────────
 *
 * The old hover SOFTENED every other column to 60% and hung the tooltip over
 * the column itself — a fog over the chart and a panel hiding the very bar
 * being read. Both are gone, replaced with what recharts does on the reports
 * page: nothing dims, the tooltip sits BESIDE the pointer's column (offset to
 * its inline-end, flipping to the inline-start for the trailing half so it
 * never leaves the card), and the hovered month's bars simply DEEPEN — each
 * pastel leaning 15% toward the foreground, one grammar for both bars —
 * emphasis by ink, not by dimming the neighbours.
 *
 * ── colour ──────────────────────────────────────────────────────────────────
 *
 * Everything is a runtime token: `--chart-bar`/`--chart-track` resolve per
 * palette in globals.css (night re-points both) without this file knowing,
 * and the hover deepen is a color-mix ON those tokens, so it tracks them.
 * Nothing here is a hex, and nothing spells `--color-*`, which dies under
 * @theme inline.
 */

export type CollectionsBar = {
  /** ISO first-of-month, the row key. */
  key: string
  /** The axis label: "Aug". */
  short: string
  /** The tooltip's heading: "August 2026". */
  long: string
  expected: number
  collected: number
  /** Both figures already through lib/format, so this file formats nothing. */
  expectedText: string
  collectedText: string
  /** The month in progress: hatched, and never compared like a closed month. */
  current: boolean
}

/* The design's plot height is 150; on a height-locked dashboard the plot
   is the one drawing that can compress (its bars are percentages), so the
   150 lives as a max-height and the plot flexes between 80 and 150. */

export type CollectionsScale = {
  /** How many trailing months this scale covers. */
  months: 6 | 12
  /** The value the plot's top gridline stands for. */
  ceiling: number
  /** Four axis labels, TOP first, already formatted. */
  ticks: string[]
}

/**
 * THE AXIS LABEL PROBLEM, and why this measures.
 *
 * English abbreviates a month to "Jan". Arabic does not abbreviate at all —
 * Intl returns the whole word for `month: "short"`, so December is "ديسمبر" and
 * August is "أغسطس" — and twelve of those in one plot used to be truncated to
 * "ديس…", which is not a word in any language. Shrinking the type is not an
 * option either (ruling 1: nothing below 15px).
 *
 * So the axis LABELS EVERY NTH MONTH instead of cutting words in half: the
 * stride is whatever it takes for a whole label to fit its share of the plot,
 * which is 1 in English at every width, 1 in Arabic when the range is short or
 * the card is wide, and 2 for twelve Arabic months on a laptop. Every month is
 * still drawn, still hovers its own tooltip with its name in full, and still
 * appears in the data table the server renders beside the chart.
 *
 * The estimate is deliberately generous (8px an em plus a gutter at the axis's
 * 15px) and the plot's real width replaces it as soon as the browser has one.
 * ASSUMED_PLOT is the reference's own 1440 plot, so the server already renders
 * the stride a laptop wants and the measurement only ever corrects narrower
 * cards — no reflow on a desktop first paint.
 */
const ASSUMED_PLOT = 672
const labelInk = (chars: number) => chars * 8 + 12
const strideFor = (plotPx: number, count: number, chars: number): number => {
  if (count <= 1) return 1
  const per = (plotPx > 0 ? plotPx : ASSUMED_PLOT) / count
  return Math.max(1, Math.ceil(labelInk(chars) / Math.max(per, 1)))
}

/**
 * THE TOOLTIP ROW — LABEL AND FIGURE ON ONE LINE, WRAPPING MADE IMPOSSIBLE
 * (founder, third report on this panel).
 *
 * WHAT ACTUALLY WRAPPED, precisely. The positioner carried `max-w-56` — a
 * 14rem ceiling — and each row was a bare `flex items-center gap-2` with NO
 * `whitespace-nowrap`. The row's text is one composed string from the band
 * ("Collected: OMR 25,795.000"), which at the panel's 15px measures past
 * 14rem once a dot, a gap and the panel's own padding are counted, so it broke
 * after the colon and a single month read as four lines. Both halves of that
 * are gone below: no cap at all (`max-w-none`), the panel sized from its own
 * widest row (`w-max`) on a 16rem floor that already clears the longest real
 * string — an Arabic month word beside `OMR 25,795.000` — and `nowrap` said
 * out loud on the row AND on each of its two text boxes, so no future width
 * can reintroduce the break.
 *
 * WHY IT SPLITS THE STRING. The band hands this chart `label: figure` already
 * composed, and a single text node cannot put its figure at the inline-end.
 * The split is on the label THIS COMPONENT WAS ALREADY HANDED — the very
 * string the band composed with, not a guessed separator — so the row becomes
 * label at the inline-start, figure at the inline-end, which is exactly the
 * grammar the reports band's tooltip uses (reports/overview/charts.tsx). The
 * two charts of the same figures now hover the same panel in both senses.
 * A string that does not begin with its label is printed WHOLE on one
 * unbroken line, so a caller that composes differently degrades to the old
 * reading rather than to nothing.
 */
const splitRow = (text: string, label: string) =>
  text.startsWith(`${label}:`)
    ? { head: label, figure: text.slice(label.length + 1).trim() }
    : { head: "", figure: text }

const TooltipRow = ({
  swatch,
  text,
  label,
}: {
  swatch: React.ReactNode
  /** The band's composed `label: figure` string. */
  text: string
  /** The label this chart's legend already prints, used to split it back. */
  label: string
}) => {
  const { head, figure } = splitRow(text, label)
  return (
    <p className="numeric mt-0.5 flex items-center justify-between gap-6 whitespace-nowrap tabular-nums">
      <span className="flex items-center gap-2 whitespace-nowrap text-muted-foreground">
        {swatch}
        {head}
      </span>
      <span className="whitespace-nowrap font-medium text-foreground">{figure}</span>
    </p>
  )
}

export const CollectionsChart = ({
  title,
  headingId,
  bars,
  scales,
  labels,
}: {
  /** The card's own title, so the reference's header row — title at the start,
   *  period selector at the end — can be one row owned by one component. */
  title: string
  /** The id the card's `aria-labelledby` points at. */
  headingId: string
  /** Oldest month first. */
  bars: CollectionsBar[]
  /** One entry per range the selector offers, so the gridlines a reader sees
   *  always belong to the months they are looking at. */
  scales: CollectionsScale[]
  labels: {
    collected: string
    expected: string
    range6: string
    range12: string
    rangeLabel: string
    inProgress: string
    /** The one line a screen reader hears in place of the plot. */
    summary: string
  }
}) => {
  // Opens on the widest range the caller offered, which is the whole series.
  const [months, setMonths] = useState<6 | 12>(
    scales[scales.length - 1]?.months ?? 12
  )
  const [hovered, setHovered] = useState<string | null>(null)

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
  const { ticks } = scale
  const shown = bars.slice(Math.max(0, bars.length - months))
  const ceiling = Math.max(1, scale.ceiling)

  const longest = shown.reduce((max, bar) => Math.max(max, bar.short.length), 1)
  const stride = strideFor(plotWidth, shown.length, longest)
  // Counted from the END, so the month a reader cares about most — the latest
  // one — is always the one that keeps its label.
  const labelled = (index: number) => (shown.length - 1 - index) % stride === 0

  return (
    <>
      {/* The reference's header row: the title at the inline-start, the period
          selector at the inline-end. The selector changes how much of the SAME
          twelve-month series is drawn — no new query, no new figure — which is
          why it says months and not dates.

          It wears the SHARED Segmented rather than a re-statement of it: two
          exclusive visible choices is exactly that control's job, and the
          workspace keeps one control family (ui/control.ts and the components
          dressed to it) precisely so cards cannot each invent their own pill.
          The items override Segmented's form-era `type="submit"` because this
          toggle submits nothing — it re-slices a series the client already
          holds.

          Offered only when there is more than one range to choose between: a
          control with a single option is furniture, not a choice. */}
      <DashCardHeader
        id={headingId}
        title={title}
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

      <div className="flex flex-col gap-3 lg:min-h-0 lg:flex-1">
        {/* Two shades need a key; the reference's single series did not. It sits
            under the title as one quiet line rather than competing with the
            selector for the header's inline-end. */}
        <div className="flex flex-wrap items-center gap-x-5 gap-y-1 text-2xs text-tertiary-foreground">
          {/* The dots wear the RESTING fills, because that is the colour the
              bars actually stand in (this round: the brand primary's pastel
              for Collected, the accent's for Expected); the arbitrary values
              spell the runtime tokens (never --color-*, which dies under
              @theme inline). The track dot alone keeps its `--chart-grid`
              edge — a borderless pastel dot at pastel contrast could still
              sink into a busy card, and the grid tone is the one findable
              line both palettes already carry. */}
          <span className="inline-flex items-center gap-2">
            <span aria-hidden className="size-3 rounded-full bg-[var(--chart-bar)]" />
            {labels.collected}
          </span>
          <span className="inline-flex items-center gap-2">
            <span
              aria-hidden
              className="size-3 rounded-full border border-[var(--chart-grid)] bg-[var(--chart-track)]"
            />
            {labels.expected}
          </span>
        </div>

        {/* The plot is one decorative image: every figure in it is spelled out in
            the visually-hidden table the server renders beside this card. */}
        <div
          role="img"
          aria-label={labels.summary}
          className="flex gap-4 lg:min-h-[70px]"
        >
          {/* The value axis. The Figma sets these at 60% of the ink, which
              measures 4.06:1 and fails as text; they are a solid measured
              tertiary here, at the design's own 16px. */}
          <div
            aria-hidden
            className="relative h-[150px] w-20 shrink-0 lg:h-auto"
          >
            {ticks.map((tick, i) => (
              <span
                key={tick + i}
                className="numeric absolute end-0 -translate-y-1/2 text-base text-chart-axis tabular-nums"
                style={{ top: `${(i / (ticks.length - 1)) * 100}%` }}
              >
                {tick}
              </span>
            ))}
          </div>

          <div ref={plotRef} className="min-w-0 grow">
            <div className="relative h-[150px] lg:h-full">
              {ticks.map((_, i) => (
                <span
                  key={i}
                  aria-hidden
                  className={cn("absolute inset-x-0 block", styles.gridline)}
                  style={{ top: `${(i / (ticks.length - 1)) * 100}%` }}
                />
              ))}

              {/* keyed on the RANGE (founder, note 29 second round): a 6↔12
                  toggle unmounts and remounts the whole plot, so the
                  per-column entrance above replays for EVERY bar on every
                  toggle — not only for months new to the screen. */}
              <div key={months} className="absolute inset-0 flex items-end">
                {shown.map((bar, index) => {
                  const collectedPct = (bar.collected / ceiling) * 100
                  const expectedPct = (bar.expected / ceiling) * 100
                  const active = hovered === bar.key
                  /* The tooltip flips sides at the plot's midpoint, which is
                     how it stays BESIDE the pointer without ever leaving the
                     card: the leading half opens toward the inline-end, the
                     trailing half toward the inline-start. Deterministic on
                     the index — no measuring, no flicker. */
                  const tooltipAtStart = index > (shown.length - 1) / 2

                  return (
                    <div
                      key={bar.key}
                      /* The whole share is the hover target, so a 40px bar in a
                         96px column is still easy to hit. px-0.5, down from
                         px-1: half of the gutter the cap release below hands
                         back (founder note 51).

                         The entrance (founder note 38): the plot used to
                         snap into being. Each column now rises a touch and
                         fades in over 500ms — breathing into place, nothing
                         travelling far. The plot is KEYED on the range now
                         (founder note 29, second round), so a 6↔12 toggle
                         remounts every column and this entrance replays for
                         ALL bars — the chart deals itself again rather than
                         patching in only the newly visible months.
                         motion-safe on every entrance class means a
                         reduced-motion reader simply gets the finished chart
                         at once. */
                      /* z-20 on the HOVERED column (founder, note 29): the
                         tooltip hangs beside its column, over the NEIGHBOUR
                         columns — and during the entrance animation those
                         neighbours carry transforms, each a stacking context
                         of its own, so a later sibling's bars painted OVER
                         the earlier column's tooltip. Lifting the hovered
                         column itself above its z-auto siblings puts
                         everything inside it — tooltip included — in front
                         of every bar, whatever the tree order. */
                      /* `isolate` pins a stacking context on EVERY column, not
                         only the animated or hovered ones: the month wash
                         below stands at -z-10, and a negative rung whose
                         nearest stacking context were some ancestor would
                         paint UNDER the card surface and vanish. Isolation
                         keeps it between this column's own background and its
                         bars, in every state, both palettes. */
                      className={cn(
                        "relative isolate flex h-full min-w-0 flex-1 items-end justify-center gap-1 px-0.5 motion-safe:animate-in motion-safe:fade-in-0 motion-safe:slide-in-from-bottom-2 motion-safe:duration-500",
                        active && "z-20"
                      )}
                      onMouseEnter={() => setHovered(bar.key)}
                      onMouseLeave={() => setHovered(null)}
                    >
                      {/* THE MONTH WASH (founder, this round): hovering a month
                          lights its whole column — a full-height vertical band
                          behind the bar pair, the reports chart's recharts
                          cursor band spoken in this chart's own grammar. The
                          tone is the BRAND WASH rather than recharts' fixed
                          muted: `--brand-wash` is the 10%-of-ink surface
                          contrast.ts fits per office and per palette, so the
                          highlight re-brands and theme-flips with everything
                          else (white-label law), and at 70% it stays as quiet
                          as the reports band's 0.4-muted cursor. Behind the
                          bars by -z-10 (the column isolates, see above);
                          pointer-events-none so it can never steal the hover
                          it answers to. motion-safe fade-in only — reduced
                          motion gets the wash at once, and the instant
                          disappearance on leave is exactly what the recharts
                          cursor does. */}
                      {active && (
                        <span
                          aria-hidden
                          className="pointer-events-none absolute inset-x-0 inset-y-0 -z-10 rounded-md bg-brand-wash/70 motion-safe:animate-in motion-safe:fade-in-0 motion-safe:duration-150"
                        />
                      )}

                      {/* THE PAIR (founder note k): collected beside expected.
                          Each bar carries its figure as an inline % height
                          against the range's ceiling — no envelope, no nested
                          percentages — with a 1% floor so a lean month still
                          visibly exists.

                          Widths keep note 51's arithmetic: the two caps of 34
                          plus their 4px seam are the old single bar's 72, so
                          the pair fills exactly the ink the envelope did and
                          pitch-centring is untouched.

                          THE COLOURS ARE THE BRAND'S PASTELS (founder, this
                          round): Collected in `--chart-bar` and Expected in
                          `--chart-track`, both derived by globals.css from
                          the org chain (primary ~38% / accent ~40% into the
                          card by day, the same two hues restated in oklch at
                          night) — one derivation, this page and the reports
                          summary both, repainted by a Branding save.
                          Hover still DEEPENS the pointed-at month (note 38's
                          grammar): each pastel leans 15% toward the
                          foreground — theme-relative by construction, since
                          night flips both tokens. The
                          transition shorthand eases the two properties at two
                          speeds (colour at the hover's 150ms; the height leg
                          stays for completeness, though a range toggle now
                          REMOUNTS the plot — note 29, second round — so bars
                          re-enter rather than morph); motion-safe is the
                          off-switch, so a
                          reduced-motion reader still gets the deepened state,
                          just instantly. */}
                      <div
                        className={cn(
                          "w-full max-w-[2.125rem] rounded-chip motion-safe:[transition:background-color_150ms,height_500ms_ease-out]",
                          active
                            ? "bg-[color-mix(in_oklab,var(--chart-bar)_85%,var(--foreground))]"
                            : "bg-[var(--chart-bar)]",
                          bar.current && "bar-hatch"
                        )}
                        style={{ height: `${Math.max(collectedPct, 1)}%` }}
                      />
                      <div
                        className={cn(
                          "w-full max-w-[2.125rem] rounded-chip motion-safe:[transition:background-color_150ms,height_500ms_ease-out]",
                          active
                            ? "bg-[color-mix(in_oklab,var(--chart-track)_85%,var(--foreground))]"
                            : "bg-[var(--chart-track)]"
                        )}
                        style={{ height: `${Math.max(expectedPct, 1)}%` }}
                      />

                      {/* The tooltip hangs from the TOP OF THE PLOT and sits
                          BESIDE its column (founder note 38: it used to sit on
                          top of the very bar being read). Anchored to the bar's
                          top it would float out of the card whenever a column
                          ran near the ceiling; anchored over the column it hid
                          the column. start-full/end-full are logical, so the
                          side flip mirrors for free under RTL. */}
                      {active && (
                        <div
                          aria-hidden
                          /* `w-max` stays on the POSITIONER: an absolute box
                             shrink-wraps against its containing block, and
                             this one's containing block is a bar column a
                             fraction of the panel's width — without max-content
                             here the panel would wrap against that sliver.
                             The `max-w-56` that used to stand beside it is
                             GONE (founder, third report): a ceiling on a panel
                             whose rows must never break is the thing that
                             breaks them. See TooltipRow at the head of this
                             file for the full account. */
                          className={cn(
                            "pointer-events-none absolute top-0 z-10 w-max",
                            tooltipAtStart ? "end-full me-1.5" : "start-full ms-1.5"
                          )}
                        >
                          {/* THE ONE POPUP DRESS (founder, note 17): every
                              hovering panel in the workspace speaks the unit
                              tile's hover card language — popover surface on a
                              hairline, the lg panel radius, the md shadow,
                              px-2.5/py-1.5, 15px type with a foreground
                              heading over muted lines. The entrance is a small
                              fade and rise (note 10: never a pop) at 150ms, on
                              its OWN element so the enter keyframes never fight
                              the positioner. The dots wear the RESTING fills
                              (round 10's pastel pair), the track dot with the
                              same grid edge the legend dot carries so it is
                              findable on the popover. */}
                          {/* `w-max min-w-64 max-w-none`: the panel takes its
                              width FROM its widest row, never from a guess,
                              and the 16rem floor is measured on the longest
                              string this chart can really print — an Arabic
                              month word over `OMR 25,795.000` at 15px with the
                              dot, the gap-6 seam and px-2.5 counted. Below
                              that the panel would still not wrap (w-max sees
                              to that); the floor is only so a lean month still
                              reads as a panel rather than a label. */}
                          <div className="w-max min-w-64 max-w-none rounded-lg border border-border bg-popover px-2.5 py-1.5 text-start text-xs text-popover-foreground shadow-md animate-in fade-in-0 slide-in-from-bottom-1 duration-150 motion-reduce:animate-none">
                            <p className="font-medium whitespace-nowrap text-foreground">
                              {bar.long}
                            </p>
                            <TooltipRow
                              label={labels.collected}
                              text={bar.collectedText}
                              swatch={
                                <span
                                  aria-hidden
                                  className="size-3 shrink-0 rounded-full bg-[var(--chart-bar)]"
                                />
                              }
                            />
                            <TooltipRow
                              label={labels.expected}
                              text={bar.expectedText}
                              swatch={
                                <span
                                  aria-hidden
                                  className="size-3 shrink-0 rounded-full border border-[var(--chart-grid)] bg-[var(--chart-track)]"
                                />
                              }
                            />
                            {bar.current && (
                              <p className="mt-0.5 whitespace-nowrap text-muted-foreground">
                                {labels.inProgress}
                              </p>
                            )}
                          </div>
                        </div>
                      )}
                    </div>
                  )
                })}
              </div>
            </div>

          </div>
        </div>

        {/* The time axis, under the plot in NORMAL flow (inside the plot box
            the inner h-full pushed it through the card's bottom edge). ms-24
            = the value axis's w-20 + the row's gap-4, so each word still
            stands under its own bar column. A month whose turn the stride
            skips keeps its column and loses only its word — it is never
            abbreviated into one. */}
        <div aria-hidden className="ms-24 flex">
          {shown.map((bar, index) => (
            <span
              key={bar.key}
              className="numeric min-w-0 flex-1 px-1 text-center text-base whitespace-nowrap text-chart-axis tabular-nums"
            >
              {labelled(index) ? bar.short : ""}
            </span>
          ))}
        </div>
      </div>
    </>
  )
}
