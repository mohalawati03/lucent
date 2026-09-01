"use client"

import * as React from "react"
import Link from "next/link"
import { usePathname } from "next/navigation"

import { ChevronDownIcon } from "lucide-react"

import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown"
import { Tooltip } from "@/components/ui/tooltip"
import { cn } from "@/lib/utils"

import { RAIL_BUTTON_SKIN, RAIL_NAV_LABEL } from "./rail-metrics"
import { useRailTooltipSide, useSidebar } from "./sidebar-state"

export type RailClusterItem = {
  href: string
  label: string
  /** The glyph, already rendered by the server. */
  icon: React.ReactNode
}

/**
 * One of the rail's grouped destinations — Properties, People, Money,
 * Reports & data. Fourteen rows was the founder's "way too many tabs"; the
 * same fourteen routes now stand behind five, and this is how a group of them
 * presents — in two BEHAVIOURS, one per rail width (founder, note 45), out of
 * ONE tree (note 14: two trees is what made collapsing snap — the full note is
 * at the return):
 *
 * COLLAPSED, a single rail circle that opens a small flyout of its sections on
 * the rail's inline-end side. Radix's menu brings the part a hand-rolled
 * flyout always gets wrong: outside-click and Escape close it, arrow keys walk
 * it, and focus returns to the trigger. The tell that the circle holds more is
 * deliberate and small (notes 15/22): a thin ARC hugging the circle's
 * inline-end — and while the flyout is open the arc swings to the circle's
 * BOTTOM and swings back on close (note 37), keyed off the flyout's
 * controlled open state (see `menuOpen` below for why not data-state).
 *
 * EXPANDED, no flyout: the row unfolds its sections INLINE beneath itself —
 * an accordion inside the pill, quiet indented rows, the chevron turning over.
 * A wide rail has room to show the map rather than open a menu beside it.
 *
 * Either way it wears NavLink's exact skin, because to the reader it IS a rail
 * destination. The `aria-current="page"` wiring — which is also what the
 * travelling indicator keys on (rail-nav.tsx) — always lands on the one
 * element the reader can see: folded (and collapsed), the header row carries
 * it whenever any of its sections is the open page; unfolded, the visible
 * sub-row carries it itself and the header stands down, so the brand
 * circle parks exactly where the eye already is.
 */
