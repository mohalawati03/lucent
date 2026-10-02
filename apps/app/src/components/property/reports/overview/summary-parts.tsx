import Link from "next/link"
import { InfoIcon } from "lucide-react"

import { Skeleton } from "@/components/ui/skeleton"
import { Tooltip } from "@/components/ui/tooltip"
import { cn } from "@/lib/utils"

import { donutSliceFill } from "../../dashboard/analytics/donut"
import { DashCard } from "../../dashboard/shell/card"
import graphicStyles from "../../dashboard/kpi/graphics.module.css"

/**
 * THE SUMMARY'S SHARED PARTS — one source of truth for the pieces the compact
 * band on the reports landing and the FULL summary report page both draw.
 *
 * They used to be two copies of the same markup, one per file, and copies
 * drift: the founder has sent the summary's colours back three times now, and
 * every round cost two edits instead of one. A rail, a segment, a legend dot
 * and a headline plane are declared here once, so a colour ruling lands on
 * both surfaces in the same breath.
 *
 * ── THE ONE PALETTE (founder, colour round 26b) ─────────────────────────────
 *
 * "The summary cards' accents must be the same pastels as the overview's cost
 * breakdown donut." This file now spends the donut's own derivation LITERALLY
 * rather than a matching copy of it: `seriesSoft` below IS
 * `donutSliceFill` from dashboard/analytics/donut.tsx, imported.
 *
 * It used to be a second declaration of the same template string with a comment
 * promising the two agreed, and that promise is exactly what failed three
 * rounds running — a colour ruling landed on one file and the other kept its
 * old mix. An import cannot fall out of step: an accent here and an arc there
 * are the same expression, and a change to the mix moves both at once.
 *
 * What the expression resolves to: `--series-N-soft`, which globals.css
 * declares as `color-mix(in oklab, var(--series-N) 42%, white)` by day and, at
 * night, that pastel re-mixed 75/25 toward `--dark-card`. Both palettes are
 * bound there, so one var() is correct in light and dark with no branch here.
 *
 * RUNTIME NAMES ONLY (`--series-N-soft`, never `--color-series-N-soft`):
 * globals.css declares its palette under `@theme inline`, so the `--color-*`
 * aliases exist only at build time inside Tailwind class names. One inside a
 * style attribute resolves to nothing and the mark silently vanishes, which is
 * exactly where every colour in this file is spent.
 *
 * A pastel cannot clear the 3:1 non-text gate and is not asked to: every mark
 * here is aria-hidden decoration, and the figure it belongs to is spelled out
 * beside it in the measured text tones.
 */

/** The donut's four fills, in the donut's order — the donut's own function,
 *  re-exported under this file's name so every call site here reads the same
 *  as it always did. See the note above for why it is an import. */
export const seriesSoft = donutSliceFill

/** The Tailwind class form, for the one place that dresses a CHILD rather than
 *  a style attribute (the Meter's own fill span). Same four values. Spelled as
 *  four whole literals because Tailwind scans source text: a class name built
 *  from a template string is never generated. */
const SOFT_FILL_CLASS = [
  "[&>span]:bg-[var(--series-1-soft)]",
  "[&>span]:bg-[var(--series-2-soft)]",
  "[&>span]:bg-[var(--series-3-soft)]",
  "[&>span]:bg-[var(--series-4-soft)]",
] as const

export const seriesSoftFill = (index: number) =>
  SOFT_FILL_CLASS[index % SOFT_FILL_CLASS.length]

/**
 * A card's headline figure over its quiet label: ink at the stat card's weight
 * with tabular digits, over the 2xs tertiary label the overview's corners wear,
 * so a figure reads the same wherever the workspace prints it.
 */
export const Stat = ({ value, label }: { value: string; label: string }) => (
  <div className="flex flex-col">
    <span className="numeric text-2xl font-medium text-foreground tabular-nums">
      {value}
    </span>
    <span className="text-2xs text-tertiary-foreground">{label}</span>
  </div>
)

