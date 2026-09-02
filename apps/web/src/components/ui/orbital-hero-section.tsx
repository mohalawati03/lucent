"use client"

import * as React from "react"
import { useEffect, useRef } from "react"

/* -------------------------------------------------------------------------- */
/*  What this draws                                                           */
/*                                                                            */
/*  The Sun does not sit still. Relative to the stars around it, it moves at  */
/*  19.4 km/s toward the solar apex in Hercules. The planets keep running     */
/*  their Kepler ellipses around it, so the path each planet actually cuts    */
/*  through space is an ellipse plus a straight drift: a helix.               */
/*                                                                            */
/*  The camera travels with the Sun. That is why the Sun stays put, the       */
/*  background stars slide past with real depth parallax, and every planet    */
/*  leaves a spiral behind it as it chases the Sun.                           */
/*                                                                            */
/*  ADAPTED FOR LUCENT from the reference the founder supplied: the ground    */
/*  is the site's night navy rather than pure black (a `background` prop),    */
/*  and the planets wear the brand family — Sky, the pale night Lumen, Dusty  */
/*  and the warm Cloud — instead of NASA's colours. Everything else,          */
/*  including the honest Kepler maths, is the reference's.                    */
/* -------------------------------------------------------------------------- */

export type Planet = {
  name: string
  /** Semi-major axis, in astronomical units. */
  a: number
  /** Eccentricity. */
  e: number
  /** Inclination to the ecliptic, in degrees. */
  i: number
  /** Longitude of the ascending node, in degrees. */
  node: number
  /** Argument of perihelion, in degrees. */
  peri: number
  /** Mean anomaly at the J2000 epoch, in degrees. */
  M0: number
  color: string
  /** Dot radius in px. Not to scale — nothing would be visible if it were. */
  size: number
  /** Per-planet brightness multiplier. */
  glow?: number
}

export interface OrbitalHeroSectionProps
  extends React.HTMLAttributes<HTMLDivElement> {
  /** Bodies to run. Defaults to Mercury through Saturn with J2000 elements. */
  planets?: Planet[]
  /** Seconds of wall clock per Earth year. */
  yearSeconds?: number
  /** How much past track each planet keeps, in Earth years. */
  trailYears?: number
  /**
   * Radial squeeze, applied to the drawing only: a planet at r AU is drawn at
   * r^compress. Around 0.42 the orbits spread out evenly across the frame.
   */
  compress?: number
  /** Cap on how many turns of wake a fast planet keeps, so it stays readable. */
  maxTurns?: number
  /** Fans the orbit planes apart, 0 to 1. */
  planeSpread?: number
  /** Stretches the orbits, 0 to 1. */
  eccentricity?: number
  /** Swings every orbit square to the Sun's course, 0 to 1 — parallel coils. */
  alignToCourse?: number
  /** The Sun's speed through the star field, in drawn units per year. */
  driftSpeed?: number
  /** Direction of travel: ecliptic lon/lat of the solar apex, in degrees. */
  apex?: [number, number]
  /** Half-width of the view, in AU. */
  viewRadius?: number
  /** Camera pitch in degrees. */
  tilt?: number
  /** Camera yaw in degrees. */
  spin?: number
  /** Camera roll in degrees — which way the helix runs across the screen. */
  roll?: number
  /** How far ahead of centre the Sun sits, as a fraction of the short side. */
  lead?: number
  /** Where the Sun sits in the frame, as fractions of width and height. */
  focus?: [number, number]
  /** Darkens one edge so copy can sit there. */
  scrim?: "none" | "left" | "right" | "top" | "bottom"
  /** How dark the veil gets at its edge, 0 to 1. */
  scrimStrength?: number
  /** Number of background stars. */
  starCount?: number
  /** Overall bloom strength, 0 to 2. */
  glow?: number
  /** Add a faint closed ellipse behind each planet. */
  showOrbits?: boolean
  /** Draw the Sun's own straight track through space. */
  showSunTrack?: boolean
  /** Let the pointer nudge the camera. */
  interactive?: boolean
  /** Freeze on the current frame. */
  paused?: boolean
  sunColor?: string
  /** The ground the scene is painted on. Lucent's night navy by default. */
  background?: string
  /** Take the pointer from the whole window — for a backdrop whose own host
      sits behind the page and can never be hovered. */
  pointerWindow?: boolean
  /** Ceiling on devicePixelRatio. The scene is soft glows and hair-thin
      wakes — at 1x it is indistinguishable and costs a quarter of the
      fragments. A big background instance should pass 1. */
  maxDpr?: number
  children?: React.ReactNode
}

/* -------------------------------------------------------------------------- */
/*  Real orbital elements, J2000 — colours re-drawn onto the brand family     */
/* -------------------------------------------------------------------------- */

