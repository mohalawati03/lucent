"use client"

import * as React from "react"

import { cn } from "@/lib/utils"
import { Button } from "@/components/ui/button"
import { CONTROL_TRIGGER } from "@/components/ui/control"

/**
 * A SEGMENTED control: two or three exclusive choices, all of them visible, in
 * about the space a select takes and without the click that opens one. The right
 * control for a short fixed VIEW switch — the cheques list ⇄ calendar, the floor
 * plan's occupancy ⇄ payments, a report's orientation — where Tabs are for the
 * sections of a record and a SelectMenu is for a choice out of many.
 *
 * Every item is a plain submit button, so a group placed in a form works with
 * JavaScript disabled. The group needs an aria-label, and the chosen item carries
 * aria-pressed: a screen reader is told what the set is for and which one is on,
 * which no amount of styling would convey.
 *
 * The dress (founder notes 12 and 15 — "make the selections like this too"):
 *   - the TRACK is the control pill out of `ui/control.ts`, the same white
 *     h-11 borderless pill every closed select wears, so a segmented control
 *     standing beside the dashboard's period menu reads as one family and not
 *     as a recessed stranger. Only the pill's px-4 gives way to a 4px lane all
 *     round (`p-1`), because a track holds items rather than a label;
 *   - the CHOSEN item is the BRAND pill (the standing brand-colour law):
 *     `bg-primary` with its measured `--primary-foreground` — the org's own
 *     Primary Colour riding its runtime token, the exact fill the header's
 *     search circle and the primary button paint, so re-branding an office
 *     repaints every chosen segment in the same breath. Never the fixed ink,
 *     never a hex. A full luminance inversion is a stronger signal than the
 *     old raised plane and still owes nothing to hue: it survives a colour
 *     vision deficiency and a greyscale printout;
 *   - the chosen radius is THE PILL (founder note 19, closing note 29). Note 29
 *     asked for MORE rounded, CLOSER to the pill, and landed on a one-off
 *     `rounded-[1rem]` half-step; note 19 is the founder looking at the whole
 *     workspace and asking "why are some buttons round and some not?" — so the
 *     half-step goes and the chosen segment is `rounded-pill`, the same capsule
 *     the track, the buttons, the view switcher and the pager wear. Closer to
 *     the pill was the direction; the pill is the destination, and one shared
 *     token cannot drift the way a bracket value can (the vocabulary is stated
 *     in ui/control.ts);
 *   - items stretch to the track's lane, and on a coarse pointer they rise to
 *     the 44px target, which takes the whole track to h-13 (52px) there.
 *
 * THE FILL SLIDES (founder note 56): the fill is ONE pill element that travels
 * to the chosen option over 200ms instead of each option repainting itself —
 * the choice visibly moves rather than teleporting. The buttons keep their
 * aria-pressed state exactly as before; the pill is aria-hidden furniture. The
 * items still carry their own brand fill as a fallback — it is what a no-JS form
 * post and the server-rendered first paint show — and they step aside (via the
 * track's `data-ready`) only once the pill has actually been measured into
 * place, so there is never a frame with no chosen state visible. Motion-reduce
 * gets the same pill with the transition off: instant, as note 56 asks.
 *
 * Link-based groups (the cheques list ⇄ calendar) keep their static dress: a
 * navigation remounts the page, so there is nothing for a pill to slide from,
 * and their chosen state is `aria-current`, which the slide deliberately does
 * not claim.
 */

/* useLayoutEffect measures DOM and has nothing to do on the server; the
   swap silences the SSR pass without changing client behaviour. */
const useIsoLayoutEffect =
  typeof window !== "undefined" ? React.useLayoutEffect : React.useEffect

