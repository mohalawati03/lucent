"use client"

import { useSyncExternalStore } from "react"
import { useReducedMotion } from "motion/react"

const emptySubscribe = () => () => {}

/**
 * Hydration-safe reduced-motion flag for components that branch their DOM.
 * Plain useReducedMotion reads matchMedia on the first client render, so a
 * reduced-motion user hydrates different markup than the server rendered.
 * This returns false during SSR AND hydration (matching the server), then
 * flips after hydration — one extra render, zero mismatches. MotionConfig
 * reducedMotion="user" already stops transforms during that first frame.
 */
export function useReducedMotionSafe() {
  const hydrated = useSyncExternalStore(
    emptySubscribe,
    () => true,
    () => false
  )
  const reduced = useReducedMotion()
  return hydrated && !!reduced
}
