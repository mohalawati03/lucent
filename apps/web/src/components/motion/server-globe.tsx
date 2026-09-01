"use client"

import * as React from "react"
import {
  geoDistance,
  geoGraticule10,
  geoInterpolate,
  geoOrthographic,
  geoPath,
  geoRotation,
  type GeoPermissibleObjects,
} from "d3-geo"

import { useReducedMotionSafe } from "@/lib/use-reduced-motion-safe"

/* Vercel's 20 compute regions — vercel.com/docs/regions (verified). */
const REGIONS: { code: string; lng: number; lat: number }[] = [
  { code: "arn1", lng: 18.06, lat: 59.33 }, // Stockholm
  { code: "bom1", lng: 72.88, lat: 19.08 }, // Mumbai
  { code: "cdg1", lng: 2.55, lat: 49.01 }, // Paris
  { code: "cle1", lng: -81.69, lat: 41.5 }, // Cleveland
  { code: "cpt1", lng: 18.42, lat: -33.92 }, // Cape Town
  { code: "dub1", lng: -6.26, lat: 53.35 }, // Dublin
  { code: "dxb1", lng: 55.27, lat: 25.2 }, // Dubai
  { code: "fra1", lng: 8.68, lat: 50.11 }, // Frankfurt
  { code: "gru1", lng: -46.63, lat: -23.55 }, // São Paulo
  { code: "hkg1", lng: 114.17, lat: 22.32 }, // Hong Kong
  { code: "hnd1", lng: 139.69, lat: 35.68 }, // Tokyo
  { code: "iad1", lng: -77.04, lat: 38.9 }, // Washington, D.C.
  { code: "icn1", lng: 126.98, lat: 37.57 }, // Seoul
  { code: "kix1", lng: 135.5, lat: 34.69 }, // Osaka
  { code: "lhr1", lng: -0.13, lat: 51.51 }, // London
  { code: "pdx1", lng: -122.68, lat: 45.52 }, // Portland
  { code: "sfo1", lng: -122.42, lat: 37.77 }, // San Francisco
  { code: "sin1", lng: 103.82, lat: 1.35 }, // Singapore
  { code: "syd1", lng: 151.21, lat: -33.87 }, // Sydney
  { code: "yul1", lng: -73.57, lat: 45.5 }, // Montréal
]

const SPIN_DEG_PER_S = 4.5
const PULSE_S = 2.4
const REST_TILT = -18
const ARC_LIFT = 0.11

/* hub cycle: every region connects to ALL the others at once, staggered;
   the whole burst holds, fades, and the hub jumps to the next region */
const HUB_STAGGER_WINDOW_S = 0.9
const HUB_DRAW_S = 1.2
const HUB_HOLD_S = 0.8
const HUB_FADE_S = 0.5
const HUB_CYCLE_S = HUB_STAGGER_WINDOW_S + HUB_DRAW_S + HUB_HOLD_S + HUB_FADE_S

/* NOT the page's Lumen. Slate is a steel tone, and drawn as hair-thin dots
   and one travelling line it read as grey — the founder asked for the globe
   to carry a genuinely vibrant blue of its own. --globe-ink exists for
   exactly this one canvas; both themes define it.

   A canvas cannot inherit a CSS variable, so the token is RESOLVED against
   the document rather than spelled here — and it is resolved AGAIN whenever
   the theme changes. It used to be a module-scope const: evaluated once, at
   import, it froze the globe on whichever palette happened to be mounted
   first, so a visitor who toggled to dark kept the light ink (#2e6fbe) and
   --globe-ink's night value (#6ba3e0) never reached the canvas at all. The
   read now lives in the effect, and a MutationObserver on <html>'s class —
   the one thing the theme provider changes — re-reads it in place. Only the
   colour is re-read: the geometry, the fetches and the rAF loop are
   untouched, so a toggle costs one getComputedStyle, not a rebuild.

   The literal below is the fallback for a missing property (and for SSR),
   never the value in normal operation. */
const readInk = () =>
  (typeof window === "undefined"
    ? ""
    : getComputedStyle(document.documentElement)
        .getPropertyValue("--globe-ink")
        .trim()) || "#2e6fbe"