export const RailCluster = ({
  label,
  icon,
  items,
}: {
  label: string
  icon: React.ReactNode
  items: RailClusterItem[]
}) => {
  const pathname = usePathname()
  const { expanded } = useSidebar()
  const side = useRailTooltipSide()

  const active = items.some(
    (item) => pathname === item.href || pathname.startsWith(`${item.href}/`)
  )

  /* The accordion's own bit (note 45). It starts unfolded on the group that
     holds the open page — the rail should show where you are without a click —
     and unfolds itself again whenever a navigation LANDS in this group (the
     command palette, a dashboard link), so the lit sub-row is never hidden
     behind a fold the reader did not close. Their own deliberate fold on the
     active group is respected: the unfold happens only when `active` CHANGES,
     via the render-phase previous-value comparison React documents for
     adjusting state on a prop change — no effect, no cascading render. */
  const [open, setOpen] = React.useState(active)
  const [prevActive, setPrevActive] = React.useState(active)
  if (active !== prevActive) {
    setPrevActive(active)
    if (active && !open) setOpen(true)
  }

  /* THE FOLD RESETS WITH THE RAIL (founder, note 26): collapsing the sidebar
     closes any open sublist, so re-expanding starts neutral instead of
     replaying whatever was left unfolded. Same render-phase previous-value
     pattern as the active unfold above — the reset happens exactly on the
     expanded→collapsed TRANSITION, so a deliberate unfold while the rail is
     wide is never fought mid-session. */
  const [prevExpanded, setPrevExpanded] = React.useState(expanded)
  if (expanded !== prevExpanded) {
    setPrevExpanded(expanded)
    if (!expanded && open) setOpen(false)
  }

  /* The click wiggle note 46 asked for is GONE — the founder reversed it.
     The glyph sits still; the row's answer to a click is the navigation (or
     the fold) itself. */

  /* THE FLYOUT'S OWN BIT (note 37). Controlled here rather than read off the
     trigger's data-state, because that attribute never says "open" at
     runtime: the Tooltip around the trigger slots its OWN data-state over
     the menu's during the asChild prop merge, so the arc keyed on it never
     moved. This state is the same value that opens the flyout, so the arc
     and the menu cannot disagree. */
  const [menuOpen, setMenuOpen] = React.useState(false)

  /* The rail tooltip's own bit. Like the flyout above, the tooltip is MOUNTED
     AT BOTH WIDTHS now and silenced by state — see the return. */
  const [tipOpen, setTipOpen] = React.useState(false)

  /* UNFOLDED means both things at once: the reader opened this group AND the
     rail is wide enough to show a group opened. Keeping the two apart is what
     lets the sublist stay mounted at every width — an 84px column has no room
     for indented sub-rows, but a sublist that is merely CLOSED can animate
     shut, and one that has been deleted cannot. */
  const unfolded = expanded && open

  /* Folded (or collapsed), the header still says "you are here"; unfolded, the
     visible sub-row says it instead — the travelling indicator keys on exactly
     one [aria-current="page"] inside the track (rail-nav.tsx). */
  const headerCurrent = active && !unfolded

  /**
   * ONE TREE AT BOTH WIDTHS — the collapse fix (founder, note 14, third
   * report).
   *
   * This component used to `return` two completely different trees: an inline
   * accordion while the rail was wide, a Radix flyout while it was narrow.
   * React reconciles by element TYPE at a position, so flipping between them
   * was never a re-render — React DELETED the row's <button> and its label and
   * mounted new nodes in their place. A freshly inserted node has no previous
   * computed style for a transition to interpolate FROM, so the label's
   * opacity had nothing to animate out of and the sublist's 0fr↔1fr height had
   * nothing to animate out of: the whole group vanished in frame 1 while the
   * column spent 200ms narrowing around the hole. That is the "labels vanish
   * instantly and the whole thing snaps" in the report, and it is why the
   * previous two attempts — which only ever adjusted the CLASSES on those
   * labels — could not have worked: the nodes carrying them did not survive
   * long enough to run a transition.
   *
   * Now the menu root, the trigger, the label and the sublist are all mounted
   * at every width and only ATTRIBUTES change, so both directions ride the
   * same transitions: the label fades over the rail's own 200ms ease-out while
   * its flex box is squeezed to nothing by the width ride, the arc and the
   * chevron cross-fade over the same 200ms, and the sublist rides its 220ms
   * height close. Collapsing is the expansion played backwards BY
   * CONSTRUCTION — there is no second code path left for it to miss.
   */
  return (
    <DropdownMenu
      modal={false}
      /* The flyout is a COLLAPSED-rail affordance only, and it stands down by
         STATE rather than by unmounting the menu. The guard in onOpenChange is
         the other half: without it a click made while the rail was wide would
         leave `menuOpen` true, and the flyout would pop open by itself the
         next time the rail closed. */
      open={!expanded && menuOpen}
      onOpenChange={(next) => setMenuOpen(!expanded && next)}
    >
      {/* data-rail-cluster is the flag the row grid reads: a cluster's <li> is
          the one row allowed to grow past the fixed 56px rhythm, because its
          sublist is real height. rail-nav.tsx keys that off :has() rather than
          off the rail's expand attribute — an attribute-keyed height snaps
          back to 56px in frame 1 of a collapse and would clip the sublist that
          is still animating shut underneath it. */}
      <div data-rail-cluster className="flex w-full flex-col">
        <Tooltip
          content={label}
          side={side}
          /* Mounted at both widths, silenced while the label is on screen —
             the same construction nav-link.tsx uses, and for the same reason:
             an unmounted trigger takes the button down with it. */
          open={!expanded && tipOpen}
          onOpenChange={(next) => setTipOpen(!expanded && next)}
        >
          <DropdownMenuTrigger
            asChild
            /* RADIX'S TRIGGER STANDS DOWN WHILE THE RAIL IS WIDE, without the
               button standing down with it. `disabled` short-circuits both of
               Radix's handlers, and that matters for more than tidiness: its
               keydown handler calls preventDefault on Enter and Space, which
               would otherwise swallow the click that opens the accordion and
               leave a keyboard user unable to unfold a group at all. The
               BUTTON stays live because the child's own `disabled={false}`
               outranks the slot's during Radix's asChild merge (child props
               win for everything that is not an event handler, a style or a
               className), and the three attributes below are overridden the
               same way, so a wide row never claims to open a menu that will
               not open. */
            disabled={expanded}
          >
            <button
              type="button"
              disabled={false}
              data-disabled={undefined}
              aria-haspopup={expanded ? undefined : "menu"}
              aria-expanded={expanded ? open : menuOpen}
              aria-current={headerCurrent ? "page" : undefined}
              onClick={() => {
                // Collapsed, the click belongs to Radix: it opens the flyout.
                if (expanded) setOpen((value) => !value)
              }}
              className={cn(
                RAIL_BUTTON_SKIN,
                /* NavLink's row to the pixel: the hover lives on the circle
                   span, never on the row — a full-width row fill is the oval
                   the founder rejected. justify-start at BOTH widths (note 20)
                   holds the circle on the nav's constant 14px inset through
                   every frame of the width ride. `relative` anchors the arc. */
                "group relative w-full justify-start hover:bg-transparent focus-visible:bg-transparent",
                /* h-14 spelled out rather than inherited with h-full: the
                   cluster's <li> is h-auto now (it has to grow for the
                   sublist), and a percentage height of an auto-height box
                   resolves to auto — which would have collapsed the circle
                   below to the size of its glyph. 14 is the row grid's own
                   fixed rhythm at both widths (note 47), so this header stands
                   in exactly the slot every other destination stands in. */
                "h-14 shrink-0",
                /* the gap only exists once there is a label to separate: two
                   4px gaps inside the collapsed pill's 56px content box would
                   push the circle 8px out of the icon column */
                "group-data-[expanded]/rail:gap-1",
                /* the office's own Primary Colour as the fill, with the same
                   handover to the travelling indicator NavLink makes (the
                   brand-colour law; --rail-active rides the --primary chain in
                   both palettes, globals.css) */
                headerCurrent &&
                  "bg-rail-active text-rail-active-foreground hover:bg-rail-active hover:text-rail-active-foreground focus-visible:bg-rail-active focus-visible:text-rail-active-foreground",
                headerCurrent &&
                  "group-data-[indicator]/nav:bg-transparent group-data-[indicator]/nav:hover:bg-transparent group-data-[indicator]/nav:focus-visible:bg-transparent"
              )}
            >
              <span
                data-rail-circle
                className={cn(
                  /* shrink-0: NavLink's note-15 geometry — the label beside it
                     is a real flex item at every width, and the icon column is
                     the one thing that must NOT move during the ride. */
                  "relative flex aspect-square h-full max-h-15 min-h-0 shrink-0 items-center justify-center rounded-full",
                  /* same opt-out as NavLink: never wash over the brand circle */
                  !headerCurrent &&
                    "group-hover:bg-rail-accent group-focus-visible:bg-rail-accent"
                )}
              >
                {icon}
                {/* THE ARC — the collapsed rail's tell that this circle holds
                    more (founder, notes 15/22/13/26/37). It is mounted at both
                    widths and CROSS-FADES with the chevron over the rail's own
                    200ms ease-out, rather than being deleted the instant the
                    rail opens: the arc belongs to the narrow rail, the chevron
                    to the wide one, and a hand-off is a hand-off in both
                    directions.

                    A short arc of the circle's own circumference: ~15% of the
                    wheel centred on the inline-end. An svg circle's dash starts
                    at 3 o'clock, which IS the inline-end in LTR; rtl flips the
                    svg so Arabic carries it at 9 o'clock. The svg fills the
                    circle span exactly — inset-0, no margin — and the geometry
                    puts the dash ON the span's boundary rather than a shade
                    inside it (note 13): in the 40-unit viewBox, r 19 with
                    strokeWidth 2 paints from radius 18 to 19 + 2/2 = 20, so its
                    outer edge lands on the viewBox edge, which is the edge of
                    the circle itself. */}
                <svg
                  aria-hidden
                  viewBox="0 0 40 40"
                  className={cn(
                    "pointer-events-none absolute inset-0 size-auto rtl:-scale-x-100",
                    "transition-opacity duration-200 ease-out motion-reduce:transition-none",
                    "group-data-[expanded]/rail:opacity-0"
                  )}
                >
                  {/* THE SWING (note 37): while the flyout is open the arc
                      rides a quarter turn to the circle's BOTTOM — pointing at
                      nothing, which is the tell that the door is currently
                      open — and rides back as it closes. Keyed off the
                      controlled `menuOpen`, never the trigger's data-state (the
                      Tooltip's own data-state lands on the button instead), so
                      the class flips in the same render that opens the flyout.
                      The rotation runs INSIDE the rtl-flipped svg, so Arabic's
                      9-o'clock arc lands on the same 6 o'clock with no extra
                      maths; transform-box makes the viewBox's centre the pivot.

                      TRANSITIONED BY NAME, not by `transition-transform`
                      (Tailwind v4): `rotate-90` sets the standalone `rotate`
                      property, which is composed with `transform` rather than
                      being part of it — so the transform transition this used
                      to carry never saw the swing at all and the arc jumped. */}
                  <g
                    className={cn(
                      "origin-center [transform-box:view-box] transition-[rotate] duration-[250ms] motion-reduce:transition-none",
                      menuOpen && "rotate-90"
                    )}
                  >
                    {/* THE RING CLOSES ON THE OPEN SECTION (founder, note 26):
                        when the CURRENT page lives inside this cluster the short
                        arc grows to a FULL ring — "this section is open" — and
                        shrinks back when the reader leaves it. The geometry keeps
                        the arc's own grammar: with pathLength 100 a dash of
                        length L centred on the inline-end needs offset L/2, so
                        riding 15/7.5 → 100/50 extends BOTH dash ends at once
                        until they meet at the far side and the border closes. The
                        dash pair lives in `style` (inline CSS, not presentation
                        attributes) so the transition below reliably drives it;
                        motion-reduce snaps. */}
                    <circle
                      cx="20"
                      cy="20"
                      r="19"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="2"
                      strokeLinecap="round"
                      pathLength={100}
                      opacity="0.4"
                      className="transition-[stroke-dasharray,stroke-dashoffset] duration-300 motion-reduce:transition-none"
                      style={
                        active
                          ? { strokeDasharray: "100 0", strokeDashoffset: 50 }
                          : { strokeDasharray: "15 85", strokeDashoffset: 7.5 }
                      }
                    />
                  </g>
                </svg>
              </span>

              {/* THE LABEL, MOUNTED AT EVERY WIDTH (founder, notes 14/15). It
                  used to be an `sr-only` span in the narrow tree and a plain
                  visible span in the wide one — two different nodes, so there
                  was never anything for a transition to carry from one width to
                  the other. RAIL_NAV_LABEL is NavLink's own recipe: a flex item
                  that fades over 200ms while the rail's width transition
                  squeezes its box to nothing, and the nav's overflow-x-hidden
                  is what keeps the word inside the pill mid-ride. It is still
                  the button's accessible name at both widths — a zero-width
                  clipped span is in the accessibility tree exactly as the
                  sr-only one was. */}
              <span className={cn(RAIL_NAV_LABEL, headerCurrent && "font-medium")}>
                {label}
              </span>

              {/* THE CHEVRON rides its own width out. `w-0` (not `hidden`) is
                  what lets it animate: an svg root clips to its own box, so at
                  zero width it paints nothing while still being a node with a
                  previous computed style. Width, margin, opacity and ROTATE are
                  all transitioned BY NAME — Tailwind v4's rotate-* sets the
                  standalone `rotate` property, so the `transition-transform`
                  this used to carry never animated the fold's flip. Same 200ms
                  ease-out the rail's width rides, so it leaves with the label
                  rather than after it. */}
              <ChevronDownIcon
                aria-hidden
                className={cn(
                  "ms-auto h-3.5 w-0 shrink-0 overflow-hidden opacity-0",
                  "transition-[width,margin,opacity,rotate] duration-200 ease-out motion-reduce:transition-none",
                  "group-data-[expanded]/rail:me-3 group-data-[expanded]/rail:w-3.5 group-data-[expanded]/rail:opacity-50",
                  unfolded && "rotate-180"
                )}
              />
            </button>
          </DropdownMenuTrigger>
        </Tooltip>

        {/* THE FOLD ANIMATES BOTH WAYS, AND NOW IT SURVIVES A COLLAPSE TOO
            (founder, notes 28 and 14). The sublist stays mounted inside a grid
            whose one row rides 0fr↔1fr — the auto-height transition CSS cannot
            do on height itself — over 220ms; the inner min-h-0/overflow-hidden
            box is what actually clips the rows mid-ride. It is keyed on
            `unfolded` rather than on `open`, so narrowing the rail closes the
            group by the same animated route a click does instead of deleting
            it. The travelling indicator is safe under the moving height:
            rail-nav's ResizeObserver watches the track and re-places it
            unanimated on every intermediate frame. `inert` keeps the
            folded-away links out of the tab order and the accessibility tree
            while they are invisible, at both rail widths. The indent starts
            the rows under the header's label rather than under its circle,
            which is what reads as "inside". */}
        <div
          inert={!unfolded}
          className={cn(
            "grid transition-[grid-template-rows] duration-[220ms] ease-out motion-reduce:transition-none",
            unfolded ? "grid-rows-[1fr]" : "grid-rows-[0fr]"
          )}
        >
          <div className="min-h-0 overflow-hidden">
            <ul className="ms-8 me-3 flex flex-col gap-0.5 pt-0.5 pb-2">
              {items.map((item) => {
                const current =
                  pathname === item.href || pathname.startsWith(`${item.href}/`)
                return (
                  <li key={item.href} className="w-full">
                    <Link
                      href={item.href}
                      /* Only the row a reader can actually SEE may claim the
                         page: folded away (or collapsed to the icon rail) this
                         list is inert and zero-height, and a second
                         aria-current inside the track would give the indicator
                         two candidates to choose between. */
                      aria-current={unfolded && current ? "page" : undefined}
                      className={cn(
                        "flex h-9 items-center gap-2.5 rounded-full ps-3 pe-3 text-sm text-rail-muted-foreground",
                        "transition-colors duration-150 motion-reduce:transition-none",
                        "hover:bg-rail-accent hover:text-rail-foreground",
                        "focus-visible:bg-rail-accent focus-visible:text-rail-foreground focus-visible:ring-2 focus-visible:ring-rail-foreground focus-visible:outline-none",
                        /* the lit sub-row: NavLink's fill and NavLink's
                           handover — the static paint serves the first byte and
                           JS-off, and the travelling indicator takes the fill
                           over once it is measured and live. */
                        current &&
                          "bg-rail-active font-medium text-rail-active-foreground hover:bg-rail-active hover:text-rail-active-foreground focus-visible:bg-rail-active focus-visible:text-rail-active-foreground",
                        current &&
                          "group-data-[indicator]/nav:bg-transparent group-data-[indicator]/nav:hover:bg-transparent group-data-[indicator]/nav:focus-visible:bg-transparent"
                      )}
                    >
                      <span
                        aria-hidden
                        className="flex size-5 shrink-0 items-center justify-center"
                      >
                        {item.icon}
                      </span>
                      <span className="min-w-0 truncate">{item.label}</span>
                    </Link>
                  </li>
                )
              })}
            </ul>
          </div>
        </div>
      </div>

      {/* THE FLYOUT'S AIR IS SYMMETRIC (founder, note 35: the padding around
          the items read unequal). The shared panel rests at p-1, but these rows
          carry their own ps-2 inset and no checkable kind lives here, so
          itemClass's reserved pe-8 tick lane read as a fat inline-end margin —
          more air after the labels than before or above them. p-2 on the panel
          matches the rows' own inset on all four sides, and pe-2 on each row
          (below, merged by the item's own cn so it wins over itemClass's pe-8)
          hands the unused lane back. */}
      <DropdownMenuContent side={side} align="start" sideOffset={12} className="min-w-52 p-2">
        {items.map((item) => {
          const current =
            pathname === item.href || pathname.startsWith(`${item.href}/`)
          return (
            <DropdownMenuItem key={item.href} asChild className="pe-2">
              <Link
                href={item.href}
                aria-current={current ? "page" : undefined}
                className={cn("flex items-center gap-2.5", current && "font-medium")}
              >
                <span aria-hidden className="flex size-5 shrink-0 items-center justify-center">
                  {item.icon}
                </span>
                <span className="min-w-0 truncate">{item.label}</span>
              </Link>
            </DropdownMenuItem>
          )
        })}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
