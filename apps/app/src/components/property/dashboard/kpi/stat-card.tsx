import Link from "next/link"
import {
  ArrowDownRightIcon,
  ArrowRightIcon,
  ArrowUpRightIcon,
  type LucideIcon,
} from "lucide-react"

import { cn } from "@/lib/utils"

import { CARD_WASH_HOVER, DashCard } from "../shell/card"

export type KpiDirection = "up" | "down" | "flat"

const ARROW: Record<KpiDirection, LucideIcon> = {
  up: ArrowUpRightIcon,
  down: ArrowDownRightIcon,
  flat: ArrowRightIcon,
}

/**
 * The four CATEGORICAL tints (ruling 2): fixed, never client-themed, because a
 * category means the same thing in a maroon-branded office as in a green one.
 * A card's tint identifies WHICH figure it is — money in, money owed, space —
 * and carries no judgement, which is exactly why the delta pill borrows it: a
 * rise in collections is good and a rise in outstanding is bad, so the pill can
 * never be coloured by direction. The arrow says up or down; the words beside
 * it say against what.
 */
export type ChipTone = "green" | "beige" | "tosca" | "purple"

const CHIP: Record<ChipTone, { plate: string; ink: string; pill: string }> = {
  green: {
    plate: "bg-chip-green",
    ink: "text-chip-green-ink",
    pill: "bg-chip-green-ink/10 text-chip-green-ink",
  },
  beige: {
    plate: "bg-chip-beige",
    ink: "text-chip-beige-ink",
    pill: "bg-chip-beige-ink/10 text-chip-beige-ink",
  },
  tosca: {
    plate: "bg-chip-tosca",
    ink: "text-chip-tosca-ink",
    pill: "bg-chip-tosca-ink/10 text-chip-tosca-ink",
  },
  purple: {
    plate: "bg-chip-purple",
    ink: "text-chip-purple-ink",
    pill: "bg-chip-purple-ink/10 text-chip-purple-ink",
  },
}

/**
 * THE STAT CARD, in the reference's anatomy:
 *
 *   ┌ 48px tinted circle · 20px title ················· ↗ ┐
 *   │ 36px figure                                          │
 *   │ [↑ 12%]  last month total 1.050                      │
 *   └──────────────────────────────────────────────────────┘
 *
 * De-scaled from the export (÷ 0.754861): the card 405 × 171 at 28 of padding
 * and an 18 internal gap, circle 48 (36.23), glyph 26, title 20, figure 36, the
 * delta pill 24 tall at radius 8 on a 10%-of-its-own-ink wash with a 12px
 * arrow, and the line under it at the design's 16 in its Grey200.
 *
 * ── ONE CARD, THREE TIMES ────────────────────────────────────────────────────
 *
 * The three cards are now STRUCTURALLY IDENTICAL — the same four bands in the
 * same order at the same heights — whatever their content puts in them. They
 * were not: the figure and the comparison used to share one baseline row, which
 * is how the 1440 drawing has it, where the figure reads "1.500". An Omani money
 * string is "OMR 12,450.000", about twice that width, so the collected card
 * wrapped onto a second line while the occupancy card, whose figure is "86%",
 * did not — and the row of three came out ragged.
 *
 * Stacking the figure over the comparison fixes that BY CONSTRUCTION: no string
 * length can change the card's shape any more. It is also the reading order the
 * founder named — figure, then the pill, then the line saying what the pill is
 * measured against.
 *
 * TWO DELIBERATE DEPARTURES FROM THE DRAWING, both because the shape has to be
 * honest before it is faithful:
 *
 *  1. THE "⋯" IS AN ARROW. The Figma ends the title row with a three-dot menu.
 *     §8 says the dashboard carries ONE customise control, in the header, and
 *     "no drag handles or gear icons on cards at rest" — so a per-card menu is
 *     ruled out, and a ⋯ that opens nothing is a control that lies. The whole
 *     card has always been a link into the filtered list behind its number, so
 *     the slot carries the mark for what the card actually does: an arrow,
 *     aria-hidden, mirrored under RTL.
 *
 *  2. THE PILL IS OMITTED, NOT INVENTED. The design draws "↑ 20%" on every
 *     card. A comparison with no prior figure is decoration, so a card whose
 *     precompute has no basis yet (the history is under ~30 days old, or last
 *     month's base was zero) renders that line WITHOUT the pill rather than
 *     with a fabricated one. Nothing else about the card changes, so the set
 *     still lines up.
 *
 * The figure steps 32 → 36 at xl, both rungs of the design's own ladder: below
 * that breakpoint two cards share a row and the money string needs the smaller
 * rung to stay on one line.
 */
