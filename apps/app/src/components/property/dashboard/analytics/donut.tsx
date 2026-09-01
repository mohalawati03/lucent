/**
 * THE DONUT — the reference's second chart. It draws whatever breakdown it is
 * handed (today: the expense mix, as the analytics band's "Cost breakdown"
 * card) for the chosen period and building filter.
 *
 * Server-rendered SVG. No library, no client JS, no hydration: it is four arcs,
 * a total and a legend.
 *
 * ── the layout, de-scaled from the export (÷ 0.754861) ──────────────────────
 *
 * The reference draws a 408-wide card holding a thick ring with the total
 * centred in it and a DOTTED LEGEND AT THE INLINE-END, vertically centred
 * against the ring — not stacked underneath it, which is where this legend used
 * to sit. It is beside the ring now.
 *
 * The one number that could not be honoured is the ring's own 226 diameter. The
 * reference's legend is four names and nothing else, 96 wide; ours carries a
 * MONEY FIGURE on every line, because a breakdown whose slices cannot be read
 * as amounts is a picture rather than a chart. Measured in the browser, an
 * Omani figure at the 15px floor is 127px of ink, so a legend row needs 149 and
 * the ring gets what is left of the card's 315–340 of inner width: 136
 * today (note 52 settled it). The ring gave up 90px so that every arc could
 * keep its figure, and the centred
 * total steps 24 → 20 to stay inside the smaller hole (measured: the compact
 * Arabic total "337.4 ألف" is 108px at 24 and would touch the arcs).
 *
 * Below about 1345px of viewport the two genuinely stop fitting side by side and
 * `flex-wrap` drops the legend under the ring rather than crushing a money
 * figure — the same card, one row taller.
 *
 * ── the four tints are CATEGORIES, not brand (ruling 2) ─────────────────────
 *
 * Pastel sage, gold, clay and plum are fixed: a maroon-branded office gets the
 * same four, because "the third slice" means the same thing in every office.
 * Softened as they are (note 19), hue alone certainly cannot carry them —
 * which is why every segment is separated by a gap showing the CARD's own
 * colour and every segment is named in the legend beside its figure. Nobody
 * has to tell sage from clay to read this chart.
 *
 * ── honesty ─────────────────────────────────────────────────────────────────
 *
 * A donut can hold four arcs before it becomes a colour-matching puzzle, and a
 * breakdown may have twenty entries. So the caller hands over the three
 * largest plus one honest "N other" slice — never silently dropped, and never
 * re-scaled: the centred total is the sum of ALL of them, and the
 * visually-hidden table beside the chart still lists every entry with its
 * exact figure. An entry worth nothing is not drawn, because a zero-width arc
 * is a lie about there being something there.
 */

export type DonutSlice = {
  key: string
  label: string
  value: number
  /** Already through lib/format: this file formats nothing. */
  valueText: string
}

/* PASTEL ARCS (founder, note 19): the four series colours mixed well down.
   The mix lives in globals.css now as `--series-N-soft` — one token both this
   ring and the charts spend — because night finally needed its own answer
   (founder note 53, fourth round): the identical light pastel read washed-out
   on the navy card, so the dark bindings re-mix it ~17% toward the card while
   daylight keeps the 42%-on-white value this file used to spell inline. The
   legend's dots share FILL, so they follow by construction. A pastel cannot
   clear the 3:1 non-text gate and is not asked to — the arcs are decorative,
   and the meaning is carried by the legend beside the ring, whose labels and
   figures keep their measured text tones. */
/**
 * THE ONE PASTEL DERIVATION, exported so the reports side cannot drift from it.
 *
 * The founder wants the cost-breakdown ring here and the reports summary's own
 * marks to be the same four pastels. Until now each file spelled the string
 * itself and a comment promised the two matched — and a promise is not a
 * mechanism, which is how the colours came back three rounds running. So
 * reports/overview/summary-parts.tsx imports THIS function now: one expression,
 * two pages, and a change to the mix moves both in the same edit.
 *
 * Index 0-3 cycles the four. The token is `--series-N-soft`, which globals.css
 * declares as `color-mix(in oklab, var(--series-N) 42%, white)` by day and, at
 * night, that same 42%-into-white pastel re-mixed 75/25 toward `--dark-card`
 * (the light value alone read washed-out on the navy card). Both palettes are
 * bound in globals.css, so ONE var() paints correctly in light and in dark, and
 * neither this ring nor the reports page carries a palette branch.
 *
 * The RUNTIME token, never the `@theme inline` name: `--color-*` does not reach
 * the browser, so `var(--color-series-1-soft)` computes to nothing and the
 * whole ring renders invisible.
 */
export const donutSliceFill = (index: number) =>
  `var(--series-${(index % 4) + 1}-soft)`

const FILL = [0, 1, 2, 3].map(donutSliceFill)

const R = 46
const C = 2 * Math.PI * R
const STROKE = 18
const R_IN = R - STROKE / 2
const R_OUT = R + STROKE / 2
/** The visible surface-coloured gap between arcs, in path units at the
 *  centreline. 4.5 (founder note 42's first round set it): enough air that
 *  the segment ends read as chosen, still well under the 6 the founder
 *  already rejected as "arcs sitting too far apart". The gap's edges are
 *  radial, exactly as stroke-dash edges were, so the seam reads identically. */
