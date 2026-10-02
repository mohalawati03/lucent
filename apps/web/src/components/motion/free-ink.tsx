"use client"

import * as React from "react"
import * as Motion from "motion/react-m"

import { EASE } from "@/lib/motion"
import { cn } from "@/lib/utils"

/* one short irregular ink stroke — a hand's pass under the words, not a
   ruler's: it dips and lifts twice across its run */
const FREE_STROKE = "M2 5.4 C 16 3.4, 30 6.6, 48 4.8 C 66 3.1, 84 6.3, 98 4.4"

/**
 * The quiet emphasis the brand owns: ink text over a hand-drawn lumen
 * underline. Born under "two months free" on the pricing stage (the founder:
 * "i LOVED the signature line"), and now shared — the subscribe funnel wears
 * the same stroke wherever that phrase appears, so the claim looks
 * hand-marked rather than machine-badged.
 *
 * The stroke stretches to the words in either language
 * (preserveAspectRatio="none"; the height is em-based so the rendered
 * weight stays a fine line at every size), mirrors under rtl so the pen
 * still starts at the logical start, and draws exactly once when `drawn`
 * flips. Under reduced motion the stroke is simply there, already drawn.
 */
export function FreeInk({
  children,
  drawn,
  reduced,
  delay = 0.2,
  className,
}: {
  children: React.ReactNode
  drawn: boolean
  reduced: boolean
  delay?: number
  className?: string
}) {
  return (
    <span
      className={cn(
        "text-foreground/90 relative inline-block font-medium whitespace-nowrap",
        className
      )}
    >
      {children}
      <svg
        viewBox="0 0 100 8"
        preserveAspectRatio="none"
        aria-hidden="true"
        className="absolute inset-x-0 -bottom-[0.3em] h-[0.34em] w-full rtl:-scale-x-100"
      >
        {/* no vector-effect here: non-scaling-stroke and the dash-based
            pathLength draw disagree across engines, and a draw that might
            not run is worse than a stroke a hair thicker on long words */}
        {reduced ? (
          <path
            d={FREE_STROKE}
            fill="none"
            stroke="var(--lumen)"
            strokeWidth="2.5"
            strokeLinecap="round"
          />
        ) : (
          <Motion.path
            d={FREE_STROKE}
            fill="none"
            stroke="var(--lumen)"
            strokeWidth="2.5"
            strokeLinecap="round"
            initial={{ pathLength: 0 }}
            animate={{ pathLength: drawn ? 1 : 0 }}
            transition={{ duration: 0.7, ease: EASE, delay }}
          />
        )}
      </svg>
    </span>
  )
}