export const EmptyNote = ({ children }: { children: React.ReactNode }) => (
  <p className="py-8 text-center text-base text-muted-foreground">{children}</p>
)

/**
 * THE VACANCY COST BODY (founder, round 10, restructured this round: "still
 * too much empty white"). One shared body for the two surfaces that draw this
 * card (the landing band and the full summary report), because the last three
 * colour rounds proved twice-written markup drifts.
 *
 * What stands, in the founder's own order:
 *   - the headline OMR figure STAYS, at the Stat's exact type;
 *   - round 10's two muted STAT TILES are gone — two plates in a half-empty
 *     card read as furniture filling space. "Vacant units" and "Monthly rent
 *     forgone" are two COMPACT LINES now, label at the inline-start and
 *     figure at the inline-end on a shared hairline ledger, the reading a
 *     two-fact ledger always wanted; `mt-auto` sinks the ledger to the card's
 *     foot so the body stretches into the white instead of pooling under the
 *     headline;
 *   - a SLIM SHARE BAR joins between headline and ledger when the caller can
 *     say the portfolio's size: the vacant share of all units, drawn in the
 *     BRAND primary's own pastel (the same ~38%-into-the-card mix the
 *     collections bars ride, spelled on the runtime chain so a re-brand
 *     repaints it in both palettes) over the neutral muted remainder. It
 *     rides SeriesBar, so it inherits the 3px sliver floor and the fade the
 *     global reduced-motion kill-switch zeroes. Decorative by construction —
 *     aria-hidden, with both figures spelled in the ledger beside it;
 *   - the long formula sentence stays BEHIND the quiet ⓘ beside the
 *     headline's label. ui/tooltip's own doctrine bans info-icon tooltips,
 *     and that rule is knowingly spent here BY THE FOUNDER ("a quiet info
 *     tooltip on a small ⓘ affordance, or drop it entirely"): the fact it
 *     carries is a formula footnote, not an operating instruction, and it
 *     still lives reachably in full inside the vacancy report the card links
 *     to — so the tooltip repeats, it does not hide. The trigger is a real
 *     button (focusable, named), per the tooltip's own keyboard rule.
 *
 * The rows are plain flex: `<dt>` before `<dd>` is now also the visual order
 * (label leads, figure ends), so no col-reverse trick is needed, and the
 * logical justify-between mirrors under RTL for free.
 *
 * ── THE LEDGER, MADE LEGIBLE (founder, this round: "difficult to read") ─────
 *
 * The lines were RIGHT and unreadable: a 15px label squeezed against a 16px
 * figure inside a 6px-padded row, two of them stacked on a hairline. Nothing
 * about that says "two facts"; it says "small print". Density was never the
 * point here — there are exactly two rows, and the card has room.
 *
 * So the row is re-cut for SCANNING, on the three axes that carry a hierarchy
 * when the type scale itself cannot (it floors at 15px, ruling 1):
 *
 *   height   `min-h-9` — a 36px row, up from ~24. Air between the two facts is
 *            what lets an eye land on one without reading the other.
 *   ink      the label steps up to the body size (`text-sm`) and stays in the
 *            quiet tertiary tone; the figure keeps the medium weight in full
 *            foreground. Same two words, opposite ends of the contrast range,
 *            so weight and tone do the separating that size cannot.
 *   metre    `items-center` rather than baseline (a baseline row with a
 *            min-height parks its text at the top of its own box and reopens
 *            the crowding), and `gap-4` so a long Arabic label never touches
 *            its figure. The figure takes `shrink-0`: the label wraps or
 *            truncates before a number ever does.
 *
 * The hairlines stay exactly as subtle as they were — `divide-hairline` is the
 * faintest rule the palette owns, and with 36px rows it is enough.
 */
