"use client"

import { Heart, Lightbulb, Rocket } from "lucide-react"
import * as Motion from "motion/react-m"

import { useReducedMotionSafe } from "@/lib/use-reduced-motion-safe"

const EASE = "easeInOut" as const

/* MISSION — a rocket underway: the ship holds steady, only its trail
   alive behind it. In RTL the whole scene mirrors. */
function MissionDemo() {
  const reduced = useReducedMotionSafe()

  return (
    <div className="flex h-16 items-center justify-center">
      <div className="relative size-14 rtl:-scale-x-100">
        <Motion.span
          className="absolute top-0 right-1"
          animate={reduced ? undefined : { x: [0, -1.5, 0], y: [0, 1.5, 0] }}
          transition={reduced ? undefined : { duration: 4, repeat: Infinity, ease: EASE }}
        >
          <Rocket className="size-9" strokeWidth={1.6} aria-hidden="true" />
        </Motion.span>
        {/* the trail — three puffs along the exhaust line, barely moving */}
        {[0, 1, 2].map((i) => (
          <Motion.span
            key={i}
            className="absolute rounded-full"
            style={{
              backgroundColor: "currentColor",
              width: 7 - i * 2,
              height: 7 - i * 2,
              left: 15 - i * 7,
              top: 34 + i * 7,
            }}
            animate={
              reduced
                ? undefined
                : {
                    opacity: [0.65 - i * 0.15, 0.2, 0.65 - i * 0.15],
                    x: [0, -2.5, 0],
                    y: [0, 2.5, 0],
                  }
            }
            transition={
              reduced
                ? undefined
                : { duration: 2.6, delay: i * 0.35, repeat: Infinity, ease: EASE }
            }
          />
        ))}
      </div>
    </div>
  )
}

/* VISION — the lamp and its rays: short lines around the glass that
   slowly reach out (light) and draw back in (less), endlessly. No cast
   glow, no filament — the rays are the light. */
const RAY_ANGLES = [-64, -32, 0, 32, 64]
/* center of the bulb's glass within the size-8 icon (glass circle sits in
   the icon's upper ~60%) */
const GLASS_X = 16
const GLASS_Y = 11

function VisionDemo() {
  const reduced = useReducedMotionSafe()

  return (
    <div className="flex h-16 items-center justify-center">
      <span className="relative">
        <span
          className="absolute size-12"
          style={{ left: GLASS_X - 24, top: GLASS_Y - 24 }}
          aria-hidden="true"
        >
          {RAY_ANGLES.map((deg) => (
            <span
              key={deg}
              className="absolute inset-0"
              style={{ transform: `rotate(${deg}deg)` }}
            >
              <Motion.span
                className="absolute top-0 left-1/2 h-2.5 w-0.5 origin-bottom rounded-full"
                style={{ backgroundColor: "currentColor", marginLeft: -1 }}
                animate={
                  reduced
                    ? undefined
                    : { scaleY: [1, 0.35, 1], opacity: [0.9, 0.35, 0.9] }
                }
                transition={
                  reduced ? undefined : { duration: 4.2, repeat: Infinity, ease: EASE }
                }
              />
            </span>
          ))}
        </span>
        <Lightbulb className="relative size-8" strokeWidth={1.75} aria-hidden="true" />
      </span>
    </div>
  )
}

/* VALUES — a heart, outline only, rising and settling in a slow float. */
function ValuesDemo() {
  const reduced = useReducedMotionSafe()

  return (
    <div className="flex h-16 items-center justify-center">
      <Motion.span
        /* the heart sweeps exactly the Vision lamp's painted band: at its
           lowest its base sits on the lamp's base, at its highest its tip
           reaches the ray tips (measured 45px tall, heart is 36 → 9px of
           travel) */
        animate={reduced ? { y: -2 } : { y: [-2, -11, -2] }}
        transition={reduced ? undefined : { duration: 3.8, repeat: Infinity, ease: EASE }}
      >
        <Heart className="size-9" strokeWidth={1.6} aria-hidden="true" />
      </Motion.span>
    </div>
  )
}

const DEMOS = {
  mission: MissionDemo,
  vision: VisionDemo,
  values: ValuesDemo,
} as const

export type PrincipleDemoKind = keyof typeof DEMOS

/**
 * The living vignette above each statement — the icon alone on the card, in
 * ice ink, with no plate behind it. The box keeps its 64px footprint so the
 * cards hold their spacing, and the vignette inherits the ice ink
 * (`currentColor`); there are no per-card hues.
 */
export function PrincipleDemo({
  kind,
  index = 0,
}: {
  kind: PrincipleDemoKind
  index?: number
}) {
  const Demo = DEMOS[kind]
  return (
    <span
      className="text-ice card-float flex size-16 shrink-0 items-center justify-center"
      style={{ "--float-delay": `${-1.7 * index}s` } as React.CSSProperties}
      aria-hidden="true"
    >
      <Demo />
    </span>
  )
}
