"use client"

import * as React from "react"
import { useScroll, useSpring, useTransform } from "motion/react"
import * as Motion from "motion/react-m"

import { useReducedMotionSafe } from "@/lib/use-reduced-motion-safe"

import { SPRING_SCRUB } from "@/lib/motion"

/**
 * Scroll-linked drift + settle for media and aria-hidden glow layers ONLY —
 * never text columns. Vertical-only, so ltr/rtl are identical. y is capped
 * at 48px (~8% rule). Pre-hydration it renders unstyled (fully visible).
 */
export function Parallax({
  children,
  y = 32,
  scaleFrom,
  className,
}: {
  children: React.ReactNode
  y?: number
  scaleFrom?: number
  className?: string
}) {
  const ref = React.useRef<HTMLDivElement>(null)
  const reduced = useReducedMotionSafe()
  const travel = Math.min(Math.abs(y), 48)

  const { scrollYProgress } = useScroll({
    target: ref,
    offset: ["start end", "end start"],
  })
  const yRaw = useTransform(scrollYProgress, [0, 1], [travel, -travel])
  const ySmooth = useSpring(yRaw, SPRING_SCRUB)
  const scale = useTransform(scrollYProgress, [0, 0.5], [scaleFrom ?? 1, 1])

  /* The ref rides the reduced branch too: useScroll is called unconditionally
     (hooks order), and motion asserts a passed target ref is hydrated by the
     time its effect runs. A plain div with no motion styles keeps the reduced
     rendering perfectly static while satisfying that invariant. */
  if (reduced)
    return (
      <div ref={ref} className={className}>
        {children}
      </div>
    )

  return (
    <Motion.div ref={ref} style={{ y: ySmooth, scale }} className={className}>
      {children}
    </Motion.div>
  )
}

/**
 * First-viewport depth layers: each layer drifts down by `factor` of the
 * scroll distance, so deeper layers (larger factor) leave slower and the
 * hero pulls apart in planes as you scroll away. Window-scroll based —
 * only for sections that sit at the very top of the page.
 */
export function ParallaxLayer({
  children,
  factor = 0.15,
  fade = false,
  className,
}: {
  children: React.ReactNode
  factor?: number
  fade?: boolean
  className?: string
}) {
  const reduced = useReducedMotionSafe()
  const { scrollY } = useScroll()
  const yRaw = useTransform(scrollY, [0, 1000], [0, 1000 * factor])
  const ySmooth = useSpring(yRaw, SPRING_SCRUB)
  const opacity = useTransform(scrollY, [0, 700], [1, fade ? 0.35 : 1])

  if (reduced) return <div className={className}>{children}</div>

  return (
    <Motion.div style={{ y: ySmooth, opacity }} className={className}>
      {children}
    </Motion.div>
  )
}

/**
 * Hero-only sibling: the content sinks and dims slightly slower than the
 * page scrolls away — the light recedes behind you.
 */
export function Recede({
  children,
  className,
}: {
  children: React.ReactNode
  className?: string
}) {
  const reduced = useReducedMotionSafe()
  const { scrollY } = useScroll()
  const range = typeof window !== "undefined" ? window.innerHeight * 0.6 : 600
  const yRaw = useTransform(scrollY, [0, range], [0, -48])
  const opacity = useTransform(scrollY, [0, range], [1, 0.55])
  const ySmooth = useSpring(yRaw, SPRING_SCRUB)

  if (reduced) return <div className={className}>{children}</div>

  return (
    <Motion.div style={{ y: ySmooth, opacity }} className={className}>
      {children}
    </Motion.div>
  )
}