export const VacancyCost = ({
  lostRevenue,
  lostRevenueLabel,
  formulaNote,
  formulaButtonLabel,
  facts,
  share,
}: {
  /** The headline figure — the one number this card exists to say. */
  lostRevenue: string
  lostRevenueLabel: string
  /** The full formula sentence (`notes.lostRevenue`), tooltip-only now. */
  formulaNote: string
  /** The ⓘ button's accessible name. */
  formulaButtonLabel: string
  /** The compact lines: vacant units, monthly rent forgone. */
  facts: { value: string; label: string }[]
  /** Vacant units of all units, for the slim share bar. Omitted (or a zero
   *  total) simply drops the bar — the ledger still says both figures. */
  share?: { vacant: number; total: number }
}) => (
  <>
    <div className="flex flex-col">
      <span className="numeric text-2xl font-medium text-foreground tabular-nums">
        {lostRevenue}
      </span>
      <span className="flex items-center gap-1 text-2xs text-tertiary-foreground">
        {lostRevenueLabel}
        <Tooltip content={formulaNote}>
          <button
            type="button"
            aria-label={formulaButtonLabel}
            /* -m-1/p-1 grows the hit area without moving the glyph; the rest
               ink is the neutral muted rung waking to foreground — quiet
               furniture, never the brand. */
            className="-m-1 rounded-full p-1 text-muted-foreground transition-colors duration-150 hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/40 focus-visible:outline-none motion-reduce:transition-none"
          >
            <InfoIcon className="size-3.5" aria-hidden />
          </button>
        </Tooltip>
      </span>
    </div>
    {share && share.total > 0 && share.vacant > 0 && (
      /* The vacant share stands in the brand pastel; the occupied remainder
         is the neutral muted band, so the bar says "this much of the office
         stands empty" in the office's own colour.

         THE PASTEL IS `--chart-bar`, not a hand-spelled copy of its recipe.
         By day the two are the same string to the character — globals.css
         declares --chart-bar as exactly this mix — but the copy had no night
         half: at night --primary is the LIFTED brand tone and --card is the
         navy card, so the spelling computed #2a466b, 1.56:1 off the card it
         was drawn on, and this bar quietly went out. The token carries both
         palettes (the dark block sinks its own twin to 6.52:1) and is the
         same pastel the two collections charts spend, so the office's colour
         means one thing on this page. Runtime name only: --color-* is a
         compile-time Tailwind alias and resolves to nothing here. */
      <SeriesBar
        thickness="h-1.5"
        parts={[
          {
            key: "vacant",
            value: share.vacant,
            fill: "var(--chart-bar)",
          },
          {
            key: "occupied",
            value: Math.max(0, share.total - share.vacant),
            fill: "var(--muted)",
          },
        ]}
      />
    )}
    <dl className="mt-auto flex flex-col divide-y divide-hairline">
      {facts.map((fact) => (
        <div
          key={fact.label}
          className="flex min-h-9 items-center justify-between gap-4 py-1"
        >
          <dt className="min-w-0 text-sm text-tertiary-foreground">{fact.label}</dt>
          <dd className="numeric shrink-0 text-base font-medium text-foreground tabular-nums">
            {fact.value}
          </dd>
        </div>
      ))}
    </dl>
  </>
)

/**
 * The numbers behind a chart, for a reader who cannot see it.
 *
 * `block`, not the bare sr-only: a display:table box cannot be clamped below
 * its min-content width, and sr-only's own white-space:nowrap makes that the
 * full unwrapped row, so this "hidden" table stayed 367px wide and pushed the
 * PAGE sideways at 390px. `block` lets the clamp bite; the role attributes keep
 * the table semantics a screen reader needs.
 */
export const HiddenDataTable = ({
  caption,
  head,
  rows,
}: {
  caption: string
  head: string[]
  rows: string[][]
}) => (
  <table role="table" className="sr-only block">
    <caption>{caption}</caption>
    <thead>
      <tr>
        {head.map((h) => (
          <th key={h} scope="col">
            {h}
          </th>
        ))}
      </tr>
    </thead>
    <tbody>
      {rows.map((r, i) => (
        <tr key={i}>
          {r.map((cell, j) =>
            j === 0 ? (
              <th key={j} scope="row">
                {cell}
              </th>
            ) : (
              <td key={j}>{cell}</td>
            )
          )}
        </tr>
      ))}
    </tbody>
  </table>
)