const easeInOut = (t: number) =>
  t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2

/**
 * A slowly turning dotted globe — transparent, drawn entirely in the
 * brand's sapphire. Every Vercel compute region pulses; each region takes
 * a turn as the hub, its connections bursting out to all nineteen others
 * before the hub jumps on. Land geometry and the precomputed halftone
 * dots load only once the globe nears the viewport, so the page itself
 * never waits on it. Drag spins it freely in every direction; the tilt
 * settles back level on release.
 */
export function ServerGlobe({ className }: { className?: string }) {
  const canvasRef = React.useRef<HTMLCanvasElement>(null)
  const reduced = useReducedMotionSafe()

  React.useEffect(() => {
    const canvas = canvasRef.current
    const container = canvas?.parentElement
    if (!canvas || !container) return

    const context = canvas.getContext("2d")
    if (!context) return

    /* the live brand ink — see readInk's note; re-read on every theme flip */
    let ink = readInk()
    const themeWatcher = new MutationObserver(() => {
      const next = readInk()
      if (next === ink) return
      ink = next
      /* a running loop repaints on its own next frame; a reduced-motion
         globe is a still image, so it has to be redrawn by hand */
      if (reduced) render(performance.now())
    })
    themeWatcher.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ["class"],
    })

    const projection = geoOrthographic().clipAngle(90)
    const path = geoPath(projection, context)
    const graticule = geoGraticule10()

    let size = 0
    let radius = 0
    const measure = () => {
      size = Math.min(container.clientWidth, 560)
      /* the sphere leaves headroom for the lifted arcs — they fly up to
         ARC_LIFT above the surface and must never hit the canvas edge */
      radius = (size / 2 - 8) / (1 + ARC_LIFT)
      const dpr = window.devicePixelRatio || 1
      canvas.width = size * dpr
      canvas.height = size * dpr
      canvas.style.width = `${size}px`
      canvas.style.height = `${size}px`
      context.setTransform(dpr, 0, 0, dpr, 0, 0)
      projection.scale(radius).translate([size / 2, size / 2])
    }
    measure()

    let land: GeoPermissibleObjects | null = null
    let dots: [number, number][] = []
    const rotation: [number, number] = [-35, REST_TILT]
    let hubIndex = 6 // the story starts at Dubai
    let spokes: Array<(t: number) => [number, number]> = []
    let hubT = 0
    let dragging = false
    let raf = 0
    let last = 0

    const buildHub = () => {
      const hub = REGIONS[hubIndex]
      spokes = []
      for (let j = 0; j < REGIONS.length; j++) {
        if (j === hubIndex) continue
        spokes.push(geoInterpolate([hub.lng, hub.lat], [REGIONS[j].lng, REGIONS[j].lat]))
      }
    }
    buildHub()

    const pointVisible = (lng: number, lat: number) =>
      geoDistance([lng, lat], [-rotation[0], -rotation[1]]) < Math.PI / 2 - 0.05

    const render = (now: number) => {
      context.clearRect(0, 0, size, size)
      projection.rotate([rotation[0], rotation[1]])
      const cx = size / 2
      const cy = size / 2

      /* the sphere — a whisper of a line, transparent inside */
      context.beginPath()
      context.arc(cx, cy, radius, 0, 2 * Math.PI)
      context.strokeStyle = ink
      context.globalAlpha = 0.16
      context.lineWidth = 1
      context.stroke()

      /* graticule */
      context.beginPath()
      path(graticule)
      context.globalAlpha = 0.08
      context.stroke()

      if (land) {
        context.beginPath()
        path(land)
        context.globalAlpha = 0.32
        context.lineWidth = 1
        context.stroke()
      }

      /* halftone land dots */
      if (dots.length) {
        context.globalAlpha = 0.4
        context.fillStyle = ink
        for (const [lng, lat] of dots) {
          if (!pointVisible(lng, lat)) continue
          const p = projection([lng, lat])
          if (!p) continue
          context.beginPath()
          context.arc(p[0], p[1], 1, 0, 2 * Math.PI)
          context.fill()
        }
      }

      /* region markers — pulsing rings */
      for (let i = 0; i < REGIONS.length; i++) {
        const { lng, lat } = REGIONS[i]
        if (!pointVisible(lng, lat)) continue
        const p = projection([lng, lat])
        if (!p) continue
        const phase = ((now / 1000 + i * 0.4) % PULSE_S) / PULSE_S
        context.beginPath()
        context.arc(p[0], p[1], 2.5 + phase * 9, 0, 2 * Math.PI)
        context.strokeStyle = ink
        context.globalAlpha = 0.45 * (1 - phase)
        context.lineWidth = 1.2
        context.stroke()
        context.beginPath()
        context.arc(p[0], p[1], 2.4, 0, 2 * Math.PI)
        context.fillStyle = ink
        context.globalAlpha = 0.9
        context.fill()
      }

      /* the hub's burst — bowed arcs to every other region at once */
      const fade =
        hubT > HUB_STAGGER_WINDOW_S + HUB_DRAW_S + HUB_HOLD_S
          ? Math.max(
              0,
              1 - (hubT - HUB_STAGGER_WINDOW_S - HUB_DRAW_S - HUB_HOLD_S) / HUB_FADE_S
            )
          : 1
      /* elevated points occlude against the globe's DISC, not the surface
         horizon — so a line to a far region slides behind the limb at the
         edge instead of cutting off in mid-air */
      const rotate = geoRotation([rotation[0], rotation[1], 0])
      const arcPoint = (
        interpolate: (t: number) => [number, number],
        t: number
      ): [number, number] | null => {
        const [lngR, latR] = rotate(interpolate(t))
        const phi = (latR * Math.PI) / 180
        const lambda = (lngR * Math.PI) / 180
        const x = Math.cos(phi) * Math.sin(lambda)
        const y = Math.sin(phi)
        const z = Math.cos(phi) * Math.cos(lambda)
        const k = 1 + ARC_LIFT * Math.sin(Math.PI * t)
        /* hidden only when behind the sphere AND inside its silhouette */
        if (z < 0 && k * Math.hypot(x, y) < 1) return null
        return [cx + radius * k * x, cy - radius * k * y]
      }
      const STEPS = 34
      context.lineWidth = 1.3
      context.lineCap = "round"
      context.strokeStyle = ink
      for (let s = 0; s < spokes.length; s++) {
        const startAt = (s / spokes.length) * HUB_STAGGER_WINDOW_S
        const head = easeInOut(Math.min(Math.max((hubT - startAt) / HUB_DRAW_S, 0), 1))
        if (head <= 0) continue
        context.globalAlpha = 0.5 * fade
        context.beginPath()
        let pen = false
        let headPoint: [number, number] | null = null
        for (let i = 0; i <= STEPS; i++) {
          const t = (i / STEPS) * head
          const p = arcPoint(spokes[s], t)
          if (!p) {
            pen = false
            continue
          }
          if (pen) context.lineTo(p[0], p[1])
          else context.moveTo(p[0], p[1])
          pen = true
          headPoint = p
        }
        context.stroke()
        if (headPoint && head < 1) {
          context.beginPath()
          context.arc(headPoint[0], headPoint[1], 2, 0, 2 * Math.PI)
          context.fillStyle = ink
          context.globalAlpha = 0.9 * fade
          context.fill()
        }
      }

      context.globalAlpha = 1
    }

    const frame = (now: number) => {
      if (!last) last = now
      const dt = Math.min((now - last) / 1000, 0.05)
      last = now
      if (!dragging) {
        rotation[0] += SPIN_DEG_PER_S * dt
        /* ease the tilt back to level once the visitor lets go */
        rotation[1] += (REST_TILT - rotation[1]) * Math.min(1, dt * 2.5)
      }
      hubT += dt
      if (hubT > HUB_CYCLE_S) {
        hubT = 0
        /* the next hub is always one the visitor can SEE — as the globe
           turns, the cast of hubs changes with it */
        for (let step = 1; step <= REGIONS.length; step++) {
          const candidate = (hubIndex + step) % REGIONS.length
          const region = REGIONS[candidate]
          if (pointVisible(region.lng, region.lat)) {
            hubIndex = candidate
            break
          }
        }
        buildHub()
      }
      render(now)
      raf = requestAnimationFrame(frame)
    }

    const start = () => {
      if (raf || reduced) return
      last = 0
      raf = requestAnimationFrame(frame)
    }
    const stop = () => {
      cancelAnimationFrame(raf)
      raf = 0
    }

    /* geometry loads only once the globe approaches the viewport — the
       page never blocks on it; dots are precomputed at build time */
    const controller = new AbortController()
    let loaded = false
    const load = () => {
      if (loaded) return
      loaded = true
      fetch("/data/land-dots.json", { signal: controller.signal })
        .then((response) => response.json())
        .then((data: [number, number][]) => {
          dots = data
          if (reduced) render(performance.now())
        })
        .catch(() => {})
      fetch("/data/land-110m.json", { signal: controller.signal })
        .then((response) => response.json())
        .then((geo: { features: unknown[] }) => {
          land = {
            type: "FeatureCollection",
            features: geo.features,
          } as unknown as GeoPermissibleObjects
          if (reduced) render(performance.now())
        })
        .catch(() => {})
    }

    /* drag to spin — every direction; the tilt eases back level on
       release. Vertical touch still scrolls the page (touch-action). */
    let startX = 0
    let startY = 0
    let startLambda = 0
    let startPhi = 0
    const onPointerDown = (event: PointerEvent) => {
      dragging = true
      startX = event.clientX
      startY = event.clientY
      startLambda = rotation[0]
      startPhi = rotation[1]
      canvas.setPointerCapture(event.pointerId)
    }
    const onPointerMove = (event: PointerEvent) => {
      if (!dragging) return
      rotation[0] = startLambda + (event.clientX - startX) * 0.35
      rotation[1] = Math.max(
        -70,
        Math.min(70, startPhi - (event.clientY - startY) * 0.35)
      )
      if (reduced) render(performance.now())
    }
    const onPointerUp = () => {
      dragging = false
    }
    canvas.addEventListener("pointerdown", onPointerDown)
    canvas.addEventListener("pointermove", onPointerMove)
    canvas.addEventListener("pointerup", onPointerUp)
    canvas.addEventListener("pointercancel", onPointerUp)

    /* approach → load geometry; on screen → spend frames */
    const io = new IntersectionObserver(
      (entries) => {
        const near = entries.some((entry) => entry.isIntersecting)
        if (near) load()
      },
      { rootMargin: "600px" }
    )
    io.observe(canvas)
    const ioPlay = new IntersectionObserver((entries) => {
      if (entries.some((entry) => entry.isIntersecting)) start()
      else stop()
    })
    ioPlay.observe(canvas)

    const ro = new ResizeObserver(() => {
      measure()
      if (reduced) render(performance.now())
    })
    ro.observe(container)

    if (reduced) render(performance.now())

    return () => {
      stop()
      controller.abort()
      io.disconnect()
      ioPlay.disconnect()
      ro.disconnect()
      themeWatcher.disconnect()
      canvas.removeEventListener("pointerdown", onPointerDown)
      canvas.removeEventListener("pointermove", onPointerMove)
      canvas.removeEventListener("pointerup", onPointerUp)
      canvas.removeEventListener("pointercancel", onPointerUp)
    }
  }, [reduced])

  return (
    <div className={className}>
      <canvas
        ref={canvasRef}
        /* max-w-full: measure() pins the canvas to a pixel width, and that
           fixed width would otherwise become a floor under its own container
           — after any resize-down the container could never shrink, leaving
           the page ~130px wider than a phone. Clamped, the canvas yields
           first and the ResizeObserver redraws it at the new size. */
        className="mx-auto block max-w-full cursor-grab active:cursor-grabbing"
        style={{ touchAction: "pan-y" }}
        role="img"
        aria-label="Server regions across the globe"
      />
    </div>
  )
}
