"use client"

import * as React from "react"
import { useScroll, useSpring, useTransform, type MotionValue } from "motion/react"
import * as Motion from "motion/react-m"
import { useLocale, useTranslations } from "next-intl"

import { Reveal } from "@/components/motion/reveal"
import { Section } from "@/components/shared/section"
import { SectionHeading } from "@/components/shared/section-heading"
import { useReducedMotionSafe } from "@/lib/use-reduced-motion-safe"
import { SPRING_SCRUB } from "@/lib/motion"

const STEPS = ["s1", "s2", "s3", "s4"] as const

/* The rail finishes before the section's scroll does, and the space it leaves
   is what the last ring draws in. Without that the light would arrive at
   circle 4 at the exact instant the progress runs out and the ring would have
   no room to close. */
const RAIL_END = 0.82
const RING_SPAN = 1 - RAIL_END

/* Each circle's ring begins at the moment the light REACHES it and closes over
   the span that follows — so the horizontal line and the ring read as one
   stroke that arrives and then turns the corner, rather than a ring that was
   already half drawn before the line got there. The rail spans circle 1 to
   circle 4, so step i is met at i/(n-1) of the rail, which is i/(n-1)*RAIL_END
   of the section's own progress. */
function ringWindow(index: number): [number, number] {
  const arrival = (index / (STEPS.length - 1)) * RAIL_END
  return [arrival, Math.min(1, arrival + RING_SPAN)]
}

/**
 * The ring that lights around a number as the rail's light reaches it. It is
 * the rail's own stroke — same lumen ink, same 2px weight — drawn as one
 * continuous line starting on the side the light arrives from: the inline
 * start on the horizontal rail (9 o'clock in en, 3 o'clock in ar) and the top
 * on the vertical one. The sweep follows the rail's direction of travel, so
 * /ar mirrors the whole gesture rather than merely starting elsewhere.
 * It is driven by the section's one scrollYProgress spring, so it scrubs
 * back as the visitor scrolls up.
 */
function StepRing({
  progress,
  index,
  vertical = false,
  rtl,
  reduced,
}: {
  progress: MotionValue<number>
  index: number
  vertical?: boolean
  rtl: boolean
  reduced: boolean
}) {
  const [from, to] = ringWindow(index)
  const dashOffset = useTransform(progress, [from, to], [1, 0])
  /* an SVG circle begins at 3 o'clock and runs clockwise: rotate that start
     onto the arriving side, then mirror the sweep for rtl */
  const base = vertical ? "rotate(-90deg)" : "rotate(180deg)"

  return (
    <svg
      viewBox="0 0 48 48"
      className="pointer-events-none absolute inset-0 size-full overflow-visible"
      style={{
        transform: rtl ? `scaleX(-1) ${base}` : base,
        transformOrigin: "50% 50%",
      }}
      aria-hidden="true"
    >
      <Motion.circle
        cx="24"
        cy="24"
        r="23"
        fill="none"
        stroke="var(--lumen)"
        strokeWidth="2"
        strokeLinecap="round"
        pathLength={1}
        strokeDasharray="1 1"
        style={{ strokeDashoffset: reduced ? 0 : dashOffset }}
      />
    </svg>
  )
}

/**
 * How we build — a numbered journey. On desktop the four steps sit on one
 * horizontal line that inks itself as the visitor scrolls; on small
 * screens the same journey runs vertically. Soft numbered circles, open
 * typography, no boxes.
 */