/**
 * A headline plane: the label, the figure, a QUIET CAPTION under it, and an
 * honest part-to-whole mark at the foot. The whole card is one doorway into
 * the report behind the number.
 *
 * ── the caption replaced a pill (founder, note 26b) ─────────────────────────
 *
 * "82% of expected" used to ride in a tinted, dotted pill at the card's top
 * corner, and the founder read the four of them as a machine's own commentary
 * rather than the office's own figures. So the pill is gone entirely: no plate,
 * no dot, no border. What is left is one caption line sitting directly beneath
 * the figure it qualifies, in the tertiary tone at 75%, so it reads as an aside
 * to the number rather than a second label competing with the first.
 *
 * It is not set smaller in PIXELS than the label above it because it cannot be:
 * the type scale floors at 15px (ruling 1, nothing below it) and 2xs is already
 * that floor. The step down is spent on WEIGHT and OPACITY instead, the only
 * axis left and the one that actually carries "quieter" here: the label is
 * medium at full tertiary, the caption regular at three quarters of it.
 *
 * Borderless by the founder's rule (note 8): the warm canvas separates the
 * plane, the hover is the brand wash alone and nothing travels. The link drops
 * its own focus outline because an outline on a zero-height inline box is a
 * line through the label, so the card takes the ring in its place.
 */
export const HeadlineCard = ({
  label,
  value,
  href,
  caption,
  graphic,
}: {
  label: string
  value: string
  href: string
  /** The one quiet line under the figure. See the note above. */
  caption?: string
  graphic?: React.ReactNode
}) => (
  <DashCard
    className={cn(
      "relative gap-3 p-5 transition-colors duration-200 hover:bg-brand-wash/40",
      "has-[a:focus-visible]:outline-2 has-[a:focus-visible]:outline-offset-2 has-[a:focus-visible]:outline-ring"
    )}
  >
    <Link
      href={href}
      className="text-2xs font-medium text-tertiary-foreground before:absolute before:inset-0 before:rounded-card focus-visible:outline-none"
    >
      {label}
    </Link>
    <span className="flex flex-col gap-0.5">
      <span className="numeric text-3xl font-medium text-foreground tabular-nums">
        {value}
      </span>
      {caption && (
        <span className="text-2xs font-normal text-tertiary-foreground/75">
          {caption}
        </span>
      )}
    </span>
    {graphic && <span className="mt-auto block pt-1">{graphic}</span>}
  </DashCard>
)

/**
 * A part-to-whole bar in the donut's pastels: the micro-graphic kit's
 * SegmentBar geometry (2px surface gaps, a 3px floor so a sliver still states
 * that its category exists, the fade entrance the global reduced-motion
 * kill-switch zeroes) with the fill handed in per part, because the kit's own
 * tone axis speaks brand and status hues while the summary speaks the four
 * pastels. Decorative by construction: aria-hidden, with the legend beside it
 * carrying every name and figure.
 */
export const SeriesBar = ({
  parts,
  thickness = "h-2",
}: {
  parts: { key: string; value: number; fill: string }[]
  thickness?: string
}) => {
  const drawn = parts.filter((part) => part.value > 0)
  const total = drawn.reduce((sum, part) => sum + part.value, 0)
  if (total <= 0) return null

  return (
    <span
      aria-hidden
      className={cn("flex w-full gap-[2px]", thickness, graphicStyles.fade)}
    >
      {drawn.map((part) => (
        <span
          key={part.key}
          className={cn("block rounded-full", thickness)}
          style={{
            flexGrow: part.value,
            flexBasis: 0,
            minInlineSize: "3px",
            background: part.fill,
          }}
        />
      ))}
    </span>
  )
}

