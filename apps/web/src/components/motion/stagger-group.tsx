"use client"

import * as Motion from "motion/react-m"

import { useReducedMotionSafe } from "@/lib/use-reduced-motion-safe"

import { DUR, EASE, STAGGER, VIEWPORT } from "@/lib/motion"

const presets = {
  fade: {
    hidden: { opacity: 0 },
    visible: { opacity: 1 },
  },
  rise: {
    hidden: { opacity: 0, y: 16 },
    visible: { opacity: 1, y: 0 },
  },
  lucent: {
    hidden: { opacity: 0, y: 12, filter: "blur(8px)" },
    /* transitionEnd clears the inline filter — a lingering blur(0px) makes
       the wrapper a backdrop root, which silently disables backdrop-filter
       on the glass card inside */
    visible: { opacity: 1, y: 0, filter: "blur(0px)", transitionEnd: { filter: "none" } },
  },
} as const

/**
 * Orchestrated in-view stagger — one IntersectionObserver per group instead
 * of one per item. Never more than ~6 distinctly staggered children; later
 * items should share the cap.
 */
export function StaggerGroup({
  children,
  stagger = STAGGER,
  className,
}: {
  children: React.ReactNode
  stagger?: number
  className?: string
}) {
  return (
    <Motion.div
      initial="hidden"
      whileInView="visible"
      viewport={VIEWPORT}
      variants={{ visible: { transition: { staggerChildren: stagger } } }}
      className={className}
    >
      {children}
    </Motion.div>
  )
}

export function StaggerItem({
  children,
  preset = "rise",
  className,
}: {
  children: React.ReactNode
  preset?: keyof typeof presets
  className?: string
}) {
  const reduced = useReducedMotionSafe()

  return (
    <Motion.div
      variants={reduced ? presets.fade : presets[preset]}
      transition={{ duration: DUR.reveal, ease: EASE }}
      className={className}
    >
      {children}
    </Motion.div>
  )
}
