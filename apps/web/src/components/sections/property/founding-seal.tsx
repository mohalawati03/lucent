"use client"

import * as Motion from "motion/react-m"

import { useReducedMotionSafe } from "@/lib/use-reduced-motion-safe"
import { useLocale } from "next-intl"

import { LucentMark } from "@/components/brand/logo"
import { cn } from "@/lib/utils"

/** 360° over 40s — a slow wax-seal drift; reversed in Arabic like the orbit. */
const SPIN = { duration: 40, repeat: Infinity, ease: "linear" } as const

/** Ring radius in the 100-unit viewBox; textLength closes the loop. */
const RADIUS = 38
const CIRCUMFERENCE = 2 * Math.PI * RADIUS

/**
 * Static id, not useId — React 19 ids («r0») are not safe inside SVG href
 * fragment references, and the seal renders once per page.
 */
const PATH_ID = "founding-seal-path"

/**
 * Rotating text seal above the founding heading: the section eyebrow
 * repeats around a circular textPath with the mark at rest in the center.
 * Purely decorative — the eyebrow itself is read right below — so the
 * whole seal is aria-hidden. Tracking is ltr-only: Arabic ligatures forbid
 * letter-spacing, and the shorter Arabic line repeats once more instead.
 */
export function FoundingSeal({ text, className }: { text: string; className?: string }) {
  const reduced = useReducedMotionSafe()
  const rtl = useLocale() === "ar"

  const ring = `${Array.from({ length: rtl ? 3 : 2 }, () => text).join(" · ")} · `

  const seal = (
    <svg viewBox="0 0 100 100" className="size-full">
      <defs>
        <path
          id={PATH_ID}
          d={`M 50 ${50 - RADIUS} a ${RADIUS} ${RADIUS} 0 1 1 -0.001 0`}
          fill="none"
        />
      </defs>
      <text fill="var(--ice)" fontSize="9" className={rtl ? undefined : "tracking-wide"}>
        <textPath href={`#${PATH_ID}`} textLength={CIRCUMFERENCE}>
          {ring}
        </textPath>
      </text>
    </svg>
  )

  return (
    <div aria-hidden="true" className={cn("relative mx-auto size-28", className)}>
      {reduced ? (
        <div className="absolute inset-0">{seal}</div>
      ) : (
        <Motion.div
          className="absolute inset-0"
          animate={{ rotate: rtl ? -360 : 360 }}
          transition={SPIN}
        >
          {seal}
        </Motion.div>
      )}
      <LucentMark className="text-ice absolute inset-0 m-auto size-6" />
    </div>
  )
}
