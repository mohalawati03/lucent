"use client"

import * as React from "react"
import * as Motion from "motion/react-m"

import { useReducedMotionSafe } from "@/lib/use-reduced-motion-safe"
import { cn } from "@/lib/utils"

/**
 * A fan of thirty-six long curves sweeping through the frame — the reference
 * the founder supplied, with two deliberate departures:
 *
 * DRAWN ONCE, NOT LOOPED. The reference cycles pathOffset forever, which is
 * thirty-six infinite animations running for the life of the page — the exact
 * class of cost the starfield rework paid down — and the founder asked for
 * "once" anyway. Here each curve draws itself in when the section enters the
 * view (staggered from the innermost out), settles, and stops. Scroll away
 * and back and it is simply there, finished, like ink that has dried.
 *
 * DETERMINISTIC. The reference set each duration with Math.random(), which
 * renders differently on server and client; the stagger here comes from the
 * path's own index, so every load draws the same picture.
 *
 * Colour comes from `currentColor` — set a text-* class on it. Under reduced
 * motion the finished drawing is shown outright.
 */
export function FloatingPathsBackground({
  position,
  children,
  className,
}: {
  position: number
  className?: string
  children?: React.ReactNode
}) {
  const reduced = useReducedMotionSafe()

  const paths = Array.from({ length: 36 }, (_, i) => ({
    id: i,
    d: `M-${380 - i * 5 * position} -${189 + i * 6}C-${
      380 - i * 5 * position
    } -${189 + i * 6} -${312 - i * 5 * position} ${216 - i * 6} ${
      152 - i * 5 * position
    } ${343 - i * 6}C${616 - i * 5 * position} ${470 - i * 6} ${
      684 - i * 5 * position
    } ${875 - i * 6} ${684 - i * 5 * position} ${875 - i * 6}`,
    width: 0.5 + i * 0.03,
    opacity: 0.06 + i * 0.022,
  }))

  return (
    <div className={cn("relative w-full", className)}>
      <div aria-hidden="true" className="pointer-events-none absolute inset-0">
        <svg className="size-full" viewBox="0 0 696 316" fill="none" preserveAspectRatio="xMidYMid slice">
          {paths.map((path) => (
            <Motion.path
              key={path.id}
              d={path.d}
              stroke="currentColor"
              strokeWidth={path.width}
              strokeOpacity={path.opacity}
              initial={reduced ? { pathLength: 1, opacity: 1 } : { pathLength: 0, opacity: 0 }}
              whileInView={reduced ? undefined : { pathLength: 1, opacity: 1 }}
              viewport={{ once: true, margin: "-60px" }}
              transition={{
                duration: 2.2,
                delay: path.id * 0.045,
                ease: [0.22, 1, 0.36, 1],
              }}
            />
          ))}
        </svg>
      </div>
      {children}
    </div>
  )
}

export default FloatingPathsBackground