/**
 * THE EXPENSE MIX PANEL (founder, this round: "it renders one row and reads
 * empty"). One shared body for the landing band and the full summary report,
 * for the same reason VacancyCost is one — twice-written markup drifts.
 *
 * ── what was wrong, and it was not the data ────────────────────────────────
 *
 * The old body was a bar list measured against its own LARGEST row: label,
 * track, amount. With five categories that is a fine ranking. With ONE it is a
 * single line whose bar is, by construction, always 100% — a row that says
 * nothing sitting in a card sized for a chart, with the rest of the plane left
 * white. The founder read that as a broken panel, and a panel that looks
 * broken on real data IS broken, whatever the query returned.
 *
 * ── the composition, which reads at one category and at eight ──────────────
 *
 * The mix is a PART-TO-WHOLE fact, so it is drawn as one now, in the grammar
 * the cheque pipeline beside it already speaks (SeriesBar over a legend):
 *
 *   headline   the window's total expense figure, INSIDE the panel, at the
 *              Stat's exact type — the number the mix is a breakdown OF. It
 *              lives here rather than in each caller so the two surfaces
 *              cannot print it two ways.
 *   bar        one slim stacked bar, a segment per category in the donut's
 *              pastels. With a single category it fills the width in that
 *              category's own colour, which is the honest picture: all of it
 *              is Maintenance. That is a composition, not a lonely row.
 *   rows       swatch, name, SHARE, exact amount — the share is what the bar
 *              means, spelled out, so the mark stays decoration. Rows are cut
 *              to the vacancy ledger's own metre (36px, `items-center`,
 *              tertiary label against a foreground figure) so the two panels
 *              of one band scan the same way.
 *
 * ── the two footnotes are GONE (founder, this round) ───────────────────────
 *
 * The panel used to close on two grey lines: "No other categories recorded in
 * this window" whenever the mix held under three rows, and a standing caption
 * saying expenses are grouped by category and each share is of the window
 * total. The founder read both as instruction rather than information — the
 * bar, the shares and the total already say all of it — so the rendering and
 * both message keys are deleted rather than hidden. The panel now ends on its
 * last category, which is the substance.
 *
 * `fill` survives them: the card is a flex column, so a growing panel owns the
 * row's leftover height rather than the white owning it. It stays a PROP
 * rather than a default because it is only true when this panel is the card's
 * LAST block — the landing band. In the full report a ruled table follows and
 * the packing is correct there.
 *
 * Colour: the donut's four pastels through `seriesSoft`, which is the donut's
 * OWN function imported (see the head of this file). Every pastel is
 * aria-hidden decoration with its figure spelled beside it. Logical CSS only,
 * so RTL mirrors for free.
 */
export const ExpenseMix = ({
  rows,
  ariaLabel,
  total,
  fill,
}: {
  /** Biggest first, as the query returns them; `share` is already formatted. */
  rows: { label: string; amountBaisa: number; amount: string; share: string }[]
  ariaLabel: string
  /** The panel's own headline: the window's total, and what it counts. */
  total: { value: string; label: string }
  /** Set when this panel is the card's last block — see the note above. */
  fill?: boolean
}) => (
  <div className={cn("flex flex-col gap-3", fill && "grow")}>
    <div className="flex flex-col">
      <span className="numeric text-2xl font-medium text-foreground tabular-nums">
        {total.value}
      </span>
      <span className="text-2xs text-tertiary-foreground">{total.label}</span>
    </div>

    <SeriesBar
      thickness="h-2.5"
      parts={rows.map((r, index) => ({
        key: r.label,
        value: r.amountBaisa,
        fill: seriesSoft(index),
      }))}
    />

    <ul aria-label={ariaLabel} className="flex flex-col divide-y divide-hairline">
      {rows.map((r, index) => (
        <li
          key={r.label}
          className="flex min-h-9 items-center justify-between gap-4 py-1"
        >
          <span className="flex min-w-0 items-center gap-2">
            <span
              aria-hidden
              className="size-2.5 shrink-0 rounded-[3px]"
              style={{ background: seriesSoft(index) }}
            />
            <span className="truncate text-sm text-tertiary-foreground" title={r.label}>
              {r.label}
            </span>
            {/* The share reads as part of the name's own quiet phrase
                ("Maintenance 100%") rather than a third tone in the row: one
                measured tertiary for both, with the amount as the only ink. */}
            <span className="numeric shrink-0 text-2xs text-tertiary-foreground tabular-nums">
              {r.share}
            </span>
          </span>
          {/* An exact figure is ink (note 65), never a grey annotation. */}
          <span className="numeric shrink-0 text-base font-medium text-foreground tabular-nums">
            {r.amount}
          </span>
        </li>
      ))}
    </ul>
  </div>
)