export const SOLAR_SYSTEM: Planet[] = [
  { name: "Mercury", a: 0.3871, e: 0.20563, i: 7.005, node: 48.331, peri: 29.125, M0: 174.796, color: "#f2ede7", size: 2.2 },
  { name: "Venus", a: 0.72333, e: 0.00677, i: 3.395, node: 76.68, peri: 54.853, M0: 50.115, color: "#d8e6f0", size: 3.4 },
  { name: "Earth", a: 1.0, e: 0.01671, i: 0.0, node: 348.739, peri: 114.208, M0: 357.517, color: "#9fbdd8", size: 3.8, glow: 1.1 },
  { name: "Mars", a: 1.52371, e: 0.09339, i: 1.85, node: 49.558, peri: 286.483, M0: 19.373, color: "#c8d9e6", size: 2.9 },
  { name: "Jupiter", a: 5.2029, e: 0.04839, i: 1.303, node: 100.464, peri: 273.867, M0: 20.02, color: "#7fa3c4", size: 5.4 },
  { name: "Saturn", a: 9.537, e: 0.05386, i: 2.485, node: 113.665, peri: 339.392, M0: 317.02, color: "#a8c0ce", size: 4.8 },
  { name: "Uranus", a: 19.1913, e: 0.04726, i: 0.773, node: 74.006, peri: 98.999, M0: 142.238, color: "#cfe0ec", size: 4.2 },
  { name: "Neptune", a: 30.069, e: 0.00859, i: 1.77, node: 131.784, peri: 276.336, M0: 256.228, color: "#6f93b8", size: 4.4 },
]

/** Just the four rocky ones, for a tighter frame. */
export const INNER_PLANETS: Planet[] = SOLAR_SYSTEM.slice(0, 4)

/** Extra tilt/swing per orbit at planeSpread = 1. Fixed, so SSR = client. */
const PLANE_FAN: Array<[number, number]> = [
  [58, 35], [27, 145], [71, 250], [40, 80],
  [84, 190], [33, 310], [62, 120], [15, 20],
]

/** Eccentricity each orbit is pulled toward at eccentricity = 1. */
const ECC_FAN = [0.52, 0.34, 0.63, 0.44, 0.3, 0.58, 0.4, 0.68]

/* -------------------------------------------------------------------------- */
/*  Maths                                                                     */
/* -------------------------------------------------------------------------- */

const TAU = Math.PI * 2
const RAD = Math.PI / 180

/** Kepler's equation M = E − e·sin E, solved by Newton's method. */
function eccentricAnomaly(M: number, e: number): number {
  let m = M % TAU
  if (m < 0) m += TAU
  let E = m + e * Math.sin(m) * (1 + e * Math.cos(m))
  for (let k = 0; k < 8; k++) {
    const step = (E - e * Math.sin(E) - m) / (1 - e * Math.cos(E))
    E -= step
    if (Math.abs(step) < 1e-10) break
  }
  return E
}

function parseRGB(color: string): [number, number, number] {
  const c = color.trim()
  if (c[0] === "#") {
    const hex = c.slice(1)
    const full =
      hex.length === 3 ? hex[0] + hex[0] + hex[1] + hex[1] + hex[2] + hex[2] : hex.slice(0, 6)
    const n = parseInt(full, 16)
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255]
  }
  const m = c.match(/(\d+(?:\.\d+)?)/g)
  if (m && m.length >= 3) return [+m[0], +m[1], +m[2]]
  return [255, 255, 255]
}

function mulberry32(seed: number) {
  let t = seed >>> 0
  return () => {
    t += 0x6d2b79f5
    let x = t
    x = Math.imul(x ^ (x >>> 15), x | 1)
    x ^= x + Math.imul(x ^ (x >>> 7), x | 61)
    return ((x ^ (x >>> 14)) >>> 0) / 4294967296
  }
}

/* -------------------------------------------------------------------------- */
/*  Component                                                                 */
/* -------------------------------------------------------------------------- */

/**
 * The focus a given canvas width should actually use.
 *
 * Below the sm breakpoint the footer's closing stack — a CTA, three stacked
 * link groups, a legal line — claims a far larger share of the band than the
 * compact row a desktop sheet gets, so the configured centre lands inside the
 * words. It does NOT need to move up: the stack is left-aligned (right-aligned
 * in Arabic) and leaves a clear column beside it, so the system moves to the
 * side the text is NOT on and DROPS into the stack's own band (+0.11), so it
 * sits level with the FIRST link group (Product/Pricing) rather than low against
 * the legal lines (founder). Logical, not physical: the reading direction
 * decides which side is free, so Arabic gets the mirror for free.
 */
const focusFor = (
  focus: readonly [number, number],
  width: number,
  rtl: boolean
): [number, number] =>
  width < 640 ? [rtl ? 0.24 : 0.76, focus[1] + 0.11] : [focus[0], focus[1]]

/** The document's own reading direction, read at layout time. */
const isRtlDoc = () =>
  typeof document !== "undefined" &&
  (document.documentElement.dir === "rtl" ||
    getComputedStyle(document.documentElement).direction === "rtl")

