import * as React from "react"
import Link from "next/link"

import { cn } from "@/lib/utils"

/**
 * The card view every list shares (§12, phase 3): the same server-fetched rows
 * the dense table renders, laid out as a responsive grid of cards. These are
 * presentational primitives with no query and no client state, so a card view
 * can never show a field its table was denied — the caller hands it the exact
 * row objects the table already received (RLS honesty is a property of the
 * data flow, not of discipline here).
 *
 * Server-safe on purpose (no "use client"): the per-list card components live
 * beside their tables and stay server components with getTranslations; the two
 * client tables (cheques, payments) import these too and simply render them
 * client-side.
 */

export const CardGrid = ({
  label,
  surface = "panel",
  className,
  children,
}: {
  /** Accessible name for the grid (usually the page title). */
  label?: string
  /**
   * WHICH SURFACE THE CARDS ARE, matching the table they sit behind.
   *
   * `plane` restyles the grid's own children into the founder's card: 27px and
   * borderless, separated by the warm canvas in the 12px gutter, exactly the
   * dashboard's row of stat cards. It is set HERE rather than threaded through
   * every per-list card component because the grid is the only thing that knows
   * all of its children are ListCards, and one prop on the container cannot
   * fall out of step with the table beside it the way five could.
   *
   * The card keeps its hover wash (the brand shadow went with the shadow
   * sweep); the wash alone is the hover on a borderless plane.
   */
  surface?: "panel" | "plane"
  className?: string
  children: React.ReactNode
}) => (
  <ul
    aria-label={label}
    // data-slot: interaction.css keys the 200ms crossfade on it, so the cards
    // pane fades in when the view switcher unhides it (and on first mount).
    data-slot="card-grid"
    data-surface={surface}
    className={cn(
      "grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-3",
      surface === "plane" && "[&>li]:rounded-card [&>li]:border-0 [&>li]:p-5",
      className
    )}
  >
    {children}
  </ul>
)

/**
 * One card. The title link is stretched over the whole card (the ::after
 * overlay), so the entire card is the touch target — comfortably past 44px on
 * any pointer. Hover keeps to the founder's taste — brand hue only, nothing
 * travels — but is now unmistakable (Phase 5): the border warms to the brand
 * ink and the surface takes a visible brand wash (the soft brand shadow that
 * bloomed beneath went with the founder's shadow sweep — colour only now).
 */
export const ListCard = ({
  href,
  title,
  titleClassName,
  badges,
  className,
  children,
}: {
  href: string
  title: React.ReactNode
  titleClassName?: string
  /** Status/priority badges, rendered at the inline end of the title row. */
  badges?: React.ReactNode
  className?: string
  children?: React.ReactNode
}) => (
  <li
    className={cn(
      "relative flex flex-col gap-2.5 rounded-lg border border-border bg-card p-4 transition-[border-color,background-color] duration-200 hover:border-brand-ink/45 hover:bg-brand-wash/60",
      className
    )}
  >
    <div className="flex flex-wrap items-start justify-between gap-x-3 gap-y-1.5">
      {/* min-w-0 lets the flex item shrink below its content; break-words then
          wraps an unbreakable run (a 200-char legal name is valid data) inside
          the card instead of bleeding across its neighbours. */}
      <Link
        href={href}
        className={cn(
          "min-w-0 break-words font-medium text-brand-ink hover:underline after:absolute after:inset-0 after:rounded-[inherit] after:content-[''] focus-visible:outline-none focus-visible:after:ring-2 focus-visible:after:ring-ring",
          /* The card's primary target. The stretched ::after already makes the
             whole card tappable, but the LINK itself is one 29.6px line, and it
             is the thing a finger aims at (and the only part that shows the
             hover underline). inline-flex + items-center is what lets a
             min-block-size apply to an inline box at all; the row it sits in is
             `items-start`, so the extra height hangs below the title and the
             badges beside it do not move. Coarse pointers only — the laptop
             keeps the dense card it has. */
          "pointer-coarse:inline-flex pointer-coarse:min-h-11 pointer-coarse:min-w-11 pointer-coarse:items-center",
          titleClassName
        )}
      >
        {title}
      </Link>
      {badges && (
        <div className="flex flex-wrap items-center gap-1.5">{badges}</div>
      )}
    </div>
    {children && <dl className="grid content-start gap-1.5 text-sm">{children}</dl>}
  </li>
)

/** One label → value row inside a card. Logical alignment, mirrors in RTL. */
export const CardField = ({
  label,
  className,
  children,
}: {
  label: React.ReactNode
  className?: string
  children: React.ReactNode
}) => (
  <div className="flex items-baseline justify-between gap-3">
    <dt className="shrink-0 text-muted-foreground">{label}</dt>
    <dd className={cn("min-w-0 text-end", className)}>{children}</dd>
  </div>
)
