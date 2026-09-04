"use client"

import * as React from "react"
import { motion, useScroll, useSpring, useTransform } from "motion/react"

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
  /* THE BEAM (founder: "add the light beam scroll effect"): a vertical ray
     that lengthens out of the kernel toward the price as the reader scrolls
     — scaleY on its own axis so the compositor pays nothing, slightly behind
     the glow's own curve so the light spreads FIRST and then reaches. */
  const beamGrow = useTransform(p, [0.12, 0.7], [0, 1])
  const beamGlow = useTransform(p, [0.12, 0.4], [0, 1])
  /* the kernel kindles in early and then STAYS — no closing fade, per the
     founder: the effect is a small light spreading, never light that comes
     and goes */
  const opacity = useTransform(p, [0, 0.3], [0, 1])

  const glow = (
    <div
      aria-hidden="true"
      className="size-full bg-[radial-gradient(min(40rem,88%)_min(24rem,46%)_at_50%_0%,var(--glow-1),transparent_70%)]"
    />
  )

  /* The ray itself: a hair of core light inside a soft sheath, both drawn as
     horizontal gradients so the beam has no hard vector edge anywhere. It
     hangs from the kernel's own origin point and only ever scales on Y. */
  const beam = (
    <div aria-hidden="true" className="absolute inset-x-0 top-0 flex h-[26rem] justify-center">
      <div className="h-full w-40 bg-[linear-gradient(to_right,transparent,var(--glow-1)_50%,transparent)] opacity-30" />
      <div className="absolute h-full w-1 bg-[linear-gradient(to_bottom,var(--glow-1),transparent_85%)]" />
    </div>
  )

  /* The sticky shell: pointer-events-none so the pinned layer can never
     shadow the CTA under it; w-full because the section's inner column is
     items-center. h-24/-mt-24 (and the sm pair) cancel out, so the shell
     is invisible to the layout of everything after it. */
  const shell =
    "pointer-events-none sticky top-0 z-0 -mt-24 h-24 w-full sm:-mt-32 sm:h-32"

  /* The glow's canvas hangs 30rem DOWN from the sticky line — exactly the
     box the old absolute layer occupied at the seam, now carried along. */
  const canvas = "h-[30rem] w-full"

  /* The ref stays mounted on the reduced branch too: useScroll runs
     unconditionally (hooks order) and motion expects its target to exist
     by the time its measurement effect fires. Reduced motion keeps the
     STICKY (staying visible is layout, not motion) but renders the light
     permanently at full spread — nothing scroll-linked ever moves. */
  if (reduced)
    return (
      <div ref={ref} className={shell}>
        <div className={canvas + " relative"}>
          {glow}
          {/* reduced motion: the beam rests at full reach — presence is
              layout, only the lengthening was motion */}
          {beam}
        </div>
      </div>
    )

  return (
    <div ref={ref} className={shell}>
      <motion.div
        /* transformOrigin 50% 0% — the radial's own centre — so the scale
           reads as light spreading outward from its source point at the
           seam, not as the whole layer zooming in from its middle */
        style={{ opacity, scale, transformOrigin: "50% 0%" }}
        className={`${canvas} relative will-change-transform`}
      >
        {glow}
        <motion.div
          style={{ opacity: beamGlow, scaleY: beamGrow, transformOrigin: "50% 0%" }}
          className="absolute inset-0 will-change-transform"
        >
          {beam}
        </motion.div>
      </motion.div>
    </div>
  )
}
