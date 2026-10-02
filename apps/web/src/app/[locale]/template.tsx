"use client"

import { useEffect, useState } from "react"
import * as Motion from "motion/react-m"

import { useReducedMotionSafe } from "@/lib/use-reduced-motion-safe"

import { EASE } from "@/lib/motion"

/**
 * Page-enter veil for client navigations only. The FIRST load renders bare
 * children — the LCP path stays byte-identical and the heroes' CSS
 * entrances remain the only first-load choreography. Templates remount per
 * navigation, so later pages fade in and compose with their hero cascade.
 * The initializer must stay PURE (StrictMode double-invokes it); the module
 * flag flips in an effect after mount.
 */
let hasNavigated = false

export default function Template({ children }: { children: React.ReactNode }) {
  const [isFirstLoad] = useState(() => !hasNavigated)
  useEffect(() => {
    hasNavigated = true
  }, [])
  const reduced = useReducedMotionSafe()

  if (isFirstLoad || reduced) return <>{children}</>

  return (
    <Motion.div
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.4, ease: EASE }}
    >
      {children}
    </Motion.div>
  )
}
