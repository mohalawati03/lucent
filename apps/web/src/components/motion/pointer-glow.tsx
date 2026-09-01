"use client"

import { useEffect } from "react"

/**
 * Global driver for the liquid-glass button highlight: any element with
 * [data-glow] gets --glow-x/--glow-y CSS vars tracking the pointer while
 * hovered. One delegated listener for the whole app; buttons stay
 * server-rendered.
 */
export function PointerGlow() {
  useEffect(() => {
    let raf = 0

    const onMove = (event: PointerEvent) => {
      const target = (event.target as Element | null)?.closest?.(
        "[data-glow]"
      ) as HTMLElement | null
      if (!target) return

      if (raf) cancelAnimationFrame(raf)
      raf = requestAnimationFrame(() => {
        const rect = target.getBoundingClientRect()
        target.style.setProperty("--glow-x", `${event.clientX - rect.left}px`)
        target.style.setProperty("--glow-y", `${event.clientY - rect.top}px`)
      })
    }

    document.addEventListener("pointermove", onMove, { passive: true })
    return () => {
      document.removeEventListener("pointermove", onMove)
      if (raf) cancelAnimationFrame(raf)
    }
  }, [])

  return null
}