export function AboutTimeline() {
  const t = useTranslations("about.timeline")
  const rtl = useLocale() === "ar"
  const ref = React.useRef<HTMLDivElement>(null)
  const railRef = React.useRef<HTMLSpanElement>(null)
  const inkRef = React.useRef<HTMLSpanElement>(null)
  const lastRef = React.useRef<HTMLDivElement>(null)
  const mobileRef = React.useRef<HTMLDivElement>(null)
  const reduced = useReducedMotionSafe()

  const { scrollYProgress } = useScroll({
    target: ref,
    offset: ["start 85%", "end 60%"],
  })
  const progress = useSpring(scrollYProgress, SPRING_SCRUB)
  /* the rail's own travel: full at RAIL_END, holding there while the last
     ring closes. The rings read this same spring, so line and ring can never
     drift apart. */
  const rail = useTransform(progress, [0, RAIL_END], [0, 1], { clamp: true })

  /* mobile rail: end exactly at the last step's numbered circle */
  React.useEffect(() => {
    const container = mobileRef.current
    if (!container) return
    const fit = () => {
      const last = lastRef.current
      if (!last) return
      let top = 0
      let node: HTMLElement | null = last
      while (node && node !== container) {
        top += node.offsetTop
        node = node.offsetParent as HTMLElement | null
      }
      for (const el of [railRef.current, inkRef.current]) {
        if (!el) continue
        el.style.bottom = "auto"
        /* circle sits at the entry's top, its center 24px below (size-12);
           the rail starts at top-2 (8px) → height = entry top + 24 - 8 */
        el.style.height = `${top + 16}px`
      }
    }
    fit()
    const observer = new ResizeObserver(fit)
    observer.observe(container)
    return () => observer.disconnect()
  }, [])

  const numeral = (index: number) => String(index + 1).padStart(2, "0")

  return (
    <Section>
      <Reveal>
        <SectionHeading title={t("title")} />
      </Reveal>

      <div ref={ref}>
        {/* desktop — one line, four moments */}
        <div className="mt-16 hidden lg:block">
          <div className="relative">
            <span
              className="bg-border absolute start-[12.5%] end-[12.5%] top-1/2 h-0.5 -translate-y-1/2 rounded-full"
              aria-hidden="true"
            />
            <Motion.span
              className="bg-lumen absolute start-[12.5%] end-[12.5%] top-1/2 h-0.5 -translate-y-1/2 origin-left rounded-full rtl:origin-right"
              style={{ scaleX: reduced ? 1 : rail }}
              aria-hidden="true"
            />
            <div className="relative grid grid-cols-4">
              {STEPS.map((key, index) => (
                <div key={key} className="flex justify-center">
                  <span className="bg-ice-veil text-muted-foreground ring-background font-heading relative flex size-12 items-center justify-center rounded-full text-sm font-medium ring-8">
                    {numeral(index)}
                    <StepRing
                      progress={progress}
                      index={index}
                      rtl={rtl}
                      reduced={reduced}
                    />
                  </span>
                </div>
              ))}
            </div>
          </div>
          <div className="mt-8 grid grid-cols-4 gap-8">
            {STEPS.map((key) => (
              <Reveal key={key}>
                <div className="text-center">
                  <p className="font-heading text-lg font-medium">
                    {t(`steps.${key}.label`)}
                  </p>
                  <p className="text-muted-foreground mx-auto mt-2 max-w-[15rem] text-sm leading-relaxed">
                    {t(`steps.${key}.body`)}
                  </p>
                </div>
              </Reveal>
            ))}
          </div>
        </div>

        {/* mobile — the same journey, vertical */}
        <div ref={mobileRef} className="relative mt-12 ps-16 lg:hidden">
          <span
            ref={railRef}
            className="bg-border absolute start-[23px] top-2 bottom-2 w-0.5 rounded-full"
            aria-hidden="true"
          />
          <Motion.span
            ref={inkRef}
            className="bg-lumen absolute start-[23px] top-2 bottom-2 w-0.5 origin-top rounded-full"
            style={{ scaleY: reduced ? 1 : rail }}
            aria-hidden="true"
          />
          <div className="flex flex-col gap-10">
            {STEPS.map((key, index) => (
              <Reveal key={key}>
                <div className="relative" ref={key === "s4" ? lastRef : undefined}>
                  <span
                    className="bg-ice-veil text-muted-foreground ring-background font-heading absolute top-0 -start-16 flex size-12 items-center justify-center rounded-full text-sm font-medium ring-8"
                    aria-hidden="true"
                  >
                    {numeral(index)}
                    <StepRing
                      progress={progress}
                      index={index}
                      vertical
                      rtl={rtl}
                      reduced={reduced}
                    />
                  </span>
                  <p className="font-heading pt-2.5 text-lg font-medium">
                    {t(`steps.${key}.label`)}
                  </p>
                  <p className="text-muted-foreground mt-1.5 text-sm leading-relaxed">
                    {t(`steps.${key}.body`)}
                  </p>
                </div>
              </Reveal>
            ))}
          </div>
        </div>
      </div>
    </Section>
  )
}
