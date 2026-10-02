"use client"

import * as React from "react"
import { useScroll, useSpring, useTransform, type MotionValue } from "motion/react"
import * as Motion from "motion/react-m"

import { useReducedMotionSafe } from "@/lib/use-reduced-motion-safe"
import { SPRING_SCRUB, VIEWPORT } from "@/lib/motion"

export type PathStep = {
  title: string
  body: string
  icon: React.ReactNode
}

/**
 * A road of light through the night band: one gently waving line with a lit
 * station at each third — a node ON the line, the glyph in a soft ring
 * above it, then the words below. Everything is drawn flat in the pale
 * night Lumen the band already speaks — no bloom around the line or the
 * nodes (the founder cut the glow and kept the draw), and nothing here
 * invents a colour.
 *
 * SCROLL-LINKED, not scroll-triggered (the founder's call): the line no
 * longer plays a timed draw when it enters — it advances WITH the page,
 * through the same useScroll → useSpring(SPRING_SCRUB) pair every other
 * scroll-staged piece rides (Parallax, Recede), so the reader's thumb is
 * the pen. The stations light and their words rise as the drawn tip
 * reaches them, keyed to the same progress value so they can never desync
 * from the line. Reduced motion renders the road fully drawn and still.
 *
 * The line is one SVG path in a 1200×220 box (preserveAspectRatio="none",
 * so it stretches with the section); `rtl:-scale-x-100` on the svg mirrors
 * the whole gesture for Arabic. On phones the same stations stack
 * vertically and the road becomes a short drawn riser between them.
 */

/* ONE calm symmetric arc (the founder read the wave as random): a single
   shallow bow, and the stations sit ON it at mirrored heights — computed
   from the curve itself, so they can never drift off the line */
const NODE_X = [200, 600, 1000]
const NODE_Y = [129.6, 105, 129.6]
const PATH_D = "M 60 150 Q 600 60 1140 150"

/* where each station sits along the draw: its share of the 60→1140 run —
   the arc is shallow enough that x is an honest stand-in for arc length */
const NODE_AT = NODE_X.map((x) => (x - 60) / 1080)

/** A node on the line, lighting as the drawn tip arrives. */
function StationDot({
  progress,
  at,
  cx,
  cy,
  reduced,
}: {
  progress: MotionValue<number>
  at: number
  cx: number
  cy: number
  reduced: boolean
}) {
  /* it begins to glow a touch before the tip lands and is full by the time
     the line passes — arriving light, not a switch */
  const opacity = useTransform(progress, [at - 0.06, at + 0.04], [0, 1])
  if (reduced) return <circle cx={cx} cy={cy} r="7" fill="var(--lumen)" />
  return (
    <Motion.circle cx={cx} cy={cy} r="7" fill="var(--lumen)" style={{ opacity }} />
  )
}

/** A station's words, rising once its node is lit. */
function StationWords({
  progress,
  at,
  step,
  reduced,
}: {
  progress: MotionValue<number>
  at: number
  step: PathStep
  reduced: boolean
}) {
  const opacity = useTransform(progress, [at, at + 0.14], [0, 1])
  const y = useTransform(progress, [at, at + 0.14], [14, 0])

  const content = (
    <>
      <span className="bg-ice-veil text-lumen ring-lumen/30 flex size-11 items-center justify-center rounded-full ring-1">
        {step.icon}
      </span>
      {/* text-h3, the site's own third-level voice — the old font-medium
          read a step heavier than every neighbouring section */}
      <h3 className="text-h3 mt-4">{step.title}</h3>
      <p className="text-muted-foreground mx-auto mt-1.5 max-w-2xs text-sm text-pretty">
        {step.body}
      </p>
    </>
  )

  if (reduced)
    return <div className="flex flex-col items-center text-center">{content}</div>

  return (
    <Motion.div
      className="flex flex-col items-center text-center"
      style={{ opacity, y }}
    >
      {content}
    </Motion.div>
  )
}

export function StepPath({ steps }: { steps: PathStep[] }) {
  const reduced = useReducedMotionSafe()
  const roadRef = React.useRef<HTMLDivElement>(null)

  /* the reader draws the road: progress runs while the block crosses the
     lower half of the viewport, silk-lagged like every scrubbed value */
  const { scrollYProgress } = useScroll({
    target: roadRef,
    offset: ["start 0.85", "end 0.45"],
  })
  const progress = useSpring(scrollYProgress, SPRING_SCRUB)

  return (
    <div>
      {/* ── the road, lg-and-up ─────────────────────────────────────────── */}
      <div ref={roadRef} className="relative hidden lg:block">
        <svg
          viewBox="0 0 1200 220"
          preserveAspectRatio="none"
          aria-hidden="true"
          className="h-56 w-full overflow-visible rtl:-scale-x-100"
        >
          {/* the faint route, then the light drawn over it */}
          <path
            d={PATH_D}
            fill="none"
            stroke="var(--lumen)"
            strokeOpacity="0.16"
            strokeWidth="2"
          />
          {reduced ? (
            <path
              d={PATH_D}
              fill="none"
              stroke="var(--lumen)"
              strokeWidth="2.5"
              strokeLinecap="round"
            />
          ) : (
            <Motion.path
              d={PATH_D}
              fill="none"
              stroke="var(--lumen)"
              strokeWidth="2.5"
              strokeLinecap="round"
              style={{ pathLength: progress }}
            />
          )}
          {NODE_X.map((x, index) => (
            <StationDot
              key={x}
              progress={progress}
              at={NODE_AT[index]}
              cx={x}
              cy={NODE_Y[index]}
              reduced={reduced}
            />
          ))}
        </svg>

        {/* the stations' words, one per third, hung under their nodes */}
        <div className="mt-2 grid grid-cols-3 gap-8">
          {steps.map((step, index) => (
            <StationWords
              key={step.title}
              progress={progress}
              at={NODE_AT[index] ?? 0}
              step={step}
              reduced={reduced}
            />
          ))}
        </div>
      </div>

      {/* ── the same road, standing upright on phones ────────────────────── */}
      <div className="flex flex-col gap-2 lg:hidden">
        {steps.map((step, index) => (
          <div key={step.title} className="flex flex-col items-center">
            {index > 0 ? (
              <Motion.span
                aria-hidden="true"
                className="bg-lumen/40 mb-2 block h-10 w-0.5 origin-top rounded-full"
                initial={{ scaleY: reduced ? 1 : 0 }}
                whileInView={{ scaleY: 1 }}
                viewport={VIEWPORT}
                transition={reduced ? { duration: 0 } : { duration: 0.4, ease: "easeOut" }}
              />
            ) : null}
            <Motion.div
              className="flex flex-col items-center text-center"
              initial={reduced ? false : { opacity: 0, y: 12 }}
              whileInView={{ opacity: 1, y: 0 }}
              viewport={VIEWPORT}
              transition={reduced ? { duration: 0 } : { duration: 0.45, ease: [0.22, 1, 0.36, 1] }}
            >
              <span className="bg-ice-veil text-lumen ring-lumen/30 flex size-11 items-center justify-center rounded-full ring-1">
                {step.icon}
              </span>
              {/* the same step down to the site's h3 as the road above */}
              <h3 className="text-h3 mt-3">{step.title}</h3>
              <p className="text-muted-foreground mx-auto mt-1.5 max-w-2xs text-sm text-pretty">
                {step.body}
              </p>
            </Motion.div>
          </div>
        ))}
      </div>
    </div>
  )
}