export const StatCard = ({
  label,
  value,
  href,
  Icon,
  tone,
  caption,
  delta,
}: {
  label: string
  value: string
  /**
   * Where the whole card leads. Optional: a figure with no list behind it
   * (the partner portal's clicks) is a plain card — no arrow, no wash — rather
   * than a link to nowhere.
   */
  href?: string
  Icon: LucideIcon
  tone: ChipTone
  /** The muted line under the figure: what the comparison is against. */
  caption: string
  /**
   * Absent when the data has no basis for a comparison (note 2 above).
   * `label` is the bare figure the pill shows; `srLabel` is the whole sentence
   * a screen reader hears, because the direction lives in an aria-hidden arrow
   * and "12%" on its own does not say up from what.
   */
  delta?: { direction: KpiDirection; label: string; srLabel: string }
}) => {
  const chip = CHIP[tone]
  const Arrow = delta ? ARROW[delta.direction] : null

  return (
    <DashCard
      as="div"
      pad="md"
      /* The whole card reacts, and it reacts to the KEYBOARD too: the stretched
         link below drops its own outline (an outline on a zero-height inline
         box is a line through the title), so the card takes the focus ring in
         its place — has-[a:focus-visible], not focus-within, or a mouse click
         would ring it as well. */
      className={cn(
        /* p-4 rather than p-5 (founder, dashboard height): the stat band was
           spending 28px of the locked page on air the figures did not need,
           and the two list cards below were paying for it in sliced rows. */
        "group relative gap-2.5 p-4 transition-colors duration-200",
        href && [
          /* The wool wash, not the cool accent (founder note 39): the whole
             card flushing sky-grey read off-brand on the warm light palette.
             The shared wash leans the card toward the canvas instead; dark
             mode keeps its accent lift inside the constant. */
          CARD_WASH_HOVER,
          /* Keyboard parity with the pointer wash — the same mix, spelled
             against the stretched link's focus (see CARD_WASH_HOVER's note). */
          "has-[a:focus-visible]:bg-[color-mix(in_oklab,var(--canvas)_45%,var(--card))] dark:has-[a:focus-visible]:bg-accent",
          "has-[a:focus-visible]:outline-2 has-[a:focus-visible]:outline-offset-2 has-[a:focus-visible]:outline-ring",
        ]
      )}
    >
      <div className="flex items-center justify-between gap-4">
        <div className="flex min-w-0 items-center gap-4">
          <span
            aria-hidden
            className={cn(
              "flex size-10 shrink-0 items-center justify-center rounded-circle",
              chip.plate
            )}
          >
            <Icon className={cn("size-5", chip.ink)} />
          </span>
          {/* The whole card is the target: the title carries the link and a
              stretched overlay claims the card's box, so the click area is the
              card while the accessible name stays the figure's own label. */}
          <h3 className="min-w-0 text-lg font-medium text-foreground">
            {href ? (
              <Link
                href={href}
                className="before:absolute before:inset-0 before:rounded-card focus-visible:outline-none"
              >
                {label}
              </Link>
            ) : (
              label
            )}
          </h3>
        </div>
        {href && (
          <ArrowUpRightIcon
            aria-hidden
            className="size-5 shrink-0 text-tertiary-foreground transition-colors duration-200 group-hover:text-foreground rtl:-scale-x-100"
          />
        )}
      </div>

      {/* The figure over its comparison, at the design's own 8px. The card's
          18px gap separates this block from the title row above it. */}
      <div className="flex flex-col gap-1.5">
        <p className="numeric text-3xl font-medium text-foreground tabular-nums">
          {value}
        </p>
        {/* NEVER flex-wrap here. The pill and the caption share ONE row in the
            reference, and wrapping is what broke the set: an Omani money
            caption plus a pill measures ~344px inside a ~307px card, so the
            Collected card wrapped, its caption fell 30px below the other two,
            and the grid stretched all three to absorb it. The caption truncates
            instead (its full text stays in the title attribute and in the
            accessible name), so the band sits at the same y on every card no
            matter how long the figure or the currency is. */}
        <div className="flex min-w-0 flex-nowrap items-center gap-x-3">
          {delta && Arrow && (
            <span
              className={cn(
                "inline-flex shrink-0 items-center gap-1 rounded-chip px-1.5 py-0.5",
                chip.pill
              )}
            >
              <Arrow className="size-3 shrink-0 rtl:-scale-x-100" aria-hidden />
              <span aria-hidden className="numeric text-2xs font-medium tabular-nums">
                {delta.label}
              </span>
              <span className="sr-only">{delta.srLabel}</span>
            </span>
          )}
          <p
            title={caption}
            className="numeric min-w-0 truncate text-base text-tertiary-foreground tabular-nums"
          >
            {caption}
          </p>
        </div>
      </div>
    </DashCard>
  )
}

