"use client"

import * as Motion from "motion/react-m"

import { useReducedMotionSafe } from "@/lib/use-reduced-motion-safe"
import { DUR, EASE, VIEWPORT } from "@/lib/motion"

/*
 * Loose paper coming to order. Each child arrives slightly ROTATED and
 * offset — a note that was lying where somebody left it — and settles
 * square as the section enters view. It is the Problem section's own
 * argument performed: the office that runs on memory is a desk of loose
 * slips, and the settling is what the rest of the page is for.
 *
 * The tilts are a fixed table, not random: the same load every time, the
 * same on server and client, and tuned so no two neighbours lean the same
 * way. Reduced motion renders everything already settled.
 */
const TILT = [-2.6, 2.1, 2.8, -1.9, -2.3, 1.7]
const DRIFT: Array<[number, number]> = [
  [-14, 10], [12, 14], [-10, 16], [14, 8], [-12, 12], [10, 14],
]

export function ScatterSettle({
  index,
  className,
  children,
}: {
  index: number
  className?: string
  children: React.ReactNode
}) {
  const reduced = useReducedMotionSafe()
  if (reduced) return <div className={className}>{children}</div>

  const [x, y] = DRIFT[index % DRIFT.length]

  return (
    <Motion.div
      className={className}
      initial={{ opacity: 0, x, y, rotate: TILT[index % TILT.length] }}
      whileInView={{ opacity: 1, x: 0, y: 0, rotate: 0 }}
      viewport={VIEWPORT}
      transition={{ duration: DUR.reveal * 1.15, delay: index * 0.09, ease: EASE }}
    >
      {children}
    </Motion.div>
  )
}
