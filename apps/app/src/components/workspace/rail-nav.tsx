"use client"

import * as React from "react"
import { usePathname } from "next/navigation"

import { cn } from "@/lib/utils"

import { RAIL_PILL_PAD } from "./rail-metrics"
import { useSidebar } from "./sidebar-state"

/**
 * THE WHITE PILL — the rail's nav block, and the home of the one thing in
 * this workspace that travels: the SELECTION INDICATOR.
 *
 * It wraps the server-rendered list of destinations (they arrive as `children`,
 * so the nav is still painted before any JavaScript does) and adds the two
 * things CSS alone cannot do.
 *
 * ── 1. the indicator that MOVES ─────────────────────────────────────────────
 *
 * One absolutely positioned element, not a fill that jumps from button to
 * button. On a navigation it slides from the old destination to the new one in
 * 280ms on a decelerating curve — the band the founder set for this exact
 * motion (note 57: 250-350ms), and one of the motions explicitly approved.
 * The travel is LIQUID (note 57): while it moves, the circle stretches
 * slightly oval along the axis it is travelling and settles round as it
 * lands — a scale composed WITH the translate, never instead of it, so the
 * placement arithmetic below is untouched by the gesture.
 *
 * It is driven by what is ACTUALLY ACTIVE, never by what was clicked: the
 * measurement re-runs on `pathname`, reads the `aria-current="page"` element out
 * of the DOM, and places itself there. A click that redirects, a click on a
 * route that refuses, a browser Back, a link opened from the command palette and
 * a cold load all land the indicator in the same place, because all five change
 * the pathname and none of them is a click handler.
 *
 * It travels correctly in BOTH directions. The offsets are read physically
 * (offsetLeft) and converted to a LOGICAL inline-start distance before they are
 * applied, so an Arabic rail moves the circle to the mirrored position rather
 * than to the mirror image of the English one.
 *
 * It works collapsed AND expanded, because it is measured rather than assumed: a
 * 60px circle in the icon rail, a full-width 60px-tall pill in the labelled one.
 * The rail's own width transition is followed by a ResizeObserver, which
 * re-places the indicator UNANIMATED on every intermediate frame — the width
 * animation belongs to the rail, and two transitions racing on one box is how an
 * indicator ends up lagging behind its own button.
 *
 * REDUCED MOTION: place() consults prefers-reduced-motion and simply removes the
 * transition, so the indicator appears on the new item. It can never be left
 * mid-flight, because the position is set the same way either way.
 *
 * NO JAVASCRIPT / PRE-HYDRATION: the active link paints its own bg-rail-active
 * fill server-side and keeps it until this component has measured once, at
 * which point data-indicator on the nav hands the fill over. The two are the
 * same token in the same place, so the handover is invisible.
 *
 * THE FILL IS THE OFFICE'S OWN COLOUR (the standing brand-colour law).
 * --rail-active resolved to the fixed near-black --ink by day and to porcelain
 * by night, so the one control a person looks at more than any other in this
 * workspace was the one that never changed when the office changed its Primary
 * Colour. Both palettes ride --primary now (globals.css), so this circle IS
 * the brand and rethemes the instant Branding saves. Nothing here spells a
 * colour: the token is the whole mechanism.
 *
 * ── 2. the affordance that says the pill continues ──────────────────────────
 *
 * Fourteen destinations do not fit a 768px-tall laptop (the arithmetic is in
 * rail-metrics), and the previous pill ended in a clean rounded edge that read
 * as a finished shape — eight sections on screen and six that nobody could tell
 * were there. The overflowing edge now FADES, continuously and in proportion to
 * how much is left, so a full fade means "there is more this way" and no fade
 * means "that is all of it". It costs no width, which a scrollbar in a 76px
 * column does, and it needs no second control, which a chevron does, and it is
 * drawn on whichever edge actually overflows.
 *
 * The lit button is kept OUT of that fade: the pill carries 24px of scroll
 * padding, so scrollIntoView({ block: "nearest" }) parks the active button clear
 * of the soft edge instead of flush against the pill's rounded end — which is
 * what cut the active button off on /cheques.
 */

/** How much of the edge dissolves once there is more than that left to see. */
const FADE = 28

/** The travel: the founder's 250-350ms band on a decelerating curve
 *  (note 57). The duration scales with the hop inside that band — an
 *  adjacent row sits at the floor, a top-to-bottom leap reaches the
 *  ceiling — because a long hop at a short hop's speed reads as a teleport.
 *  280 is the base for a travel whose distance is not known. Never springy. */