const GAP = 4.5
/** ONE SHAPE FOR EVERY END (founder note 42, second round). The previous
 *  answer — a butt-capped stroke fused with a shorter round-capped underlay —
 *  still put TWO cap geometries on screen, and the founder read them as two
 *  shapes. So the stroke trick is retired: each slice is now ONE filled path,
 *  an annular sector whose four corners all carry the same explicit radius.
 *  CORNER = 3 of the half-stroke's 9: visibly rounded, nowhere near the
 *  lozenge's full semicircle, and identical at both ends of every arc by
 *  construction. A sliver too narrow for the full radius shrinks its corners
 *  with the slice (see `sectorPath`) instead of changing shape. */
const CORNER = 3

/** A point on the ring, in the viewBox's own coordinates. The svg is rotated
 *  -90° by CSS, so angle 0 here lands at twelve o'clock on screen. */
const pt = (radius: number, angle: number) =>
  `${(60 + radius * Math.cos(angle)).toFixed(3)} ${(60 + radius * Math.sin(angle)).toFixed(3)}`

/**
 * One slice as ONE path: an annular sector from `a0` spanning `span` radians,
 * all four corners rounded at the same radius (note 42 above).
 *
 * The corner circles are exact tangents, not eyeballed insets: a corner of
 * radius r meeting the outer edge sits its centre at R_OUT − r, an angular
 * asin(r / (R_OUT − r)) inside the radial face, and touches that face at
 * √((R_OUT − r)² − r²) — same construction at the inner edge with R_IN + r.
 * The corner radius clamps to R_IN·sin(span/4) so a hair-thin slice keeps a
 * proportionally rounded sliver rather than corners wider than itself:
 * asin(r/(R_IN + r)) < span/4 then holds on both edges, so the arcs between
 * the corners can never run negative.
 */
const sectorPath = (a0: number, span: number) => {
  const a1 = a0 + span
  const r = Math.min(CORNER, R_IN * Math.sin(span / 4))
  const dOut = Math.asin(r / (R_OUT - r))
  const dIn = Math.asin(r / (R_IN + r))
  const footOut = Math.sqrt((R_OUT - r) ** 2 - r * r)
  const footIn = Math.sqrt((R_IN + r) ** 2 - r * r)
  const largeOut = span - 2 * dOut > Math.PI ? 1 : 0
  const largeIn = span - 2 * dIn > Math.PI ? 1 : 0
  /* Clockwise around the boundary (sweep 1 everywhere except the inner arc,
     which runs back against the angle): outer arc, corner, radial face in,
     corner, inner arc, corner, radial face out, corner, close. */
  return [
    `M ${pt(R_OUT, a0 + dOut)}`,
    `A ${R_OUT} ${R_OUT} 0 ${largeOut} 1 ${pt(R_OUT, a1 - dOut)}`,
    `A ${r} ${r} 0 0 1 ${pt(footOut, a1)}`,
    `L ${pt(footIn, a1)}`,
    `A ${r} ${r} 0 0 1 ${pt(R_IN, a1 - dIn)}`,
    `A ${R_IN} ${R_IN} 0 ${largeIn} 0 ${pt(R_IN, a0 + dIn)}`,
    `A ${r} ${r} 0 0 1 ${pt(footIn, a0)}`,
    `L ${pt(footOut, a0)}`,
    `A ${r} ${r} 0 0 1 ${pt(R_OUT, a0 + dOut)}`,
    "Z",
  ].join(" ")
}

