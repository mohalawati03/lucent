"use client"

import * as React from "react"

import { cn } from "@/lib/utils"

/**
 * Wraps a card so a large blurred pool of ice light follows the cursor
 * under the content (see .sheen-card in globals.css). Position updates go
 * straight to CSS vars via the ref — no React re-renders on pointermove.
 */
export function SheenCard({
  children,
  className,
}: {
  children: React.ReactNode
  className?: string
}) {
  const ref = React.useRef<HTMLDivElement>(null)

  const onPointerMove = (event: React.PointerEvent<HTMLDivElement>) => {
    const el = ref.current
    if (!el) return
    const rect = el.getBoundingClientRect()
    el.style.setProperty("--sheen-x", `${event.clientX - rect.left}px`)
    el.style.setProperty("--sheen-y", `${event.clientY - rect.top}px`)
  }

  return (
    <div ref={ref} onPointerMove={onPointerMove} className={cn("sheen-card", className)}>
      {children}
    </div>
  )
}