const Segmented = ({
  className,
  children,
  ...props
}: React.ComponentProps<"div">) => {
  const trackRef = React.useRef<HTMLDivElement | null>(null)
  const pillRef = React.useRef<HTMLSpanElement | null>(null)
  /* `ready` flips AFTER the first paint: the first placement happens in the
     layout effect below (pre-paint, so nothing flashes), and only then do the
     items surrender their fallback fill and the pill gain its transition —
     which is also what keeps the mount from animating in from nowhere. */
  const [ready, setReady] = React.useState(false)

  useIsoLayoutEffect(() => {
    const track = trackRef.current
    const pill = pillRef.current
    if (!track || !pill) return

    const place = () => {
      const chosen = track.querySelector<HTMLElement>('[aria-pressed="true"]')
      if (!chosen) {
        pill.style.opacity = "0"
        return
      }
      /* PHYSICAL left anchor + PHYSICAL offsetLeft + PHYSICAL translateX, on
         purpose and as one system: offsetLeft is measured from the track's
         left edge in both directions, so anchoring the pill `left-0` and
         translating by that measurement lands on the chosen item under RTL
         exactly as under LTR — the items themselves are laid out logically,
         and the measurement simply follows them. Mirroring any one of the
         three (an `rtl:` variant, a logical `start-0`) would break the pair. */
      pill.style.opacity = "1"
      pill.style.width = `${chosen.offsetWidth}px`
      pill.style.transform = `translateX(${chosen.offsetLeft}px)`
    }

    place()
    /* The state lives on the buttons as aria-pressed (React call sites flip it
       in place, full-page form posts re-render it), so following the attribute
       is what keeps every call site working without a new prop. */
    const moves = new MutationObserver(place)
    moves.observe(track, {
      subtree: true,
      childList: true,
      attributes: true,
      attributeFilter: ["aria-pressed"],
    })
    /* Re-measure when the track or any item changes size — a container query
       breakpoint, a web font arriving late, a label swapping locale. */
    const sizes = new ResizeObserver(place)
    sizes.observe(track)
    for (const item of Array.from(track.children))
      if (item !== pill) sizes.observe(item)
    return () => {
      moves.disconnect()
      sizes.disconnect()
    }
  }, [])

  React.useEffect(() => setReady(true), [])

  return (
    <div
      ref={trackRef}
      role="group"
      data-slot="segmented"
      data-ready={ready ? "" : undefined}
      className={cn(
        CONTROL_TRIGGER,
        /* p-1 replaces the pill's px-4: the 4px lane is what lets the chosen
           segment read as a pill INSIDE a pill rather than a stripe touching
           the track's edge. On-canvas call sites pass NO shadow: note 16b
           took the lift off CONTROL_TRIGGER_ON_CANVAS and this line used to
           still send them looking for one, which is how the cheques view
           switch kept a hardcoded black smudge after the rest went flat.
           `relative` is the sliding pill's positioning context — offsetLeft
           above is measured against exactly this box. */
        "group/segmented relative inline-flex items-center gap-1 p-1 pointer-coarse:h-13",
        className
      )}
      {...props}
    >
      {/* THE ONE BRAND PILL that slides between choices (note 56): bg-primary,
          the org's own runtime Primary token (the brand-colour law — never
          the fixed ink), so a re-branded office repaints the chosen fill the
          moment its Branding settings save. Positioned
          under the items (they are `relative`, so they paint above it) and
          inert to the pointer; 200ms is the motion brief's calm band, and
          motion-reduce swaps the glide for an instant landing — the ARIA
          state never waits on either. */}
      <span
        ref={pillRef}
        aria-hidden
        className={cn(
          "pointer-events-none absolute inset-y-1 left-0 rounded-pill bg-primary opacity-0",
          ready &&
            "transition-[transform,width] duration-200 motion-reduce:transition-none"
        )}
      />
      {children}
    </div>
  )
}

/**
 * `grow basis-auto`, not `flex-1`.
 *
 * The three declarations here are one argument. Segments GROW so that a group
 * given a width (the sidebar's theme switch, the PDF panel's orientation) fills
 * it as one control rather than sitting in it as three touching buttons. They
 * start from their CONTENT width, because `flex-1` is `flex: 1 1 0%` — a zero
 * basis that makes every segment the same width as the narrowest, which clipped
 * "Calendar" beside "List" in a group that had all the room in the world. And
 * `min-w-0` with the ellipsis keeps the last resort available: in a track too
 * narrow for the labels they shrink and truncate rather than overflowing (the
 * English sidebar's "System" used to push out of the rail while the shorter
 * Arabic labels fitted).
 */
const SegmentedItem = ({
  className,
  ...props
}: React.ComponentProps<typeof Button>) => (
  <Button
    type="submit"
    variant="segment"
    size="sm"
    className={cn(
      /* `relative` lifts the label above the track's sliding pill (a
         positioned element paints over an earlier positioned sibling). */
      "relative min-w-0 grow basis-auto overflow-hidden text-ellipsis",
      /* The item fills the track's 4px lane rather than keeping the button's
         own height, so the chosen pill is concentric with the track in both
         the h-11 rest state and the h-13 coarse state (where Button's own
         pointer-coarse:h-11 comes back and equals the lane exactly). The 2xs
         type and px-3 are the period toggle's own measurements; rounded-pill
         is the one radius every small control in the workspace wears (note 19;
         see the track's doc and ui/control.ts), restated here so the item and
         the sliding fill behind it can never disagree about their corner. The
         colour transition matches the pill's 200ms, so the label's ink
         crossfades while the fill travels. */
      "h-auto self-stretch rounded-pill px-3 text-2xs transition-colors duration-200 motion-reduce:transition-none",
      /* THE CHOSEN SEGMENT IS THE BRAND PILL — bg-primary with its measured
         foreground, the org's runtime Primary token (brand-colour law: never
         the fixed ink, never a hex). The `segment` variant in ui/button.tsx
         now says the same thing, so these are a restatement rather than an
         override — deliberately, because a Segmented item is where the rule
         is most visible and the two files must not be able to drift.
         Spelled against BOTH selectors because a group of
         real links (the cheques list ⇄ calendar switch) states its choice
         with aria-current="page" — aria-pressed is not valid on a link — and
         the primitive owes both spellings the same dress. */
      "aria-pressed:border-transparent aria-pressed:bg-primary aria-pressed:text-primary-foreground aria-pressed:shadow-none",
      "aria-[current=page]:border-transparent aria-[current=page]:bg-primary aria-[current=page]:text-primary-foreground aria-[current=page]:shadow-none",
      /* Once the track's sliding pill is measured into place (data-ready) the
         pressed item's OWN fill steps aside and the travelling pill carries
         the brand fill instead — aria-pressed only: link groups remount on
         navigation, so their static aria-current dress stays whole. The `!`
         is load-bearing: the group variant compiles through :where(), so this
         rule ties the plain aria-pressed fill on specificity and would
         otherwise win or lose on stylesheet order alone. */
      "group-data-[ready]/segmented:aria-pressed:bg-transparent!",
      className
    )}
    {...props}
  />
)

export { Segmented, SegmentedItem }