export const Donut = ({
  slices,
  total,
  totalUnit,
  totalExact,
  totalLabel,
  summaryLabel,
}: {
  slices: DonutSlice[]
  /**
   * The centred figure, COMPACT and WITHOUT its currency ("337.4K"), with the
   * unit on its own line beneath. The hole of this ring is about 84px across
   * (74 path units at the size-34 render, note 52)
   * and an Omani twelve-month total is "OMR 337,423.000"; compacted with its
   * currency inline it is still "OMR 337.4 ألف" in Arabic, which overruns the
   * hole and crosses the arcs. A figure that cannot be read inside a ring is
   * not a figure, it is a texture. The exact total, in full, with its currency,
   * is the last line of the legend beside it.
   */
  total: string
  /** The currency code, under the figure: "OMR". */
  totalUnit: string
  /** The exact total, and the words that name it, for the legend's foot. */
  totalExact: string
  totalLabel: string
  /** The one line a screen reader hears in place of the ring. */
  summaryLabel: string
}) => {
  const sum = slices.reduce((acc, s) => acc + s.value, 0)
  if (sum <= 0) return null

  /* Each arc starts where the ones before it end. Derived per slice rather
     than accumulated in a closure: there are at most four of them, and a render
     that mutates nothing is a render that cannot drift.

     The centreline arithmetic is the old stroke-dash arithmetic, translated to
     angles: the slice's share minus half the seam at each boundary (floored at
     the same 0.5 units, so a hair-thin share still states that its category
     exists), handed to `sectorPath` as a start angle and a span. */
  const arcs = slices.map((slice, index) => {
    const before = slices.slice(0, index).reduce((sum2, s) => sum2 + s.value, 0)
    const length = (slice.value / sum) * C
    const drawn = Math.max(length - GAP, 0.5)
    const start = ((before / sum) * C + GAP / 2) / R
    return {
      ...slice,
      d: sectorPath(start, drawn / R),
      tone: FILL[index % FILL.length],
    }
  })

  return (
    /* Ring and legend on one line, as the reference has them. `flex-wrap` is
       the whole responsive story: the legend keeps a 136px floor
       (min-w-34, on the ul below), so on a card too narrow to hold both it
       drops beneath the ring instead of squeezing a money figure into
       nothing.

       SPREAD ACROSS THE CARD (founder note 32, superseding note 52's centred
       pair): the card's whitespace is to be USED, not pooled — so the max-w-48
       centring ceiling is gone and the flex-1 legend takes every pixel the
       ring leaves, running its names from beside the ring to its figures at
       the card's far edge, with a real gap-x-6 breath between ring and
       ledger instead of the pressed 10px. justify-center now only matters on
       the wrapped narrow card, where it centres the ring over the full-width
       legend. */
    <div className="flex flex-wrap items-center justify-center gap-x-6 gap-y-6">
      {/* size-34 = 136px, up from 120 (founder note 52: the centred total sat
          cramped — the hole grows 74px → 84px with the ring). The budget after
          note 32's real gap: ring 136 + gap 24 + the legend's 136 floor = 296
          against the xl third-column card's measured ~315–340 of inner width,
          so the pair still fits on one line there and the unbounded flex-1
          legend spends whatever is left. Below that width `flex-wrap` still
          drops the legend under the ring rather than crushing a money
          figure. */}
      <div className="relative size-34 shrink-0">
        <svg
          viewBox="0 0 120 120"
          className="size-full"
          role="img"
          aria-label={summaryLabel}
          /* -90deg: the ring starts at twelve o'clock, as the design draws it.
             It is not mirrored under RTL — a clock face reads the same way in
             both languages, and the legend beside it carries the reading order. */
          style={{ transform: "rotate(-90deg)" }}
        >
          {/* ONE layer per slice (founder note 42, second round): a filled
              rounded-sector path, so every end of every arc is the same
              slightly-rounded shape by construction — there is no second
              stroke left to disagree with it. */}
          {arcs.map((arc) => (
            <path key={arc.key} d={arc.d} fill={arc.tone} />
          ))}
        </svg>
        {/* The centred figure steps text-xl → text-lg (founder note 32: the
            hole read cramped) — the compact total now clears the arcs with
            visible air instead of touching them, and the unit line keeps its
            own quiet size beneath. */}
        <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center px-6 text-center">
          <p className="numeric text-lg leading-tight font-semibold text-foreground tabular-nums">
            {total}
          </p>
          <p className="numeric text-2xs text-tertiary-foreground">{totalUnit}</p>
        </div>
      </div>

      {/* The legend IS the chart's key and its data table in one: a dot, the
          name and the figure on ONE line, like a ledger row — so the arcs
          never have to be told apart by colour alone, and the whole legend
          stands no taller than the ring beside it (a stacked name-over-amount
          legend was ~290px tall, and it alone kept this card from sharing a
          laptop screen with the chart).

          min-w-34 is the WRAP FLOOR, not a nicety (founder note 52): with
          min-w-0 the legend had no width it refused to give up, so a narrow
          card crushed and clipped the ledger rows in place and the wrap
          never fired. At a 136px floor the flex line breaks first and the
          legend drops BELOW the ring, with the card's full width to spend.

          NO CEILING ANY MORE (founder note 32, reversing note 52's max-w-48):
          the founder wants the ring and the ledger spread across the card's
          width, so the flex-1 runs unbounded again — names beside the ring,
          figures at the card's far edge — and the row gap between ledger
          lines steps 6px → 8px so the taller column breathes too. */}
      <ul className="flex min-w-34 flex-1 flex-col gap-2">
        {arcs.map((arc) => (
          <li key={arc.key} className="flex items-center gap-1.5">
            <span
              aria-hidden
              className="size-2.5 shrink-0 rounded-full"
              style={{ background: arc.tone }}
            />
            <span className="min-w-0 grow truncate text-2xs text-tertiary-foreground">
              {arc.label}
            </span>
            <span className="numeric shrink-0 text-2xs font-medium text-foreground tabular-nums">
              {arc.valueText}
            </span>
          </li>
        ))}
        {/* The exact total the ring can only show compacted. */}
        <li className="flex items-center gap-1.5 border-t border-hairline pt-2">
          <span className="min-w-0 grow truncate text-2xs text-tertiary-foreground">
            {totalLabel}
          </span>
          <span className="numeric shrink-0 text-2xs font-semibold text-foreground tabular-nums">
            {totalExact}
          </span>
        </li>
      </ul>
    </div>
  )
}