/**
 * The key beside a SeriesBar: a swatch in the SAME `seriesSoft(index)` the bar
 * drew, the count, the name and the exact money. Key and mark cannot drift
 * because both map over one array in one order, and identity never rides on
 * hue: every row names its own status in words.
 */
export const SeriesLegend = ({
  rows,
}: {
  rows: { key: string; count: string; label: string; amount: string }[]
}) => (
  <ul className="flex flex-col gap-2">
    {rows.map((row, index) => (
      <li key={row.key} className="flex items-center justify-between gap-3">
        <span className="flex min-w-0 items-center gap-1.5">
          <span
            aria-hidden
            className="size-2 shrink-0 rounded-[3px]"
            style={{ background: seriesSoft(index) }}
          />
          <span className="numeric text-sm font-semibold text-foreground tabular-nums">
            {row.count}
          </span>
          <span className="truncate text-xs text-muted-foreground">{row.label}</span>
        </span>
        <span className="numeric text-xs text-foreground tabular-nums">{row.amount}</span>
      </li>
    ))}
  </ul>
)

// ── the full report page's own furniture ─────────────────────────────────────

export type SummaryCol = {
  label: string
  align?: "start" | "end"
  /** Steps out below this width when a row carries more columns than a phone
   *  can hold. Never the section's headline figure. */
  hide?: "sm" | "md"
}

export type SummaryCell = { text: string; numeric?: boolean; muted?: boolean }

/* Static strings, because Tailwind scans source text: a template-built
   `hidden ${w}:table-cell` is never generated. */
const HIDE: Record<"sm" | "md", string> = {
  sm: "hidden sm:table-cell",
  md: "hidden md:table-cell",
}

/** The column's own responsive rule, or nothing. A helper rather than an
 *  inline guard so the three cell renderers below read the same. */
const hideClass = (col: SummaryCol | undefined) =>
  col?.hide ? HIDE[col.hide] : undefined

/**
 * A section's data table, in the reports' own ledger dress (report-view.tsx):
 * a quiet transparent header, a hairline under every row, tabular figures and
 * a heavy rule over the totals. Those rules are the ledger's own ink, not a
 * card's border, which is why they survive the founder's borderless ruling.
 *
 * It carries NO surface of its own: it is drawn INSIDE a DashCard that already
 * owns the plane and its padding, so a second `bg-card` here would be a card
 * inside a card. The outer cells drop their inline padding
 * (`first:ps-0 last:pe-0`) so the first and last columns stand flush with the
 * card's own padding and the section reads as one block rather than an inset
 * box.
 *
 * Unsortable on purpose: a summary section is a fixed projection of the whole
 * portfolio, and the report it links to is where a column becomes clickable.
 */
