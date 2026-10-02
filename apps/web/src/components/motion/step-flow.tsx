"use client"

import * as Motion from "motion/react-m"

import { useReducedMotionSafe } from "@/lib/use-reduced-motion-safe"
import { EASE, VIEWPORT } from "@/lib/motion"

/*
 * The three steps as a journey, not three boxes: a track that draws itself
 * across the section and three numbered rings that light in order as the
 * line reaches them — the same grammar as the About timeline, retold small.
 * The numerals live HERE, on the track, so the cards beneath carry only
 * their words.
 *
 * The line's draw and each ring's are timed off one clock: the line takes
 * 1.4s to cross, and ring i starts as the line arrives at its station
 * (i/(n-1) of the way). Reduced motion shows the finished drawing.
 */
export function StepFlowTrack({ count }: { count: number }) {
  const reduced = useReducedMotionSafe()
  const LINE_S = 1.4

  return (
    <div aria-hidden="true" className="relative mb-10 hidden lg:block">
      {/* the track, drawn from the start side; inset so it begins and ends at
          the centre of the first and last ring's column */}
      <div className="absolute inset-x-[16.666%] top-1/2 h-0.5 -translate-y-1/2">
        <div className="bg-ice-line/50 absolute inset-0 rounded-full" />
        <Motion.div
          className="bg-lumen absolute inset-0 origin-left rounded-full rtl:origin-right"
          initial={{ scaleX: reduced ? 1 : 0 }}
          whileInView={{ scaleX: 1 }}
          viewport={VIEWPORT}
          transition={reduced ? { duration: 0 } : { duration: LINE_S, ease: "linear" }}
        />
      </div>

      <div className="relative grid grid-cols-3 justify-items-center">
        {Array.from({ length: count }, (_, index) => (
          <span
            key={index}
            className="bg-ice-veil text-lumen font-heading ring-background relative flex size-13 items-center justify-center rounded-full text-base font-medium ring-8"
          >
            {String(index + 1).padStart(2, "0")}
            <svg
              viewBox="0 0 52 52"
              className="pointer-events-none absolute inset-0 size-full -rotate-90 overflow-visible rtl:-scale-x-100"
            >
              <Motion.circle
                cx="26"
                cy="26"
                r="25"
                fill="none"
                stroke="var(--lumen)"
                strokeWidth="2"
                strokeLinecap="round"
                pathLength={1}
                strokeDasharray="1 1"
                initial={{ strokeDashoffset: reduced ? 0 : 1 }}
                whileInView={{ strokeDashoffset: 0 }}
                viewport={VIEWPORT}
                transition={
                  reduced
                    ? { duration: 0 }
                    : {
                        duration: 0.5,
                        delay: (index / Math.max(1, count - 1)) * LINE_S,
                        ease: EASE,
                      }
                }
              />
            </svg>
          </span>
        ))}
      </div>
    </div>
  )
}
