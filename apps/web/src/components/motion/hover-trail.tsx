"use client"

import { useEffect } from "react"

const THROTTLE_MS = 70
const DOT_LIFETIME_MS = 3200
const MAX_LIVE_DOTS = 20

/**
 * Global pointer-trail for every button: blurred ice-gradient dots spawn
 * along the pointer path and fade away. One delegated listener; dots are
 * plain DOM appended into a clipping layer inside the button (negative z,
 * under the label). Off for reduced motion and coarse pointers.
 */
export function HoverTrail() {
  useEffect(() => {
    if (
      window.matchMedia("(prefers-reduced-motion: reduce)").matches ||
      window.matchMedia("(pointer: coarse)").matches
    ) {
      return
    }

    let lastSpawn = 0
    let liveDots = 0

    const onMove = (event: PointerEvent) => {
      const button = (event.target as Element | null)?.closest?.(
        '[data-slot="button"]'
      ) as HTMLElement | null
      // the primary CTA keeps a clean surface — no trail on luminous
      if (!button || button.dataset.variant === "luminous") return

      const now = performance.now()
      if (now - lastSpawn < THROTTLE_MS || liveDots >= MAX_LIVE_DOTS) return
      lastSpawn = now

      let layer = button.querySelector<HTMLElement>(":scope > .hover-trail-layer")
      if (!layer) {
        layer = document.createElement("span")
        layer.className = "hover-trail-layer"
        layer.setAttribute("aria-hidden", "true")
        button.appendChild(layer)
      }

      const rect = button.getBoundingClientRect()
      const x = event.clientX - rect.left
      const ratio = rect.width > 0 ? (x / rect.width) * 100 : 50

      const dot = document.createElement("span")
      dot.className = "hover-trail-dot"
      dot.style.left = `${x}px`
      dot.style.top = `${event.clientY - rect.top}px`
      dot.style.background = `linear-gradient(to right, var(--trail-start) ${ratio}%, var(--trail-end) ${ratio}%)`
      layer.appendChild(dot)
      liveDots++

      window.setTimeout(() => {
        dot.remove()
        liveDots--
      }, DOT_LIFETIME_MS)
    }

    document.addEventListener("pointermove", onMove, { passive: true })
    return () => document.removeEventListener("pointermove", onMove)
  }, [])

  return null
}
