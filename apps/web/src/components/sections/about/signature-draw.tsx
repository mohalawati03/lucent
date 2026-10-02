"use client"

import * as Motion from "motion/react-m"

import { useReducedMotionSafe } from "@/lib/use-reduced-motion-safe"

import { EASE, VIEWPORT } from "@/lib/motion"
import { cn } from "@/lib/utils"

const FLOURISH = "M2 16 C 26 5, 52 22, 82 12 C 97 7, 110 9, 118 13"

/**
 * The signature's flourish — one elegant stroke that draws itself beneath
 * the founder's name, then hands off to the shimmer rule below. Mirrored
 * in rtl so the pen still starts at the logical start of the line; full
 * static stroke under reduced motion.
 */
export function SignatureDraw({ className }: { className?: string }) {
  const reduced = useReducedMotionSafe()

  return (
    <svg
      viewBox="0 0 120 24"
      fill="none"
      aria-hidden="true"
      className={cn("h-6 w-30 rtl:-scale-x-100", className)}
    >
      {reduced ? (
        <path d={FLOURISH} stroke="var(--ice)" strokeWidth="1.25" strokeLinecap="round" />
      ) : (
        <Motion.path
          d={FLOURISH}
          stroke="var(--ice)"
          strokeWidth="1.25"
          strokeLinecap="round"
          initial={{ pathLength: 0 }}
          whileInView={{ pathLength: 1 }}
          viewport={VIEWPORT}
          transition={{ duration: 1.2, ease: EASE }}
        />
      )}
    </svg>
  )
}
