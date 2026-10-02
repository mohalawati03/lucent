"use client"

import * as React from "react"
import { useScroll, useSpring, useTransform } from "motion/react"
import * as Motion from "motion/react-m"

import { useReducedMotionSafe } from "@/lib/use-reduced-motion-safe"

import { SPRING_SCRUB } from "@/lib/motion"

/**
 * The pre-pricing light: the radial that rests at the very top of the
 * #pricing section, directly under "Watch it work." — the seam the founder
 * pointed at. Its scroll story has changed shape three times at his word:
 * the generic Parallax drift read as static, the plain opacity fade he
 * called out too ("all the light coming and going"), and the version after
 * that scrolled UP AND AWAY with the seam while the visitor was still
 * reading the price. So the light now does two things:
 *
 * 1. GROWS — scroll progress drives SCALE from a small kernel to the full
 *    40rem spread, while opacity ramps the kernel in over the first
 *    stretch and then HOLDS: once lit, the light never dims on stage.
 * 2. STAYS — the layer is `sticky top-0`, so the moment the seam reaches
 *    the top of the screen the glow PINS there and rides the viewport for
 *    the section's whole span instead of leaving with the seam. Section
 *    #pricing renders this inside its inner container (which is never
 *    transformed — the section passes drift={false} for exactly this
 *    family of reasons), so viewport-sticky genuinely works here, the same
 *    contract PricingStage already relies on.
 *
 * A beam and then a room-filling wash were both tried under this light in
 * September 2026 and both came out at the founder's word — the beam pointed,
 * the wash drowned the kernel's own growth. What he kept asking for was the
 * ORIGINAL story: a small light at the seam that spreads as you scroll, and
 * nothing else. This file is that story and should stay it.
 *
 * Geometry of the sticky wrapper: NET-ZERO in flow. The negative top
 * margin cancels the inner container's own py-24/py-32 so the light's
 * RESTING place stays the true section seam it was designed for, and the
 * wrapper's height exactly repays that margin — the column's other
 * children (the stage, the fine print) sit precisely where they always
 * did. The margin moves only where the layer rests, never where it pins
 * (that is top-0 of the viewport).
 *
 * The maths still hold while pinned: motion measures the target's offsets
 * once, so progress keeps counting plain scroll distance after the layer
 * starts travelling — and because both curves CLAMP (scale at 1 by 0.65,
 * opacity at 1 by 0.3, both complete right as the seam reaches the top),
 * the pinned light simply holds its full spread. No un-growing, no drift.
 */
export function PricingLight() {
  const ref = React.useRef<HTMLDivElement>(null)
  const reduced = useReducedMotionSafe()

  const { scrollYProgress } = useScroll({
    target: ref,
    offset: ["start end", "end start"],
  })
  const p = useSpring(scrollYProgress, SPRING_SCRUB)
  /* growth does the storytelling — transform only, so the spread costs the
     compositor nothing while the page scrolls under it */
  const scale = useTransform(p, [0, 0.65], [0.25, 1])
  /* the kernel kindles in early and then STAYS — no closing fade, per the
     founder: the effect is a small light spreading, never light that comes
     and goes */
  const opacity = useTransform(p, [0, 0.3], [0, 1])

  /* THREE LAYERS OR IT IS NOT A LIGHT (founder, after the single comet
     radial read as a rumour on wool): a saturated lumen core where the
     filament would be, a full-strength comet bloom around it, and the wide
     soft halo the section always had. On the near-white wool ground,
     "bright" can only be painted with the blue's own body — white-leaning
     mixes vanish into the page. The stack lives in globals.css as
     bg-pricing-lamp: a stacked-gradient ARBITRARY class silently fails
     Tailwind's parser (no rule is emitted, the light never paints), which
     is exactly how this light went missing in the first place. The utility
     also carries the geometry lessons: proportional radii that finish
     fading inside the box, and a top mask that blooms the light in just
     under the seam — the section overflow-clips AT the seam, so anything
     bright on the box's first row would print as a straight line. */
  const glow = <div aria-hidden="true" className="bg-pricing-lamp size-full" />

  /* The sticky shell: pointer-events-none so the pinned layer can never
     shadow the CTA under it; w-full because the section's inner column is
     items-center. h-24/-mt-24 (and the sm pair) cancel out, so the shell
     is invisible to the layout of everything after it. */
  const shell =
    "pointer-events-none sticky top-0 z-0 -mt-24 h-24 w-full sm:-mt-32 sm:h-32"

  /* The glow's canvas hangs 30rem DOWN from the sticky line — exactly the
     box the old absolute layer occupied at the seam, now carried along. */
  const canvas = "relative h-[30rem] w-full"

  /* The ref stays mounted on the reduced branch too: useScroll runs
     unconditionally (hooks order) and motion expects its target to exist
     by the time its measurement effect fires. Reduced motion keeps the
     STICKY (staying visible is layout, not motion) but renders the light
     permanently at full spread — nothing scroll-linked ever moves. */
  if (reduced)
    return (
      <div ref={ref} className={shell}>
        <div className={canvas}>{glow}</div>
      </div>
    )

  return (
    <div ref={ref} className={shell}>
      <Motion.div
        /* transformOrigin 50% 0% — the radial's own centre — so the scale
           reads as light spreading outward from its source point at the
           seam, not as the whole layer zooming in from its middle */
        style={{ opacity, scale, transformOrigin: "50% 0%" }}
        className={`${canvas} will-change-transform`}
      >
        {glow}
      </Motion.div>
    </div>
  )
}