export function OrbitalHeroSection({
  planets = SOLAR_SYSTEM,
  yearSeconds = 16,
  trailYears = 2.6,
  compress = 0.42,
  maxTurns = 3,
  planeSpread = 1,
  eccentricity = 0.25,
  alignToCourse = 1,
  driftSpeed = 1.5,
  apex = [272, 53],
  viewRadius = 3.4,
  tilt = 45,
  spin = 252,
  roll = 13.5,
  lead = 0.12,
  focus = [0.5, 0.5],
  scrim = "none",
  scrimStrength = 0.88,
  starCount = 1500,
  glow = 1,
  showOrbits = false,
  showSunTrack = true,
  interactive = true,
  paused = false,
  sunColor = "#f7f3ea",
  background = "#0f1a2b",
  pointerWindow = false,
  maxDpr = 2,
  className = "",
  children,
  ...rest
}: OrbitalHeroSectionProps) {
  const hostRef = useRef<HTMLDivElement | null>(null)
  const canvasRef = useRef<HTMLCanvasElement | null>(null)

  const props = useRef({
    planets, yearSeconds, trailYears, compress, maxTurns, planeSpread, eccentricity, alignToCourse, driftSpeed, apex,
    viewRadius, tilt, spin, roll, lead, focus, scrim, scrimStrength, starCount, glow, showOrbits, showSunTrack,
    interactive, paused, sunColor, background, pointerWindow, maxDpr,
  })
  /* synced in an effect rather than during render — the render loop reads
     props.current on its own rAF clock, so an after-render sync is exactly as
     fresh, and writing a ref mid-render is what the hooks lint forbids */
  useEffect(() => {
    props.current = {
      planets, yearSeconds, trailYears, compress, maxTurns, planeSpread, eccentricity, alignToCourse, driftSpeed, apex,
      viewRadius, tilt, spin, roll, lead, focus, scrim, scrimStrength, starCount, glow, showOrbits, showSunTrack,
      interactive, paused, sunColor, background, pointerWindow, maxDpr,
    }
  })

  useEffect(() => {
    const host = hostRef.current
    const canvas = canvasRef.current
    if (!host || !canvas) return
    const ctx = canvas.getContext("2d", { alpha: false })
    if (!ctx) return

    const reduced =
      typeof window.matchMedia === "function" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches

    let width = 0
    let height = 0
    let dpr = 1
    /** Simulation clock, in Earth years since J2000. */
    let years = reduced ? 1.7 : 0
    /** Twinkle clock, in wall seconds — the stars breathe on real time, not
        on the year clock, so their rhythm survives any yearSeconds tuning.
        Stays 0 under reduced motion: the single still frame then shows each
        star at its own fixed phase — a static, non-uniform sky. */
    let twinkleT = 0
    let lastFrame = 0
    let running = true
    let visible = true
    let raf = 0

    /* --- camera ----------------------------------------------------------- */
    let pxPerAU = 1
    let cx = 0
    let cy = 0
    let camDist = 1
    const RIGHT = { x: 1, y: 0, z: 0 }
    const UP = { x: 0, y: 1, z: 0 }
    const FWD = { x: 0, y: 0, z: 1 }

    function setCamera(yawDeg: number, pitchDeg: number, rollDeg: number) {
      const A = yawDeg * RAD
      const B = pitchDeg * RAD
      const ca = Math.cos(A), sa = Math.sin(A)
      const cb = Math.cos(B), sb = Math.sin(B)
      const rx = ca, ry = sa, rz = 0
      const ux = -sa * cb, uy = ca * cb, uz = sb
      FWD.x = sa * sb; FWD.y = -ca * sb; FWD.z = cb
      const C = rollDeg * RAD
      const cr = Math.cos(C), sr = Math.sin(C)
      RIGHT.x = rx * cr + ux * sr
      RIGHT.y = ry * cr + uy * sr
      RIGHT.z = rz * cr + uz * sr
      UP.x = -rx * sr + ux * cr
      UP.y = -ry * sr + uy * cr
      UP.z = -rz * sr + uz * cr
    }

    const P = { x: 0, y: 0, depth: 0, s: 0, ok: false }

    /** World offset from the Sun → screen. */
    function project(dx: number, dy: number, dz: number) {
      const vx = dx * RIGHT.x + dy * RIGHT.y + dz * RIGHT.z
      const vy = dx * UP.x + dy * UP.y + dz * UP.z
      const vz = dx * FWD.x + dy * FWD.y + dz * FWD.z
      const depth = camDist - vz
      if (depth < 0.6) {
        P.ok = false
        return
      }
      const s = camDist / depth
      P.x = cx + vx * pxPerAU * s
      P.y = cy - vy * pxPerAU * s
      P.depth = depth
      P.s = s
      P.ok = true
    }

    /* --- the Sun's own velocity ------------------------------------------- */
    const DIR = { x: 0, y: 0, z: 0 }
    function setApex(lonDeg: number, latDeg: number) {
      const l = lonDeg * RAD
      const b = latDeg * RAD
      DIR.x = Math.cos(b) * Math.cos(l)
      DIR.y = Math.cos(b) * Math.sin(l)
      DIR.z = Math.sin(b)
    }

    /* --- heliocentric position from orbital elements ---------------------- */
    type Elements = {
      p: Planet
      rgb: [number, number, number]
      e: number
      aDraw: number
      period: number
      n: number
      cw: number; sw: number; ci: number; si: number; cn: number; sn: number
      M0: number
      swing: number[] | null
    }

    function elementsOf(
      p: Planet, index: number, gamma: number, spread: number, ecc: number, align: number
    ): Elements {
      const aDraw = Math.pow(p.a, gamma)
      const period = Math.pow(aDraw, 1.5)
      const fan = PLANE_FAN[index % PLANE_FAN.length]
      const inc = (p.i + spread * fan[0]) * RAD
      const node = (p.node + spread * fan[1]) * RAD
      const target = ECC_FAN[index % ECC_FAN.length]
      const ci = Math.cos(inc), si = Math.sin(inc)
      const cn = Math.cos(node), sn = Math.sin(node)
      return {
        p,
        rgb: parseRGB(p.color),
        e: Math.min(0.85, p.e + ecc * (target - p.e)),
        aDraw,
        period,
        n: TAU / period,
        cw: Math.cos(p.peri * RAD), sw: Math.sin(p.peri * RAD),
        ci, si, cn, sn,
        M0: p.M0 * RAD,
        swing: align > 0 ? swingToCourse(si * sn, -si * cn, ci, align) : null,
      }
    }

    /** Rodrigues rotation that swings an orbit plane toward the course. */
    function swingToCourse(
      nx: number, ny: number, nz: number, align: number
    ): number[] | null {
      const s = nx * DIR.x + ny * DIR.y + nz * DIR.z >= 0 ? 1 : -1
      let tx = nx + align * (s * DIR.x - nx)
      let ty = ny + align * (s * DIR.y - ny)
      let tz = nz + align * (s * DIR.z - nz)
      const tl = Math.hypot(tx, ty, tz)
      if (tl < 1e-9) return null
      tx /= tl; ty /= tl; tz /= tl
      let ax = ny * tz - nz * ty
      let ay = nz * tx - nx * tz
      let az = nx * ty - ny * tx
      const al = Math.hypot(ax, ay, az)
      if (al < 1e-9) return null
      ax /= al; ay /= al; az /= al
      const c = Math.max(-1, Math.min(1, nx * tx + ny * ty + nz * tz))
      const sA = al > 1 ? 1 : al
      const k = 1 - c
      return [
        c + ax * ax * k, ax * ay * k - az * sA, ax * az * k + ay * sA,
        ay * ax * k + az * sA, c + ay * ay * k, ay * az * k - ax * sA,
        az * ax * k - ay * sA, az * ay * k + ax * sA, c + az * az * k,
      ]
    }

    const R3 = { x: 0, y: 0, z: 0 }
    /** Heliocentric position at mean anomaly M, already squeezed. Writes R3. */
    function helio(el: Elements, M: number, gamma: number) {
      const e = el.e
      const E = eccentricAnomaly(M, e)
      const xo = el.p.a * (Math.cos(E) - e)
      const yo = el.p.a * Math.sqrt(1 - e * e) * Math.sin(E)
      const x1 = xo * el.cw - yo * el.sw
      const y1 = xo * el.sw + yo * el.cw
      const y2 = y1 * el.ci
      const z2 = y1 * el.si
      let x = x1 * el.cn - y2 * el.sn
      let y = x1 * el.sn + y2 * el.cn
      let z = z2
      const S = el.swing
      if (S) {
        const rx = S[0] * x + S[1] * y + S[2] * z
        const ry = S[3] * x + S[4] * y + S[5] * z
        const rz = S[6] * x + S[7] * y + S[8] * z
        x = rx; y = ry; z = rz
      }
      if (gamma !== 1) {
        const r = Math.sqrt(x * x + y * y + z * z)
        if (r > 1e-9) {
          const s = Math.pow(r, gamma - 1)
          x *= s; y *= s; z *= s
        }
      }
      R3.x = x; R3.y = y; R3.z = z
    }

    let elems: Elements[] = []
    let elemsKey = ""
    function syncElements() {
      const C = props.current
      const key =
        C.compress + "/" + C.planeSpread + "/" + C.eccentricity + "/" +
        C.alignToCourse + "/" + C.apex[0] + "," + C.apex[1] + "/" +
        C.planets.map((p) => p.name + p.a + p.e + p.color).join("|")
      if (key === elemsKey) return
      elemsKey = key
      elems = C.planets.map((p, idx) => elementsOf(p, idx, C.compress, C.planeSpread, C.eccentricity, C.alignToCourse))
    }

    /* --- background stars ------------------------------------------------- */
    let D_NEAR = 60
    let D_FAR = 1400
    const EMPTY = new Float64Array(0)
    let sx = EMPTY, sy = EMPTY, sz = EMPTY, sMag = EMPTY, sPhase = EMPTY
    /* per-star twinkle: own angular speed and own depth of breath */
    let sFreq = EMPTY, sDepth = EMPTY
    let sTint = new Uint8Array(0)
    let starN = 0
    let rand = mulberry32(0xc0ffee)

    function seedStar(k: number, depth?: number, edge?: 0 | 1 | 2 | 3) {
      const d =
        depth ?? D_NEAR * Math.pow(D_FAR / D_NEAR, Math.pow(rand(), 0.55))
      /* Seeded in SCREEN space, then run backwards through the projection.
         The old box was centred on the camera axis (cx) — which the footer
         pushes to 72% of the width — so the field never reached the left
         ~14% of the frame, and every edge respawn landed exactly ON the
         box's boundary there: the founder's "single vertical line" of
         stars. Working from the frame's own edges covers the full width
         for ANY focus, and parks the respawn lines 8% beyond the canvas,
         out of sight (the draw loop culls at 12%, so nothing respawns
         already dead). */
      const ovX = width * 0.08
      const ovY = height * 0.08
      let px: number, py: number
      if (edge === 0) { px = -ovX; py = -ovY + rand() * (height + ovY * 2) }
      else if (edge === 1) { px = width + ovX; py = -ovY + rand() * (height + ovY * 2) }
      else if (edge === 2) { px = -ovX + rand() * (width + ovX * 2); py = -ovY }
      else if (edge === 3) { px = -ovX + rand() * (width + ovX * 2); py = height + ovY }
      else { px = -ovX + rand() * (width + ovX * 2); py = -ovY + rand() * (height + ovY * 2) }
      const ox = px - cx
      const oy = py - cy
      const scale = d / (camDist * pxPerAU)
      const vx = ox * scale
      const vy = -oy * scale
      const vz = camDist - d
      const wx = vx * RIGHT.x + vy * UP.x + vz * FWD.x + DIR.x * dist
      const wy = vx * RIGHT.y + vy * UP.y + vz * FWD.y + DIR.y * dist
      const wz = vx * RIGHT.z + vy * UP.z + vz * FWD.z + DIR.z * dist
      sx[k] = wx; sy[k] = wy; sz[k] = wz
      sMag[k] = Math.pow(rand(), 2.4)
      sPhase[k] = rand() * TAU
      /* TWINKLING, round 6 — the founder, caps: "~90% OF THEM, AND IN
         DIFFERENT TIME". Round 5's 1-in-4 blinkers left three quarters of
         the sky merely shimmering, so it still read as static. Now NINE in
         ten stars (breathe > 0.1) are blinkers (sDepth = 1 is the marker)
         running the full disappear/reappear cycle, and each one on its OWN
         clock: sFreq holds 2π/P with the period P = 2 + rand()·4 drawn
         uniformly from 2–6s, and sPhase = rand()·2π scatters the starting
         point of every cycle, so no two stars breathe in step. The draw
         loop shapes the wave so every blinker hits EXACTLY alpha 0 once
         per cycle and OVERSHOOTS its resting brightness at the crest —
         shine, de-shine, gone, back. Blinkers also get a brightness floor
         (mag mapped to 0.4–1): a blink on an invisible star is no blink
         at all. The remaining ~10% (sDepth = 0) are the steady anchors —
         no cycle at all — so the constellations keep a fixed spine while
         the sky lives around them. */
      const breathe = rand()
      if (breathe > 0.1) {
        sDepth[k] = 1
        sFreq[k] = TAU / (2 + rand() * 4)
        sMag[k] = 0.4 + sMag[k] * 0.6
      } else {
        sFreq[k] = 0
        sDepth[k] = 0
      }
      const t = rand()
      sTint[k] = t > 0.9 ? 1 : t < 0.08 ? 2 : 0
    }

    /** Distance the Sun has travelled, in AU. */
    let dist = 0

    function buildStars() {
      starN = Math.max(
        60,
        Math.round(props.current.starCount * Math.min(2, (width * height) / (1440 * 900)))
      )
      sx = new Float64Array(starN)
      sy = new Float64Array(starN)
      sz = new Float64Array(starN)
      sMag = new Float64Array(starN)
      sPhase = new Float64Array(starN)
      sFreq = new Float64Array(starN)
      sDepth = new Float64Array(starN)
      sTint = new Uint8Array(starN)
      rand = mulberry32(0xc0ffee)
      for (let k = 0; k < starN; k++) seedStar(k)
    }

    /* --- sprites ---------------------------------------------------------- */
    const glowCache = new Map<string, HTMLCanvasElement>()
    function glowSprite(color: string): HTMLCanvasElement {
      const hit = glowCache.get(color)
      if (hit) return hit
      const R = 64
      const c = document.createElement("canvas")
      c.width = c.height = R * 2
      const g2 = c.getContext("2d")!
      const [r, g, b] = parseRGB(color)
      const grad = g2.createRadialGradient(R, R, 0, R, R, R)
      grad.addColorStop(0, "rgba(255,255,255,1)")
      grad.addColorStop(0.15, `rgba(${r},${g},${b},0.95)`)
      grad.addColorStop(0.36, `rgba(${r},${g},${b},0.26)`)
      grad.addColorStop(0.66, `rgba(${r},${g},${b},0.05)`)
      grad.addColorStop(1, `rgba(${r},${g},${b},0)`)
      g2.fillStyle = grad
      g2.fillRect(0, 0, R * 2, R * 2)
      glowCache.set(color, c)
      return c
    }

    /* --- sizing ----------------------------------------------------------- */
    function resize() {
      const rect = host!.getBoundingClientRect()
      const w = Math.max(1, rect.width)
      const h = Math.max(1, rect.height)
      dpr = Math.min(window.devicePixelRatio || 1, props.current.maxDpr)
      if (w === width && h === height) return
      width = w
      height = h
      /* dpr is granted from a PIXEL budget, not taken from the device: a
         footer canvas of 290svh at a phone’s dpr3 would be ~9M fragments
         a frame, which is the lag the old maxDpr=1 cap was bought to stop
         - but that cap is also why the founder’s phone saw a smeared
         star ("shadowich light") where the laptop saw a crisp one: the 1x
         canvas was stretched threefold. ~6M device pixels is what the
         laptop footer already spends at 1x, so granting sharpness until
         that line keeps every device at a cost the design has already
         proven it can afford. A phone lands at 2x and matches the laptop
         star; the laptop itself computes to 1x and changes not at all. */
      const budgetDpr = Math.sqrt(6_000_000 / Math.max(1, w * h))
      dpr = Math.max(1, Math.min(dpr, budgetDpr))
      canvas!.width = Math.round(w * dpr)
      canvas!.height = Math.round(h * dpr)
      ctx!.setTransform(dpr, 0, 0, dpr, 0, 0)
      layout()
      buildStars()
    }

    function layout() {
      const C = props.current
      pxPerAU = (Math.min(width, height) * 0.5) / C.viewRadius
      camDist = C.viewRadius * 3.1
      D_NEAR = camDist * 5
      D_FAR = camDist * 120
      /* seedStar measures from the camera centre in screen space, and
         buildStars runs from resize() before the first render has set that
         centre — give cx/cy their focus value here so the first seeding is
         never measured from (0,0); render() re-derives them (plus the lead
         push) every frame */
      const f = focusFor(C.focus, width, isRtlDoc())
      cx = width * f[0]
      cy = height * f[1]
      setApex(C.apex[0], C.apex[1])
      setCamera(C.spin, C.tilt, C.roll)
    }

    /* --- pointer ---------------------------------------------------------- */
    let pointerX = 0, pointerY = 0, camX = 0, camY = 0
    function onPointer(ev: PointerEvent) {
      if (!props.current.interactive) return
      if (props.current.pointerWindow) {
        pointerX = (ev.clientX / window.innerWidth - 0.5) * 2
        pointerY = (ev.clientY / window.innerHeight - 0.5) * 2
        return
      }
      const rect = host!.getBoundingClientRect()
      pointerX = ((ev.clientX - rect.left) / rect.width - 0.5) * 2
      pointerY = ((ev.clientY - rect.top) / rect.height - 0.5) * 2
    }
    function onLeave() { pointerX = 0; pointerY = 0 }

    /* --- the star at the centre ------------------------------------------ */
    function drawSun(k: number, t: number) {
      const [r, g, b] = parseRGB(props.current.sunColor)
      const pulse = 1 + Math.sin(t * 2.1) * 0.02
      const R = Math.max(5, Math.min(width, height) * 0.013) * pulse

      const haze = ctx!.createRadialGradient(cx, cy, 0, cx, cy, R * 14)
      haze.addColorStop(0, `rgba(${r},${g},${b},${0.05 * k})`)
      haze.addColorStop(0.4, `rgba(200,217,230,${0.014 * k})`)
      haze.addColorStop(1, "rgba(159,189,216,0)")
      ctx!.fillStyle = haze
      ctx!.beginPath()
      ctx!.arc(cx, cy, R * 14, 0, TAU)
      ctx!.fill()

      const outer = ctx!.createRadialGradient(cx, cy, 0, cx, cy, R * 4.6)
      outer.addColorStop(0, `rgba(${r},${g},${b},${0.34 * k})`)
      outer.addColorStop(0.3, `rgba(230,238,246,${0.1 * k})`)
      outer.addColorStop(0.62, `rgba(200,217,230,${0.025 * k})`)
      outer.addColorStop(1, "rgba(168,192,206,0)")
      ctx!.fillStyle = outer
      ctx!.beginPath()
      ctx!.arc(cx, cy, R * 4.6, 0, TAU)
      ctx!.fill()

      const bloom = ctx!.createRadialGradient(cx, cy, 0, cx, cy, R * 2.3)
      bloom.addColorStop(0, `rgba(255,255,255,${k})`)
      bloom.addColorStop(0.42, `rgba(250,248,242,${0.7 * k})`)
      bloom.addColorStop(0.72, `rgba(${r},${g},${b},${0.22 * k})`)
      bloom.addColorStop(1, "rgba(200,217,230,0)")
      ctx!.fillStyle = bloom
      ctx!.beginPath()
      ctx!.arc(cx, cy, R * 2.3, 0, TAU)
      ctx!.fill()

      ctx!.fillStyle = "rgba(255,255,255,1)"
      ctx!.beginPath()
      ctx!.arc(cx, cy, R, 0, TAU)
      ctx!.fill()
    }

    /* --- one frame -------------------------------------------------------- */

    function render(t: number) {
      const C = props.current
      const k = C.glow
      layout()
      syncElements()

      camX += (pointerX - camX) * 0.04
      camY += (pointerY - camY) * 0.04
      /* window-driven pointers get a broader swing: the reader is steering a
         whole sky from a whole page, and ±7° reads as nothing at that scale */
      setCamera(
        C.spin + camX * (C.pointerWindow ? 14 : 7),
        C.tilt + camY * (C.pointerWindow ? 9 : 5),
        C.roll
      )

      dist = C.driftSpeed * t

      const rf = focusFor(C.focus, width, isRtlDoc())
      cx = width * rf[0]
      cy = height * rf[1]
      project(DIR.x, DIR.y, DIR.z)
      if (P.ok) {
        const dxs = P.x - cx
        const dys = P.y - cy
        const len = Math.hypot(dxs, dys) || 1
        const push = Math.min(width, height) * C.lead
        cx += (dxs / len) * push
        cy += (dys / len) * push
      }

      ctx!.globalCompositeOperation = "source-over"
      ctx!.fillStyle = C.background
      ctx!.fillRect(0, 0, width, height)
      ctx!.globalCompositeOperation = "lighter"

      /* stars ------------------------------------------------------------- */
      const dRef = D_NEAR * 3.3
      const left = -width * 0.12
      const right = width * 1.12
      const top = -height * 0.12
      const bottom = height * 1.12
      for (let s = 0; s < starN; s++) {
        project(sx[s] - DIR.x * dist, sy[s] - DIR.y * dist, sz[s] - DIR.z * dist)
        if (!P.ok || P.depth > D_FAR * 1.25) {
          seedStar(s)
          continue
        }
        if (P.x < left || P.x > right || P.y < top || P.y > bottom) {
          seedStar(
            s,
            undefined,
            P.x < left ? 1 : P.x > right ? 0 : P.y < top ? 3 : 2
          )
          continue
        }
        if (P.depth < D_NEAR * 0.75) continue

        const near = Math.min(1, (P.depth - D_NEAR * 0.75) / (D_NEAR * 0.6))
        const far = 1 - Math.max(0, (P.depth - D_FAR * 0.78) / (D_FAR * 0.32))
        let a = (0.2 + sMag[s] * 1.05) * Math.pow(dRef / P.depth, 0.8) * near * far
        if (a <= 0.012) continue
        /* the twinkle (seeded in seedStar). BLINKERS (sDepth = 1, ~90% of
           the field) take w = 0.5 + 0.5·sin(2πt/P + φ) with P ∈ 2–6s and
           φ ∈ [0, 2π) BOTH drawn per star, pushed through smoothstep
           w²(3−2w) so the star DWELLS at the dark end instead of grazing
           it, then scaled 1.45x: whenever sin(·) = −1 — once every P
           seconds, at a different moment for every star — w = 0, so
           alpha = base · 0 · 1.45 = EXACTLY 0, and it stays under the
           0.012 cull for ~15–20% of every cycle: whole runs of frames
           with the star truly absent. At the crest it overshoots its
           resting brightness by 45% and settles back — shine, de-shine,
           gone, return. ANCHORS (sDepth = 0, ~10%) fall through to
           a·(1 − 0·w) = a: perfectly steady. */
        const w = 0.5 + 0.5 * Math.sin(twinkleT * sFreq[s] + sPhase[s])
        if (sDepth[s] === 1) {
          a *= w * w * (3 - 2 * w) * 1.45
        } else {
          a *= 1 - sDepth[s] * w
        }
        /* a blinker at its trough must not burn a fill call on alpha 0 */
        if (a <= 0.012) continue
        const col = sTint[s] === 1 ? "175,205,255" : sTint[s] === 2 ? "242,237,231" : "255,255,255"
        /* a deliberately wide size range: sMag's pow(2.4) skew keeps most
           stars pin-small, so the steeper multiplier and higher cap only
           swell the brightest few — a sky with some stars bigger than
           others, per the founder */
        const size = Math.min(3.8, 0.6 + sMag[s] * 2.7 * Math.pow(dRef / P.depth, 0.5))
        ctx!.fillStyle = `rgba(${col},${Math.min(1, a).toFixed(3)})`
        if (size < 1.05) {
          ctx!.fillRect(P.x, P.y, size, size)
        } else {
          ctx!.beginPath()
          ctx!.arc(P.x, P.y, size * 0.5, 0, TAU)
          ctx!.fill()
        }
      }

      /* the Sun's own track through space ---------------------------------- */
      if (C.showSunTrack) {
        const back = C.driftSpeed * C.trailYears * 1.1
        project(0, 0, 0)
        const hx = P.x, hy = P.y
        project(-DIR.x * back, -DIR.y * back, -DIR.z * back)
        if (P.ok) {
          const grad = ctx!.createLinearGradient(hx, hy, P.x, P.y)
          grad.addColorStop(0, `rgba(247,243,234,${k})`)
          grad.addColorStop(0.45, `rgba(200,217,230,${0.55 * k})`)
          grad.addColorStop(1, "rgba(159,189,216,0)")
          const trackScale = Math.min(1, width / 1440)
          ctx!.strokeStyle = grad
          ctx!.lineCap = "round"
          ctx!.beginPath()
          ctx!.moveTo(hx, hy)
          ctx!.lineTo(P.x, P.y)
          ctx!.lineWidth = 11 * trackScale
          ctx!.globalAlpha = 0.16
          ctx!.stroke()
          ctx!.lineWidth = 4 * trackScale
          ctx!.globalAlpha = 0.3
          ctx!.stroke()
          ctx!.globalAlpha = 1
          ctx!.lineWidth = Math.max(1, 1.8 * trackScale)
          ctx!.stroke()
        }
      }

      /* orbit guides ------------------------------------------------------- */
      if (C.showOrbits) {
        for (const el of elems) {
          const [r, g, b] = el.rgb
          const steps = 160
          ctx!.beginPath()
          let started = false
          for (let q = 0; q <= steps; q++) {
            const E = (q / steps) * TAU
            const M = E - el.e * Math.sin(E)
            helio(el, M, C.compress)
            project(R3.x, R3.y, R3.z)
            if (!P.ok) { started = false; continue }
            if (!started) { ctx!.moveTo(P.x, P.y); started = true }
            else ctx!.lineTo(P.x, P.y)
          }
          ctx!.strokeStyle = `rgba(${r},${g},${b},${0.045 * k})`
          ctx!.lineWidth = 4
          ctx!.stroke()
          ctx!.strokeStyle = `rgba(${r},${g},${b},${0.3 * k})`
          ctx!.lineWidth = 1
          ctx!.stroke()
        }
      }

      /* planets and their helical wakes ------------------------------------ */
      type Shot = { el: Elements; x: number; y: number; depth: number; s: number }
      const shots: Shot[] = []

      for (const el of elems) {
        const [r, g, b] = el.rgb
        const bright = (el.p.glow ?? 1) * k
        const span = Math.min(C.trailYears, C.maxTurns * el.period)
        const turns = span / el.period
        const N = Math.max(
          48,
          Math.min(360, Math.ceil(turns * 46 * (1 + 2.2 * el.e)) + 48)
        )

        const xs = new Float64Array(N + 1)
        const ys = new Float64Array(N + 1)
        const okArr = new Uint8Array(N + 1)
        for (let q = 0; q <= N; q++) {
          const age = (1 - q / N) * span
          const M = el.M0 + el.n * (t - age)
          helio(el, M, C.compress)
          const back = C.driftSpeed * age
          project(R3.x - DIR.x * back, R3.y - DIR.y * back, R3.z - DIR.z * back)
          xs[q] = P.x; ys[q] = P.y; okArr[q] = P.ok ? 1 : 0
          if (q === N && P.ok) {
            shots.push({ el, x: P.x, y: P.y, depth: P.depth, s: P.s })
          }
        }

        const stroke = (from: number, to: number, alpha: number, wide: number) => {
          ctx!.strokeStyle = `rgba(${r},${g},${b},${alpha.toFixed(3)})`
          ctx!.lineWidth = wide
          ctx!.beginPath()
          let started = false
          for (let q = from; q <= to; q++) {
            if (!okArr[q]) { started = false; continue }
            if (!started) { ctx!.moveTo(xs[q], ys[q]); started = true }
            else ctx!.lineTo(xs[q], ys[q])
          }
          ctx!.stroke()
        }

        ctx!.lineCap = "round"
        ctx!.lineJoin = "round"
        stroke(Math.floor(N * 0.72), N, 0.05 * bright, 6.5)
        stroke(Math.floor(N * 0.86), N, 0.05 * bright, 3)

        ctx!.lineCap = "butt"
        ctx!.lineWidth = 1.3
        for (let q = 0; q < N; q++) {
          if (!okArr[q] || !okArr[q + 1]) continue
          const f = (q + 1) / N
          const a = Math.pow(f, 2.6) * 0.95 * bright
          if (a < 0.005) continue
          ctx!.strokeStyle = `rgba(${r},${g},${b},${a.toFixed(3)})`
          ctx!.beginPath()
          ctx!.moveTo(xs[q], ys[q])
          ctx!.lineTo(xs[q + 1], ys[q + 1])
          ctx!.stroke()
        }
      }

      /* bodies, back to front around the Sun -------------------------------- */
      shots.sort((p, q) => q.depth - p.depth)
      const sizeScale = Math.min(width, height) / 660
      const drawShot = (o: Shot) => {
        const depth = Math.min(1.3, Math.max(0.5, o.s))
        const size = o.el.p.size * depth * sizeScale
        const bright = (o.el.p.glow ?? 1) * k
        const R = size * 3.3
        ctx!.globalAlpha = Math.min(1, 0.9 * bright)
        ctx!.drawImage(glowSprite(o.el.p.color), o.x - R, o.y - R, R * 2, R * 2)
        ctx!.globalAlpha = 1
        ctx!.fillStyle = "rgba(255,255,255,0.95)"
        ctx!.beginPath()
        ctx!.arc(o.x, o.y, size * 0.5, 0, TAU)
        ctx!.fill()
      }

      let idx = 0
      while (idx < shots.length && shots[idx].depth > camDist) drawShot(shots[idx++])
      drawSun(k, t)
      while (idx < shots.length) drawShot(shots[idx++])

      ctx!.globalCompositeOperation = "source-over"

      /* the veil that copy sits on ----------------------------------------- */
      if (C.scrim !== "none") {
        const s = Math.max(0, Math.min(1, C.scrimStrength))
        const g =
          C.scrim === "left" ? ctx!.createLinearGradient(0, 0, width, 0)
          : C.scrim === "right" ? ctx!.createLinearGradient(width, 0, 0, 0)
          : C.scrim === "top" ? ctx!.createLinearGradient(0, 0, 0, height)
          : ctx!.createLinearGradient(0, height, 0, 0)
        const [br, bg, bb] = parseRGB(C.background)
        for (let q = 0; q <= 12; q++) {
          const x = q / 12
          g.addColorStop(x, `rgba(${br},${bg},${bb},${(s * Math.pow(1 - x, 2.4)).toFixed(4)})`)
        }
        ctx!.fillStyle = g
        ctx!.fillRect(0, 0, width, height)
      }
    }

    /* --- loop ------------------------------------------------------------- */
    function tick(now: number) {
      if (!running) return
      raf = requestAnimationFrame(tick)
      if (!visible) { lastFrame = now; return }
      const dt = lastFrame ? Math.min(0.05, (now - lastFrame) / 1000) : 0
      lastFrame = now
      if (!props.current.paused && !reduced) {
        years += dt / Math.max(0.1, props.current.yearSeconds)
        twinkleT += dt
      }
      render(years)
    }

    resize()
    render(years)
    if (!reduced) raf = requestAnimationFrame(tick)

    const ro = new ResizeObserver(() => {
      resize()
      if (reduced || props.current.paused) render(years)
    })
    ro.observe(host)

    const io = new IntersectionObserver(
      (entries) => { visible = entries[0]?.isIntersecting ?? true },
      { threshold: 0 }
    )
    io.observe(host)

    const onVisibility = () => { visible = !document.hidden; lastFrame = 0 }
    document.addEventListener("visibilitychange", onVisibility)
    const pointerHost: Window | HTMLElement = props.current.pointerWindow ? window : host
    pointerHost.addEventListener("pointermove", onPointer as EventListener)
    pointerHost.addEventListener("pointerleave", onLeave)

    return () => {
      running = false
      cancelAnimationFrame(raf)
      ro.disconnect()
      io.disconnect()
      document.removeEventListener("visibilitychange", onVisibility)
      pointerHost.removeEventListener("pointermove", onPointer as EventListener)
      pointerHost.removeEventListener("pointerleave", onLeave)
    }
  }, [])

  return (
    <div
      ref={hostRef}
      className={`relative isolate h-full w-full overflow-hidden ${className}`}
      style={{ background }}
      {...rest}
    >
      <canvas ref={canvasRef} aria-hidden="true" className="absolute inset-0 h-full w-full" />
      {children ? <div className="relative z-10 h-full w-full">{children}</div> : null}
    </div>
  )
}

export default OrbitalHeroSection
