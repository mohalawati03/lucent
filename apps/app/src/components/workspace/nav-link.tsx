"use client"

import * as React from "react"
import Link from "next/link"
import { usePathname } from "next/navigation"

import { Tooltip } from "@/components/ui/tooltip"
import { cn } from "@/lib/utils"

import { RAIL_BUTTON_SKIN, RAIL_NAV_LABEL } from "./rail-metrics"
import { useRailTooltipSide, useSidebar } from "./sidebar-state"

/**
 * ONE DESTINATION IN THE RAIL — the Figma's circular icon button.
 *
 * At rest it is a 60px circle carrying a 24px glyph in the office's quiet tone
 * on the rail. ACTIVE it fills with THE OFFICE'S OWN PRIMARY COLOUR (the
 * standing brand-colour law — see globals.css: --rail-active rides the
 * --primary chain in both palettes now, where it used to be the fixed
 * near-black by day and porcelain by night), carrying the measured
 * --primary-foreground as its glyph. That is a change of FILL and not merely
 * of hue, so it survives greyscale, a colour vision deficiency and a
 * monochrome print, and it carries `aria-current="page"` besides, so nothing
 * about "which section am I in" rests on colour alone (§3).
 *
 * ── how it is centred, and why it stopped being ─────────────────────────────
 *
 * The row is `w-full` at BOTH widths and the glyph rides in a 60px square inside
 * it. That is the whole fix: the pill is the full width of the rail, its 14px
 * of inline padding (RAIL_PILL_PAD, constant at both widths since note 20)
 * leaves exactly the circle's own box, and a full-width row in that box is
 * centred by construction — in English and in Arabic alike, with no margin to
 * keep in step with the button size.
 *
 * It broke because the row was a fixed 48px square inside a full-width `li`: a
 * block box narrower than its parent sits at the parent's INLINE START, so every
 * glyph in the pill stood 14px start-of-centre, which mirrors to 14px the other
 * way in Arabic and reads there as a rail leaning off its own column.
 *
 * The glyph column also does not MOVE between the two widths: the square stays
 * the same square and the label is added beside it, so widening the rail reveals
 * text rather than rearranging icons a person has learned the position of. The
 * foot cluster's controls use the same square (RAIL_FOOT_GLYPH_BOX), so the
 * fourteen destinations, the expand toggle, sign out and the person's face all
 * stand in one column.
 *
 * ── icon-only, and legible anyway ───────────────────────────────────────────
 *
 * The label never disappears; it changes form. Icon-only it is the link's
 * accessible name (sr-only, so a screen reader reads the rail identically at
 * every width) AND the content of a Tooltip that Radix opens on FOCUS as well as
 * hover — so a person tabbing the rail, or one on a touch screen who has no
 * hover to give, still gets the word. Expanded (the rail's persisted preference)
 * the same word is simply on screen and the tooltip stands down, because a
 * tooltip repeating a visible label is noise following the cursor down the whole
 * column.
 *
 * The icon is passed as a rendered ELEMENT rather than as a component, because
 * the rail that owns the list is a server component and a function cannot cross
 * that boundary. It also means the glyph is server-rendered HTML: the nav is
 * fully painted before any JavaScript arrives, and this client component only
 * decides which button is lit.
 */
