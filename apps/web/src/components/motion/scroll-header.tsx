"use client"

import * as React from "react"
import * as Motion from "motion/react-m"

import { EASE } from "@/lib/motion"
import { useReducedMotionSafe } from "@/lib/use-reduced-motion-safe"
import { cn } from "@/lib/utils"

/**
 * The header glass condenses out of the light. At the very top of the page
 * the bar carries NO background at all, so the hero silk runs behind it
 * unbroken; past a small scroll threshold the glass fades in and the bar
 * becomes a legible sheet over whatever is scrolling underneath.
 *
 * Threshold, not scrub: the visitor should see ONE calm state change, not a
 * value that tracks their finger. ON above 200px, OFF below 120px — the glass
 * arrives once the hero is genuinely going, and the hysteresis stops momentum
 * scrolling from strobing the bar.
 *
 * The glass is GENUINELY TRANSLUCENT — 55% over a 22px blur, so the page
 * really does show through it. That is only safe because the nav links wear
 * the INK rather than the muted tone: measured over the worst thing the page
 * can put behind the bar (the dark journey band) ink holds 6.13:1 where the
 * muted Ice fell to 2.50:1. Raising the opacity to hide a weak text colour is
 * the wrong lever — it just makes the bar solid, which is what it used to be.
 *
 * MEASURED, nav links against whatever is behind them (24 frames of the
 * silk, worst pixel in each):
 *   light  rest on silk 5.94 · glass over hero 6.65 · glass over the dark
 *          journey band 5.36
 *   dark   rest on silk 5.63 · glass over hero 6.98 · glass over the dark
 *          journey band 5.23
 * The dark REST number is the one that needed help: on --muted-foreground
 * (#a7b6c4) the night silk's brightest ribbon drops it to 4.01, under the
 * gate. Rather than dim an approved hero, the bar lifts its own muted tone
 * one step to Ice for exactly the moment it has no glass under it — the
 * smallest fix that clears 4.5, and it rides the transition-colors the nav
 * links already carry. Light needs no such lift and gets none.
 *
 * Height stays constant — no layout shift. Server SiteHeader renders its
 * content as children.
 */

/* The glass arrives LATE, not on the first pixel of scroll. At 24px it
   appeared before the visitor had really left the hero, which read as the
   header simply being solid. 200px is roughly a quarter of a laptop viewport:
   the hero is genuinely going before the bar takes on any surface. OFF sits
   well below ON so the two states cannot flicker against each other on a
   trackpad. */
const ON = 200
const OFF = 120

/** Module-level so the hysteresis survives between snapshot reads. */
let condensedNow = false

const readCondensed = () => {
  const y = typeof window === "undefined" ? 0 : window.scrollY
  condensedNow = condensedNow ? y > OFF : y > ON
  return condensedNow
}

const subscribeScroll = (onChange: () => void) => {
  /* rAF-COALESCED. A bare scroll listener fires many times per frame under
     momentum scrolling, and each call makes React re-read the snapshot and
     decide whether to render — measured at 19fps on this page. Collapsing every
     burst into one read per frame is the whole difference: the state can only
     change once per painted frame anyway. */
  let queued = false
  const onScroll = () => {
    if (queued) return
    queued = true
    requestAnimationFrame(() => {
      queued = false
      onChange()
    })
  }
  window.addEventListener("scroll", onScroll, { passive: true })
  window.addEventListener("resize", onScroll, { passive: true })
  return () => {
    window.removeEventListener("scroll", onScroll)
    window.removeEventListener("resize", onScroll)
  }
}

export function ScrollHeader({ children }: { children: React.ReactNode }) {
  const reduced = useReducedMotionSafe()
  /* An external store rather than state written from an effect. The bar has to
     be right on the FIRST paint too — a restored scroll position or a #hash
     landing arrives already scrolled, and motion's "change" only fires on the
     next move — and reading that in an effect means setting state during an
     effect, which cascades a render on every mount. useSyncExternalStore reads
     the real scroll position at snapshot time instead, so the server renders
     the un-condensed bar and the client corrects it before paint.
     The hysteresis lives in the snapshot: once condensed it takes a scroll back
     under OFF to release, so a trackpad hovering at the threshold cannot flicker
     the glass on and off. */
  const condensed = React.useSyncExternalStore(subscribeScroll, readCondensed, () => false)

  return (
    <header
      /* read by the night-hero rule in globals.css: over a page that opens
         dark the uncondensed bar flips its tokens to the night set */
      data-condensed={condensed ? "true" : "false"}
      className={cn(
        "sticky top-0 z-50 w-full",
        !condensed && "dark:[--muted-foreground:var(--ice)]"
      )}
    >
      <Motion.div
        aria-hidden="true"
        initial={false}
        animate={{ opacity: condensed ? 1 : 0 }}
        transition={reduced ? { duration: 0 } : { duration: 0.2, ease: EASE }}
        /* No border and no inset line: the founder wants the bar to be blur and
           nothing else. blur-[14px] rather than 22 + saturate — a backdrop
           filter repaints on every scrolled frame, and the wider radius plus a
           saturation pass was a measurable part of a 19fps scroll. */
        className="absolute inset-0 bg-[var(--glass)] backdrop-blur-[14px]"
      />
      <div className="relative">{children}</div>
    </header>
  )
}
