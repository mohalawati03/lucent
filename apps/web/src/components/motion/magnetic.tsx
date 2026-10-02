"use client"

import * as React from "react"
import { useMotionValue, useSpring } from "motion/react"
import * as Motion from "motion/react-m"

import { useReducedMotionSafe } from "@/lib/use-reduced-motion-safe"

/**
 * A whisper of gravity for the primary CTAs — max 3px pointer-relative
 * offset on the button container (never text). Pointer-relative, so RTL is
 * symmetric by construction. Off for reduced motion and coarse pointers.
 */
export function Magnetic({
  children,
  className,
}: {
  children: React.ReactNode
  className?: string
}) {
  const reduced = useReducedMotionSafe()
  const x = useMotionValue(0)
  const y = useMotionValue(0)
  const sx = useSpring(x, { stiffness: 260, damping: 22 })
  const sy = useSpring(y, { stiffness: 260, damping: 22 })

  if (reduced) return <div className={className}>{children}</div>

  const handleMove = (event: React.PointerEvent<HTMLDivElement>) => {
    if (event.pointerType !== "mouse") return
    const rect = event.currentTarget.getBoundingClientRect()
    x.set(((event.clientX - rect.left) / rect.width - 0.5) * 6)
    y.set(((event.clientY - rect.top) / rect.height - 0.5) * 6)
  }

  const reset = () => {
    x.set(0)
    y.set(0)
  }

  return (
    <Motion.div
      style={{ x: sx, y: sy }}
      onPointerMove={handleMove}
      onPointerLeave={reset}
      className={className}
    >
      {children}
    </Motion.div>
  )
}