export const SummaryTable = ({
  caption,
  columns,
  rows,
  total,
}: {
  /** Names the table for a screen reader; the visible heading is the card's. */
  caption: string
  columns: SummaryCol[]
  rows: SummaryCell[][]
  total?: SummaryCell[]
}) => (
  <table className="w-full border-collapse text-sm">
    <caption className="sr-only">{caption}</caption>
    <thead className="border-b border-hairline text-xs text-muted-foreground">
      <tr>
        {columns.map((col, i) => (
          <th
            key={i}
            scope="col"
            className={cn(
              "px-2 py-2 font-medium first:ps-0 last:pe-0",
              col.align === "end" ? "text-end" : "text-start",
              hideClass(col)
            )}
          >
            {col.label}
          </th>
        ))}
      </tr>
    </thead>
    <tbody>
      {rows.map((row, ri) => (
        <tr key={ri} className="border-b border-hairline last:border-0">
          {row.map((cell, ci) => (
            <td
              key={ci}
              className={cn(
                "px-2 py-2 align-top first:ps-0 last:pe-0",
                columns[ci]?.align === "end" ? "text-end" : "text-start",
                cell.numeric && "numeric tabular-nums",
                cell.muted && "text-muted-foreground",
                hideClass(columns[ci])
              )}
            >
              {cell.text}
            </td>
          ))}
        </tr>
      ))}
    </tbody>
    {total && (
      <tfoot>
        <tr className="border-t-2 border-foreground/70 font-semibold">
          {total.map((cell, ci) => (
            <td
              key={ci}
              className={cn(
                "px-2 py-2 first:ps-0 last:pe-0",
                columns[ci]?.align === "end" ? "text-end" : "text-start",
                cell.numeric && "numeric tabular-nums",
                hideClass(columns[ci])
              )}
            >
              {cell.text}
            </td>
          ))}
        </tr>
      </tfoot>
    )}
  </table>
)

/**
 * The figure band a report opens and closes with (report-view.tsx's key
 * figures): a quiet 2xs tertiary label over an ink figure at the stat card's
 * weight. Borderless planes parted by the canvas, never a bordered grid.
 */
export const FigureBand = ({
  figures,
}: {
  figures: { label: string; value: string }[]
}) => (
  <dl className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-5">
    {figures.map((figure, i) => (
      <div key={i} className="flex min-w-0 flex-col rounded-card bg-card p-5">
        <dt className="text-2xs font-medium text-tertiary-foreground">{figure.label}</dt>
        {/* 20px below 2xl (founder, 2026-10-02: figures spilling out of
            their cards on iPads and laptops). An Omani amount like
            "OMR 35,830.000" measures ~175px at 24px, wider than a third- or
            fifth-width card leaves it below 1536px; at 20px it fits. */}
        <dd className="numeric pt-1 text-xl font-medium text-foreground tabular-nums 2xl:text-2xl">
          {figure.value}
        </dd>
      </div>
    ))}
  </dl>
)

/**
 * Suspense fallback for the FULL summary report: the page's resting shapes at
 * their real heights, so nothing jumps when the sections stream in. Borderless
 * planes exactly like the report, and aria-hidden because a skeleton has
 * nothing to say.
 */
export const SummaryReportSkeleton = () => (
  <div className="flex flex-col gap-6" aria-hidden>
    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
      {[0, 1, 2, 3].map((i) => (
        <div key={i} className="flex flex-col gap-3 rounded-card bg-card p-5">
          <Skeleton className="h-3 w-24" />
          <Skeleton className="h-8 w-32" />
          <Skeleton className="h-2 w-full rounded-full" />
        </div>
      ))}
    </div>
    <div className="flex flex-col gap-3 rounded-card bg-card p-6">
      <Skeleton className="h-5 w-40" />
      <Skeleton style={{ height: 244 }} className="w-full" />
      <Skeleton className="h-40 w-full" />
    </div>
    <div className="grid grid-cols-1 gap-3 xl:grid-cols-2">
      {[0, 1].map((i) => (
        <div key={i} className="flex flex-col gap-3 rounded-card bg-card p-6">
          <Skeleton className="h-5 w-32" />
          <Skeleton style={{ height: 200 }} className="w-full" />
        </div>
      ))}
    </div>
    <div className="flex flex-col gap-3 rounded-card bg-card p-6">
      <Skeleton className="h-5 w-40" />
      <Skeleton className="h-48 w-full" />
    </div>
  </div>
)
