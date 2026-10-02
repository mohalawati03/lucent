"use client"

import * as Motion from "motion/react-m"

import { useReducedMotionSafe } from "@/lib/use-reduced-motion-safe"

import { LucentMark } from "@/components/brand/logo"
import { EASE, STAGGER } from "@/lib/motion"

/**
 * "Convergence": the six diamonds begin displaced outward along their own
 * radial axes and drift inward to assemble the mark, then the whole mark
 * breathes on a 7s loop. Displacement is applied pre-rotation, so the
 * choreography is rotationally symmetric — identical in rtl.
 */
export function LucentMarkHero({ className }: { className?: string }) {
  const reduced = useReducedMotionSafe()

  if (reduced) return <LucentMark className={className} />

  return (
    <Motion.div
      animate={{ scale: [1, 1.015, 1] }}
      transition={{ duration: 7, ease: "easeInOut", repeat: Infinity, delay: 1.4 }}
      className={className}
    >
      <svg viewBox="0 0 100 100" fill="currentColor" aria-hidden="true" className="size-full">
        {[0, 60, 120, 180, 240, 300].map((angle, i) => (
          <g key={angle} transform={`rotate(${angle} 50 50)`}>
            <Motion.polygon
              points="50,4 59,26 50,42 41,26"
              initial={{ opacity: 0, y: -14 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 1.0, delay: 0.1 + i * STAGGER, ease: EASE }}
            />
          </g>
        ))}
      </svg>
    </Motion.div>
  )
}