export const NavLink = ({
  href,
  icon,
  exact = false,
  children,
}: {
  href: string
  /** The glyph, already rendered by the server. */
  icon?: React.ReactNode
  /**
   * Match only the route itself, not its subtree. The Overview item's href
   * (`/`) is a prefix of every section, so with prefix matching it lit
   * on every page; index-style items pass `exact` (same pattern as
   * settings-tabs.tsx) while section items keep prefix matching so their
   * detail pages still highlight the section.
   */
  exact?: boolean
  children: string
}) => {
  const pathname = usePathname()
  const { expanded } = useSidebar()
  const side = useRailTooltipSide()
  /* The tooltip's own bit, because the tooltip is now MOUNTED AT BOTH WIDTHS
     and has to be silenced by state rather than by unmounting. See the return
     at the foot of this file — that swap was the collapse bug. */
  const [tipOpen, setTipOpen] = React.useState(false)
  const active = exact
    ? pathname === href
    : pathname === href || pathname.startsWith(`${href}/`)

  /* The click wiggle note 46 asked for is GONE — the founder reversed it. The
     glyph sits still on a click; the travelling indicator is the one answer
     the rail gives to a navigation. */

  /* Bringing the lit button into view is NOT this component's job any more. The
     pill scrolls (fourteen 60px destinations do not fit a 768px-tall laptop) and
     a rail parked on Overview while the reader is three sections down has hidden
     where they are — but the nudge has to happen in the same frame as the
     travelling indicator's measurement, or the circle sets off from a position
     the scroll has already moved. Both live in <RailNav> now, in one layout
     effect, in one order. */

  const link = (
    <Link
      href={href}
      aria-current={active ? "page" : undefined}
      className={cn(
        RAIL_BUTTON_SKIN,
        /* the row must NOT paint the hover — a fill on a full-width row is the
           oval the founder saw. The circle span below carries it instead. */
        "group hover:bg-transparent focus-visible:bg-transparent",
        /* h-full: the anchor fills the one 56px slot its li holds. The rows
           are the SAME fixed h-14 at both rail widths now (rail-nav.tsx,
           note 47) — a short screen scrolls the pill behind its fade instead
           of compressing the rows — so expansion changes nothing about this
           row's height and no per-mode pin is owed. The 60px cap lives on
           the circle span below. */
        "h-full min-h-0",
        /* Full width at both widths: 60px inside the collapsed pill, the whole
           row inside the expanded one. Height is the circle's height either way,
           so the rhythm of the column is unchanged. */
        "w-full",
        /* justify-start at BOTH widths (founder, note 20): collapsed the
           content box IS the 56px circle, so start and centre are the same
           pixel at rest — but during the rail's 200ms width ride the row is
           wider than its resting box, and a centre-justified circle slides
           against every in-between width. Start-justified it holds the
           nav's constant 14px inset (RAIL_PILL_PAD) through the whole
           transition, in both directions; rail-nav's track states the same
           rule wholesale for rows it owns. */
        "justify-start",
        "group-data-[expanded]/rail:gap-1",
        /* THE ACTIVE BUTTON, one token in two palettes: the office's Primary
           Colour as the circle and its measured foreground as the glyph, on
           the white pill by day and on the card's own navy at night. A change
           of FILL rather than of hue, so it survives greyscale and a
           monochrome print, and it carries aria-current besides. */
        active &&
          "bg-rail-active text-rail-active-foreground hover:bg-rail-active hover:text-rail-active-foreground focus-visible:bg-rail-active focus-visible:text-rail-active-foreground",
        /* …until the travelling indicator is measured and live, at which point
           the FILL is its job and this button keeps only the white glyph. The
           handover is invisible: same colour, same box, same frame. Before
           hydration, and with JavaScript off for good, the fill above is what
           paints. */
        active &&
          "group-data-[indicator]/nav:bg-transparent group-data-[indicator]/nav:hover:bg-transparent group-data-[indicator]/nav:focus-visible:bg-transparent",
      )}
    >
      {/* The glyph keeps its own 60px square at both widths, so the icons stay
          in one column and only the label appears. */}
      <span
        /* h-full + aspect-square, capped at the Figma's 60: the circle follows the
           slot rail-nav gives it, so fourteen of them always fit the pill with
           no scrollbar, and on a tall screen they reach 60 exactly. A fixed
           size here is what kept the pill overflowing. */
        /* The indicator measures THIS box, not the whole row, whenever the
           rail is collapsed — it is the circle the founder asked for, and the
           row around it is 68px wide, which would have made the "circle" a
           stadium two rows tall at 1366x768. */
        data-rail-circle
        className={cn(
          /* bare at rest (founder walked back the rest-wash circles); hover
             and focus paint THIS circle, never the row — a row-wide fill
             reads as an oval. The active row opts out: the accent wash would
             sit OVER the brand circle the indicator draws beneath. */
          /* shrink-0 is note 15's other half: the label beside it is a real
             flex item at every width now, so without this the circle would
             give up pixels to it during the collapse and the icon column —
             the one thing that must NOT move — would breathe. */
          "flex aspect-square h-full max-h-15 min-h-0 shrink-0 items-center justify-center rounded-full",
          !active && "group-hover:bg-rail-accent group-focus-visible:bg-rail-accent"
        )}
      >
        {icon}
      </span>
      {/* MOUNTED AT EVERY WIDTH (founder, note 15 — see RAIL_NAV_LABEL). It
          used to flip to `sr-only` the instant the rail collapsed, which is
          the BOOM: the word left in frame 1 and the column spent 200ms
          closing around nothing. Now it is squeezed out by the same width
          transition that closes the rail, fading as it goes, and the nav's
          overflow-x-hidden is what keeps it inside the white pill mid-ride.
          The accessible name is unchanged — a zero-width clipped span is
          still in the accessibility tree, exactly as the sr-only one was, so
          a screen reader reads the rail identically at both widths. */}
      <span
        className={cn(
          RAIL_NAV_LABEL,
          active && "font-medium",
          "group-data-[expanded]/rail:pe-4",
        )}
      >
        {children}
      </span>
    </Link>
  )

  /**
   * THE TOOLTIP NEVER LEAVES THE TREE — and THAT is why collapsing snapped
   * (founder, note 14, third report).
   *
   * This return used to be `expanded ? link : <Tooltip>{link}</Tooltip>`. Both
   * branches contain the same <Link>, so it reads like a wrapper being added
   * and removed — but React reconciles by ELEMENT TYPE at a position, and the
   * type at this position was flipping between `Link` and `Tooltip`. A changed
   * type is not a re-render: React deletes the whole subtree and builds a new
   * one, so every toggle of the rail DESTROYED the <a> and its two spans and
   * mounted brand-new DOM nodes in their place.
   *
   * A CSS transition needs a previous computed value to interpolate FROM, and
   * a node that has just been inserted has none — its first style is its only
   * style. So on the way out the fresh label appeared already at `opacity: 0`
   * (instant vanish, no fade) and on the way in it appeared already at
   * `opacity: 1` and was merely UNCOVERED by the rail's 200ms width ride —
   * which is exactly the founder's report: expanding looks gradual, collapsing
   * goes BOOM. The label was mounted at both widths, as note 15 required; it
   * was just never the SAME label for two consecutive frames.
   *
   * Keeping one tree fixes both directions at once. The <a> is now a stable
   * DOM node across the toggle — React only rewrites `data-expanded` on the
   * rail above it — so `opacity` genuinely animates 1 → 0 over the same 200ms
   * ease-out it animates 0 → 1, and the label's own box is squeezed to nothing
   * by the same width transition that closes the column. Nothing is unmounted
   * mid-flight, so there is nothing left that can skip a transition.
   *
   * The tooltip is silenced by STATE instead: `open` is forced false while the
   * rail is wide (a tooltip repeating a visible label is noise following the
   * cursor down the column), and `onOpenChange` refuses to record intent while
   * expanded, so re-collapsing can never pop a tooltip the reader did not ask
   * for. Radix renders no content at all while closed, so the wide rail pays
   * nothing for the trigger that stays behind.
   */
  return (
    <Tooltip
      content={children}
      side={side}
      open={!expanded && tipOpen}
      onOpenChange={(next) => setTipOpen(!expanded && next)}
    >
      {link}
    </Tooltip>
  )
}
