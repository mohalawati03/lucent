"use client"

import * as React from "react"

import { useReducedMotionSafe } from "@/lib/use-reduced-motion-safe"

/** Constant linear speed of the comet along the border, px per second. */
const SPEED = 240
/** The comet's fixed footprint on the border, px — identical on every card. */
const TAIL = 150
const HEAD = 20

/**
 * The border comet — one compact streak with a bright head, identical on
 * every card and every edge. A conic gradient can only place color stops
 * at ANGLES, and a fixed angle does not cover a fixed border length: on a
 * wide card the same arc paints a short streak mid-edge and an enormous
 * one near the corners. So each frame maps the comet's anchor points
 * (toe, mid, head) from border DISTANCE to the exact conic angle for this
 * card's shape and writes them as custom properties; the gradient itself
 * lives in CSS (.comet-paint). rAF-driven (per-frame custom-property
 * writes never stall, unlike registered-property CSS animations), paused
 * while offscreen, parked static under reduced motion, mirrored in RTL.
 */
export function CometRing() {
  const paintRef = React.useRef<HTMLDivElement>(null)
  const reduced = useReducedMotionSafe()

  React.useEffect(() => {
    const paint = paintRef.current
    const ring = paint?.parentElement
    if (!paint || !ring) return

    let width = 0
    let height = 0
    let perimeter = 1
    const measure = () => {
      width = ring.clientWidth
      height = ring.clientHeight
      perimeter = Math.max(1, 2 * (width + height))
    }

    /* border point at distance d, clockwise from top-center */
    const pointAt = (d: number): [number, number] => {
      const cx = width / 2
      if (d <= cx) return [cx + d, 0]
      d -= cx
      if (d <= height) return [width, d]
      d -= height
      if (d <= width) return [width - d, height]
      d -= width
      if (d <= height) return [0, height - d]
      d -= height
      return [d, 0]
    }
    const angleAt = (d: number): number => {
      const [x, y] = pointAt(((d % perimeter) + perimeter) % perimeter)
      const a = (Math.atan2(x - width / 2, height / 2 - y) * 180) / Math.PI
      return (a + 360) % 360
    }

    const rtl = getComputedStyle(ring).direction === "rtl"
    const span = TAIL + HEAD

    /* Park/paint the comet with its head at `frac` of the border lap.
       Anchors are listed in ascending conic order; the RTL gradient runs
       head-first, so its anchors extend clockwise from the head. */
    const paintAt = (frac: number) => {
      const s = frac * perimeter
      const dists = rtl
        ? [s, s + HEAD, s + HEAD + TAIL * 0.45, s + span]
        : [s - span, s - (HEAD + TAIL * 0.45), s - HEAD, s]
      let prev = angleAt(dists[0])
      let acc = 0
      paint.style.setProperty("--comet-from", `${prev.toFixed(2)}deg`)
      for (let i = 1; i < dists.length; i++) {
        const a = angleAt(dists[i])
        acc += (a - prev + 360) % 360
        prev = a
        paint.style.setProperty(`--comet-w${i}`, `${acc.toFixed(2)}deg`)
      }
    }

    measure()
    const parked = rtl ? 0.9 : 0.1

    if (reduced) {
      paintAt(parked)
      const ro = new ResizeObserver(() => {
        measure()
        paintAt(parked)
      })
      ro.observe(ring)
      return () => ro.disconnect()
    }

    let frac = parked
    let raf = 0
    let last = 0
    let running = false
    /* Arabic reads right to left, so the light orbits counter-clockwise */
    const direction = rtl ? -1 : 1

    const frame = (now: number) => {
      if (!last) last = now
      const dt = Math.min((now - last) / 1000, 0.05)
      last = now
      frac = (frac + (direction * SPEED * dt) / perimeter + 1) % 1
      paintAt(frac)
      raf = requestAnimationFrame(frame)
    }
    const start = () => {
      if (running) return
      running = true
      last = 0
      raf = requestAnimationFrame(frame)
    }
    const stop = () => {
      if (!running) return
      running = false
      cancelAnimationFrame(raf)
    }

    /* only burn frames while the card is actually on screen */
    let held = false
    const io = new IntersectionObserver((entries) => {
      if (entries.some((entry) => entry.isIntersecting) && !held) start()
      else stop()
    })
    io.observe(ring)

    const ro = new ResizeObserver(() => {
      measure()
      paintAt(frac)
    })
    ro.observe(ring)

    /* deterministic hooks for visual testing: park at a lap fraction */
    const onPark = (event: Event) => {
      held = true
      stop()
      frac = (event as CustomEvent<number>).detail ?? 0
      paintAt(frac)
    }
    const onResume = () => {
      held = false
      start()
    }
    ring.addEventListener("lucent:comet-park", onPark)
    ring.addEventListener("lucent:comet-resume", onResume)

    return () => {
      stop()
      io.disconnect()
      ro.disconnect()
      ring.removeEventListener("lucent:comet-park", onPark)
      ring.removeEventListener("lucent:comet-resume", onResume)
    }
  }, [reduced])

  return (
    <div aria-hidden="true" className="comet-ring">
      <div ref={paintRef} className="comet-paint" />
    </div>
  )
}
