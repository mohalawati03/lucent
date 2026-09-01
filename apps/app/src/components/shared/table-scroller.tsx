import * as React from "react"

import { cn } from "@/lib/utils"

/**
 * The one wrapper every data table lives in — and, since the founder's notes
 * (batch 2026-08-23, items 6 and 16), NOT a scroller any more.
 *
 * ── why the overflow container is gone ──────────────────────────────────────
 * Two notes killed it. "I don't want scrolling right and left — let it fit in
 * the screen" (6): a table that can pan sideways is a table that hides its own
 * money columns, so every table now lays out to 100% of its card and the
 * COLUMNS give way instead — truncation with a `title`, and low-priority
 * columns stepping out below md/lg/xl (each table decides which, because only
 * the table knows what the office scans it for). And "I try to scroll and it
 * doesn't scroll the page" (16): an overflow-x container with nothing left to
 * scroll still swallowed the wheel, so the cursor parked over a table was a
 * dead zone on an otherwise scrollable page. With no overflow declared here at
 * all, the wheel belongs to the page again — there is nothing to trap it.
 *
 * What stays, because it never depended on the scrolling:
 *
 * - the SURFACE. `plane` is the founder's card — 27px radius, NO border and NO
 *   shadow (the warm canvas underneath is what separates a card from the
 *   page), with a 12px lane so a cell's own px-3 puts row text at the design's
 *   24px while the hover wash bleeds back to 12 — the dashboard list row's own
 *   geometry to the pixel. `panel` keeps the bordered 20px box for the
 *   surfaces that have not been converted;
 * - touch row sizing: the `data-slot="table-scroller"` hook lets
 *   responsive.css grow cell padding and checkboxes to 44px targets under a
 *   coarse pointer without touching any table's markup;
 * - the sticky header. It works BETTER now: CSS sticky cannot escape the
 *   nearest scrollport, and the old overflow-x viewport was exactly such a
 *   scrollport — one that never scrolled vertically, which made the `sticky`
 *   on the header cells inert unless this component also took over the
 *   vertical axis (the bounded-height mode that caused note 16). With no
 *   overflow here the nearest scrollport is the workspace's own <main>, the
 *   thing that actually scrolls, so `data-sticky-header` (responsive.css)
 *   sticks the header cells while the PAGE scrolls — no second scrollbar, no
 *   stolen wheel.
 *
 * No state, no measurement, no client boundary: the edge fades left with the
 * panning they marked, so the file is plain markup and every table it wraps
 * stays the server component it is.
 */
export const TableScroller = ({
  label,
  className,
  stickyHeader = false,
  surface = "panel",
  children,
}: {
  /** Accessible name for the table region (usually the page/table title). */
  label?: string
  className?: string
  /**
   * Sticks the header cells to the top of the PAGE's scrollport while the
   * rows run under them (responsive.css keys position and an opaque
   * background off `data-sticky-header`). Purely declarative now — see the
   * note above.
   */
  stickyHeader?: boolean
  /** Which surface this table is: the founder's borderless card, or the
   *  bordered box of the unconverted surfaces. See the note above. */
  surface?: "panel" | "plane"
  children: React.ReactNode
}) => (
  <div
    data-slot="table-scroller"
    data-sticky-header={stickyHeader || undefined}
    role={label ? "region" : undefined}
    aria-label={label}
    className={cn(
      /* ── THE LANE IS A BORDER, AND THE SURFACE CLIPS ITS OWN LAST ROW
         (founder, item 8, verified on screen) ─────────────────────────────
         Two complaints with one cause. The lane under the final row was py-4
         against px-3 at the sides, so every list closed on 16px of card where
         it opened on 12; and the last row's fill kept square corners inside a
         27px card, "a square dropped into a circle".

         · EQUAL ON FOUR SIDES. One 12px lane replaces px-3 py-4, so the space
           BENEATH the last row is the space beside it. Nothing else moves: row
           text still lands at 24px (the lane plus the cell's own px-3) and the
           hover wash still bleeds back to 12.

         · A BORDER RATHER THAN PADDING, because `overflow: clip` clips at the
           PADDING box. With the lane as padding the clip edge would be the
           card's own 27px corner — 12px away from any row, cutting nothing. As
           a transparent border the clip edge moves inward with the lane and the
           browser derives the CONCENTRIC inner radius itself: 27 − 12 = 15 on
           the plane, 20 − 1 = 19 on the panel. The card colour still fills the
           lane, because background-clip is border-box by default.

         · `clip`, NEVER `hidden` or `auto`. A clip box is not a scroll
           container, so the page keeps the wheel (note 16) and the sticky
           header still resolves against the workspace's own <main> (see above).
           The box is auto-height, so the only thing it ever cuts is the corner
           arcs themselves. Spelled as the two AXES rather than the `overflow`
           shorthand so that the three callers who declare their own
           `max-*:overflow-x-auto` (the cheque calendar, the report, the
           schedule preview) override exactly the property they mean, at the
           breakpoint they mean it: their wide grids still pan, and now they pan
           inside these corners.

         This is what --table-row-radius was reaching for and could not have:
         that asked a <tr> to round ITSELF, and border-radius on an internal
         table element is undefined by spec — Blink paints no such corner, so
         the class was a declaration the engine was free to ignore, and did.
         The clip is the browser's own, so it cannot be ignored. */
      "overflow-x-clip overflow-y-clip",
      surface === "plane"
        ? "rounded-card border-[0.75rem] border-transparent"
        : "rounded-lg border border-border",
      className
    )}
  >
    {children}
  </div>
)