const TRAVEL_MS = 280
const CURVE = "cubic-bezier(0.32, 0.72, 0, 1)"
const travelTransition = (ms: number) =>
  ["transform", "width", "height"]
    .map((property) => property + " " + ms + "ms " + CURVE)
    .join(", ")

const prefersReducedMotion = () =>
  typeof window !== "undefined" &&
  window.matchMedia("(prefers-reduced-motion: reduce)").matches

export const RailNav = ({
  label,
  children,
}: {
  label: string
  /** The role-filtered destination groups, rendered by the server. */
  children: React.ReactNode
}) => {
  const navRef = React.useRef<HTMLElement>(null)
  const trackRef = React.useRef<HTMLDivElement>(null)
  const markRef = React.useRef<HTMLSpanElement>(null)
  const placed = React.useRef(false)
  /* where the mark last stood, so the liquid stretch (note 57) knows which
     axis the next travel runs along */
  const lastPos = React.useRef<{ x: number; y: number } | null>(null)
  const pathname = usePathname()
  const { expanded } = useSidebar()
  const [live, setLive] = React.useState(false)

  /* The soft edge, in proportion to what is left to scroll. Written straight to
     the element as custom properties: this runs on every scroll frame and must
     never be a React render. */
  const syncFade = React.useCallback(() => {
    const nav = navRef.current
    if (!nav) return
    const remaining = nav.scrollHeight - nav.clientHeight - nav.scrollTop
    const start = Math.min(FADE, Math.max(0, nav.scrollTop))
    const end = Math.min(FADE, Math.max(0, remaining))
    nav.style.setProperty("--rail-fade-start", start + "px")
    nav.style.setProperty("--rail-fade-end", end + "px")
  }, [])

  /**
   * Put the indicator on whatever is active RIGHT NOW. `animate` is false for
   * the first placement and for every width change, and true for a navigation —
   * the only moment the founder asked for travel.
   */
  const place = React.useCallback((animate: boolean) => {
    const track = trackRef.current
    const mark = markRef.current
    if (!track || !mark) return

    const active = track.querySelector('[aria-current="page"]')
    if (!(active instanceof HTMLElement)) {
      // /profile and a settings sub-tab are places a person lands that the rail
      // does not draw. The indicator disappears where it stood rather than
      // sliding to a destination that is not lit.
      mark.dataset.idle = "true"
      return
    }

    /* BEFORE the measurement, and in the same frame: the pill often has to
       scroll to reach the new destination, and a scroll that lands one paint
       after the travel has started sets the circle off from a position that has
       already moved under it. Instant, never animated — and the pill's 24px of
       scroll padding is what parks the button clear of the soft edge instead of
       flush against the pill's rounded end. */
    active.scrollIntoView({ block: "nearest", behavior: "instant" })

    /* WHAT is measured, and why it is not always the row.
       Collapsed, the indicator is the CIRCLE behind the glyph (ruling 1), so it
       measures the glyph's own square: the row is the full 68px width of the
       rail and at 1366x768 it is 32px tall, so measuring the row would draw a
       stadium twice as wide as it is tall and call it a circle. Expanded, the
       row IS the target — the label sits on the porcelain too, and reads on it
       at the same 15.88:1 the glyph does. */
    const target =
      (!expanded && active.querySelector("[data-rail-circle]")) || active

    /* Measured off the RENDERED BOXES rather than off offsetTop: the clusters
       are separate <ul>s dissolved by `display: contents`, so an offsetParent
       walk answers "third button in the money group", not "ninth button in the
       column". Two rects in the same coordinate space cannot be wrong about
       that, and both scroll together, so the arithmetic holds at any scroll
       position. */
    const frame = track.getBoundingClientRect()
    const box = target.getBoundingClientRect()

    /* PHYSICAL ON BOTH SIDES OF THE SUM, deliberately.
       This used to read the computed direction, convert the rect into a logical
       inline-start distance and flip the sign for RTL, against a mark pinned
       with `start-0`. Two physical rects were being turned into a logical offset
       and back, and the whole round trip depended on one `direction` read landing
       in the same frame as the measurement. It does not always: after a language
       switch the layout effect can run before `dir` has changed on <html>, and
       the indicator is then placed with the wrong sign and lands outside the
       rail. It was invisible until now only because the measured box was the
       full-width row, where the inline-start gap is zero in BOTH directions and
       the sign could not matter. Measuring the centred circle made it matter.
       getBoundingClientRect is physical, so pinning the mark physically
       (`left-0`) and subtracting two physical lefts is correct in Arabic and in
       English with nothing to read and nothing to get stale. This is the one
       place a physical property is the RTL-safe choice rather than the unsafe
       one, because it is arithmetic on physical rects, not layout. */
    const x = box.left - frame.left
    const y = box.top - frame.top
    const animated = animate && !prefersReducedMotion()

    /* THE LIQUID GESTURE (founder, note 57). While the circle travels it
       stretches oval ALONG the travel axis and settles round as it lands —
       and the stretch scales with the DISTANCE, like a drop of something
       actually being pulled: an adjacent-row hop barely deforms (~6%), a
       top-to-bottom leap draws out to the 16% cap, and the travel time
       breathes with it inside the founder's 250-350ms band. It is written on
       the independent `scale` property through the Web Animations API — no
       registered keyframe to keep in step, and `scale` COMPOSES with the
       inline `transform` the transition below is driving, so the two never
       fight over one property. Stretch and travel share one duration, so
       they land in the same frame. Reduced motion never reaches this
       branch — placement there is instant, exactly as before. */
    const from = lastPos.current
    let travelMs = TRAVEL_MS
    if (animated && from && typeof mark.animate === "function") {
      const dx = x - from.x
      const dy = y - from.y
      const distance = Math.hypot(dx, dy)
      if (distance > 2) {
        travelMs = Math.round(Math.min(350, 250 + distance * 0.2))
        const along = Math.min(0.16, 0.04 + distance / 2800)
        /* the off-axis squish conserves a little of the area, so the oval
           reads as the same circle stretched rather than a bigger one */
        const across = along * 0.55
        const alongY = Math.abs(dy) >= Math.abs(dx)
        mark.animate(
          [
            { scale: "1 1" },
            {
              scale: alongY
                ? `${1 - across} ${1 + along}`
                : `${1 + along} ${1 - across}`,
              offset: 0.45,
            },
            { scale: "1 1" },
          ],
          { duration: travelMs, easing: "ease-in-out" }
        )
      }
    }
    lastPos.current = { x, y }

    mark.style.transition = animated ? travelTransition(travelMs) : "none"
    mark.style.width = box.width + "px"
    mark.style.height = box.height + "px"
    mark.style.transform = "translate3d(" + x + "px, " + y + "px, 0)"
    delete mark.dataset.idle
  }, [expanded])

  // The pathname is the truth, so this is what decides where the circle goes. It
  // animates on every run but the first, which is the load.
  React.useLayoutEffect(() => {
    place(placed.current)
    syncFade()
    if (!placed.current) {
      placed.current = true
      setLive(true)
    }
  }, [pathname, place, syncFade])

  /* Widening the rail is the rail's own 200ms width transition. The indicator
     rides it frame by frame, unanimated, rather than running a second competing
     transition. This also covers a viewport resize and the metrics ladder
     stepping the button size. */
  React.useEffect(() => {
    const nav = navRef.current
    const track = trackRef.current
    if (!nav || !track) return
    const observer = new ResizeObserver(() => {
      place(false)
      syncFade()
    })
    observer.observe(nav)
    observer.observe(track)
    return () => observer.disconnect()
  }, [place, syncFade])

  React.useEffect(() => {
    const nav = navRef.current
    if (!nav) return
    nav.addEventListener("scroll", syncFade, { passive: true })
    return () => nav.removeEventListener("scroll", syncFade)
  }, [syncFade])

  // The ResizeObserver above catches the rail's width; this catches the label
  // appearing inside a row that was already the right width.
  React.useLayoutEffect(() => {
    place(false)
  }, [expanded, place])

  return (
    <nav
      ref={navRef}
      aria-label={label}
      data-indicator={live || undefined}
      className={cn(
        /* No flex-1: the white pill HUGS its content (founder, note 12), so
           the nav is exactly as tall as its rows and the pill ends where the
           guide row ends. min-h-0 lets a short viewport cap it, at which
           point the rows — one fixed 56px rhythm at both widths since
           note 47 — scroll behind the fade below rather than compressing:
           compressing was collapsed-only, which is what made expanding read
           as the pill growing a little longer instead of purely wider. */
        /* overflow-y-auto rather than hidden since note 45: an unfolded
           cluster's sub-rows are real height the rows around them do not
           absorb, so on a short screen the pill can genuinely overflow —
           and content under the fade a wheel cannot reach is content lost.
           The scrollbar itself stays invisible (the two suppressions below),
           so the column keeps its centring and loses no width; the fade is
           still the only visible tell, exactly as designed. */
        "group/nav flex min-h-0 w-full flex-col items-center overflow-x-hidden overflow-y-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden",
        /* No fill of its own. The deep field is the rail COLUMN now (ruling 1,
           see sidebar-state.tsx), so a second surface here would be a navy
           rectangle drawn on a navy rectangle. What survives is the padding,
           which is what centres the 60px buttons in the column. */
        RAIL_PILL_PAD,
        /* EQUAL EDGES AT BOTH WIDTHS (founder, note 27) live in RAIL_PILL_PAD
           itself now: px-3.5 whatever the rail's width, so there is nothing
           left here to switch on the expand attribute. Deliberate (founder,
           note 20): a padding keyed on the attribute flipped the instant the
           toggle was clicked — 200ms before the width transition landed —
           and the whole icon column stepped sideways with it. The drawer's
           max-lg:px-0 below still keeps its panel padding, and the foot
           cluster in sidebar.tsx still shares the same px-3.5 glyph
           column. */
        // Nothing is ever parked under the soft edge.
        "scroll-py-6",
        // In the drawer the panel IS the surface; a white pill on it would be an
        // outline around nothing, and the drawer's own padding places the rows.
        "max-lg:rounded-none max-lg:bg-transparent max-lg:px-0 max-lg:py-0",
      )}
      style={{
        /* Only ever a soft edge where something actually overflows: both custom
           properties are 0 until syncFade says otherwise, and at 0 the gradient
           is a no-op rather than a mask. */
        maskImage:
          "linear-gradient(to bottom, transparent 0, #000 var(--rail-fade-start, 0px), #000 calc(100% - var(--rail-fade-end, 0px)), transparent 100%)",
      }}
    >
      {/* The indicator's frame of reference. It is INSIDE the scrolled content,
          so the circle stays welded to its button while the pill scrolls — no
          scroll listener, no drift. */}
      <div
        ref={trackRef}
        /* the rows hold one fixed h-14 rhythm at both rail widths (note 47);
           what a short viewport cannot hold scrolls behind the nav's fade */
        className={cn(
          /* natural rows, not distributed ones: the pill no longer rations its
             height, and the founder wants Settings and the guide FOLLOWING the
             working doors after a small gap (mt-4 on the settings row in
             sidebar.tsx) rather than pinned to a far edge — the pill hugs its
             content, so there is no far edge to pin to. */
          /* THE GUTTER BETWEEN ROWS: 6px, one step up from 4 (founder, this
             session: "keep a little bit more distance between the items in the
             sidebar, just very little more only — cause now when i select an
             item, then hover on the one beneath it immediately, it feels like
             its too close"). Each circle fills the whole 56px of its slot, so
             this gap IS the entire visible lane between the lit ink circle and
             the hover wash under the cursor: at 4px the two read as touching,
             at 6px as adjacent. One step, no more, and it lives on the TRACK,
             which the collapsed and the expanded rail share — so both widths
             move together and neither is special-cased.

             THE INDICATOR IS UNAFFECTED, by construction rather than by
             re-tuning. place() measures getBoundingClientRect of the active
             row (expanded) or of its [data-rail-circle] span (collapsed), and
             a flex gap sits BETWEEN those boxes, never inside one: the rows
             below simply begin 2px lower and their rects already say so. Row
             height (h-14) and therefore the circle's diameter are untouched,
             so the ink stays exactly centred on its row, and the
             ResizeObserver on this track re-places it unanimated the moment
             the column's height changes.

             THE ARITHMETIC, because a taller track must still have somewhere
             to go. The rail is EIGHT rows now, not the fourteen the older
             notes count: Overview, four clusters, Maintenance, Settings and
             the guide. Their track is 8x56 + 7 gaps + the 56px breath above
             Settings = 546px at 6px (532 at 4). A 1080p screen leaves the pill
             600px, so eight rows still fit whole with room over. The founder's
             768px laptop gives the rail 720px and the pill 422px — which the
             rows already overflowed before this change, and that is the
             DESIGNED answer rather than a regression: the overflowing edge
             fades and the lit row scrolls itself clear (see the note at the
             head of this file). Fourteen more pixels of track changes nothing
             about which rows are reachable. */
          "relative flex h-full w-full flex-col items-center gap-1.5",
          /* The track holds GROUPS, not links, and the groups hold different
             numbers of items — so sharing the height between the groups would
             give a 1-item group as much room as a 4-item one. `contents`
             dissolves each group's box so its rows become flex children of the
             track itself, and all fourteen then share the pill evenly. The
             groups keep their list semantics for a screen reader because the
             ul and li elements are still in the tree. */
          "[&>ul]:contents",
          /* …and `relative` on the ROW is what that dissolution cost us. The
             indicator is an absolutely positioned sibling, and a positioned box
             paints above an unpositioned one whatever the source order — the
             <ul>s used to carry `relative` and hold the glyphs above it, but a
             box dissolved by `display: contents` generates no box for
             `position` to apply to, so the glyph on the ACTIVE row was being
             painted underneath the indicator and disappearing. Invisible while
             the indicator and the active fill were the same near-black; the
             moment the indicator became porcelain it read as an empty pill.
             The rows are positioned now, and they come after the indicator in
             source order, so they paint above it. */
          "[&_li]:relative",
          /* Every row: the SAME fixed h-14 at BOTH rail widths (founder,
             note 47). The rows used to compress on a short screen while the
             expanded ones were pinned, so widening the rail also made the
             pill a little LONGER — expansion has to read as pure widening,
             and one fixed rhythm in both modes is what makes the two pill
             heights identical when every fold is closed. A short screen now
             scrolls the pill behind its fade in BOTH modes (the nav is
             overflow-y-auto since note 45, the scrollbar invisible, the fade
             the only tell, and the lit button scrolls itself clear), so the
             height a small viewport cannot hold has an honest place to go. */
          /* Scoped to the DIRECT row lis (child combinators still see through
             the ul's display:contents) since note 45: a cluster's inline
             sub-list nests its own lis inside a row, and a blanket [&_li]
             would force the row grid's 56px geometry onto rows that are
             deliberately 36px and indented. The nested lis keep only the
             [&_li]:relative above, which is the paint-order fix and is as
             right for a sub-row over the indicator as for a row. */
          "[&>ul>li]:flex [&>ul>li]:h-14 [&>ul>li]:w-full [&>ul>li]:shrink-0 [&>ul>li]:items-center [&>ul>li]:justify-center",
          /* …with ONE exception, and it is keyed on the ROW'S CONTENT rather
             than on the rail's expand attribute (founder, note 14). A cluster
             that is unfolded is taller than one 56px slot, so its row must be
             allowed to grow; it used to be granted that by a
             `group-data-[expanded]/rail:h-auto` on the li in sidebar.tsx, and
             THAT attribute is removed in the first frame of a collapse — the
             row snapped back to 56px while the sublist underneath it was still
             animating shut, and the sub-rows spilled over the row below for
             the length of the ride. `:has([data-rail-cluster])` is true at
             both widths, so the row simply follows its own content: 56px while
             the group is folded (the header IS 56px), taller while it is open,
             and continuously in between while the fold rides its 220ms close.
             It outranks the h-14 above by one attribute selector, so the order
             of the two lines cannot matter. */
          "[&>ul>li:has([data-rail-cluster])]:h-auto",
          /* THE ICON COLUMN IS PINNED THROUGH THE WIDTH RIDE (founder, note
             20: collapsing lurched the circles toward the row's centre and
             slid them back in; expanding was fine). Every row control is
             w-full, so during the rail's 200ms width transition a row is
             momentarily WIDER than its resting box — and a centre-justified
             control re-centres its circle against that in-between width on
             every frame. Start-justified, the circle holds the nav's own
             14px inset (RAIL_PILL_PAD, the same at both widths since note
             20) at every frame in BOTH directions; collapsed at rest the
             content box IS the 56px circle, so start and centre are the
             same pixel and the resting design is untouched. Stated on the
             track with a child selector so it outranks each control's own
             justify class and also pins the rows this module does not
             render itself (the guide row). */
          "[&>ul>li>*]:justify-start"
        )}
      >
        <span
          ref={markRef}
          aria-hidden
          data-idle="true"
          className={cn(
            /* THE ACTIVE MARK IS THE ORG'S PRIMARY COLOUR (brand-colour law).
               `bg-rail-active` rides the --primary chain in both palettes now
               (globals.css): a brand circle on the white pill by day and on
               the card's own lifted navy by night. It was near-black by day
               and porcelain by night — two fixed colours nobody chose — and
               that is precisely what stopped the travelling indicator from
               retheming with Branding. Both surfaces it lands on are
               deliberately NEUTRAL, which is what makes a brand fill legible
               for every office: contrast.ts has already fitted --primary
               against the canvas (day) and the popover (night), and both
               rails are further from it than those. */
            /* left-0, not start-0: see place() — the offset applied to it is
               arithmetic on physical rects, so the anchor it is measured from
               must be physical too. */
            "pointer-events-none absolute top-0 left-0 rounded-full bg-rail-active",
            // Before the first measurement, and wherever the rail draws nothing
            // active, it is simply not there.
            /* The inline transition place() writes governs travel, and opacity
               is never in it — so appearing and disappearing are instant, and
               the indicator can never be caught half-faded mid-navigation. */
            "opacity-100 data-[idle]:opacity-0",
          )}
        />
        {children}
      </div>
    </nav>
  )
}
