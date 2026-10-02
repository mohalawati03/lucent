"use client"

import * as React from "react"
import { useScroll, useSpring, useTransform } from "motion/react"
import * as Motion from "motion/react-m"

import { useTranslations } from "next-intl"

import { useReducedMotionSafe } from "@/lib/use-reduced-motion-safe"
import { SPRING_SCRUB } from "@/lib/motion"

const STEPS = ["s1", "s2", "s3", "s4"] as const

/*
 * THE LOOP, in the stack's own CSS pixels.
 *
 * IT COMES ALL THE WAY BACK. The line starts at the top of the descending
 * leg, runs DOWN it, around the BOTTOM, UP the far side, and then back along
 * the TOP to where it began, where an arrow head points at its own start.
 * The circuit closes — that is the whole claim of the section, that the
 * relationship comes round again — and it stops a few pixels short so the
 * head lands ON the start rather than merging into it.
 *
 * WHERE THE DESCENDING LEG SITS is the whole point of the drawing. It runs
 * DOWN THROUGH the pills, exactly along the centre of the dot each one
 * carries — LEG_START is DOT_CENTRE, not a few pixels off it. The pills
 * carry no fill, so the line is continuous through them and each dot sits ON
 * it like a bead on a thread. That is the whole reason the pills lost their
 * background: a filled pill would cut the line into four pieces.
 *
 * PAD_START is the stack's inline-start padding, so a pill's leading edge is
 * at PAD_START; the pill carries 28px of its own inline padding and an 8px
 * dot, putting that dot's centre — and the line — at PAD_START + 32. The
 * pill still begins a good thirty pixels outside the line.
 *
 * The returning leg stays clear of the labels: PAD_END - INSET_END of air.
 * The top padding is the deep one, because the legs and the arrow head need
 * airspace above the first pill or the head lands on the pill itself and
 * reads as an escape rather than an arrival.
 *
 * The viewBox is rebuilt from the measured size, so one unit is one pixel:
 * the 2.5px stroke, the 24px corners and the arrow head keep their exact
 * weight at every viewport instead of being stretched by a fixed viewBox.
 */
const PAD_START = 14
const PAD_END = 44
const PAD_BOTTOM = 40
const PAD_TOP = 58
/* MEASURED, not reasoned about. The dot's centre is PAD_START, plus the
   pill's 1px BORDER, plus its 28px of inline padding, plus half of the 12px
   dot: 35 past the stack's edge. Forgetting the border is what put the thread
   a pixel and a half to the left of every bead — close enough to look like a
   rendering artefact and wrong enough to see. Read off the live DOM at 49px
   from the panel edge, which is what this now computes. */
const DOT_CENTRE = PAD_START + 35
/* dead on the beads: the thread runs through the centre of every one */
const LEG_START = DOT_CENTRE
const INSET_END = 16
const INSET_BOTTOM = 16
const R = 24
const TOP = 32
const ARROW_W = 11
const ARROW_H = 18
/* where the returning line stops and the head takes over, measured from the
   start of the descending leg it is pointing back at */
const ARROW_TIP = 16
/* the descent does not begin on a corner — it turns into it, so the top of
   the circuit reads as one continuous round path rather than a line that
   starts abruptly under the arrow head */
const R_START = 16
/* 4, not 2.5 — at the site's size the old hairline read as a stray scratch
   rather than a path with a direction to it */
const STROKE = 4

function loopPath(w: number, h: number) {
  return [
    /* start inboard of the leg and curve down into it: the beginning of the
       line is a rounded corner, not a stub */
    `M ${LEG_START + R_START} ${TOP}`,
    `a ${R_START} ${R_START} 0 0 0 ${-R_START} ${R_START}`,
    `V ${h - INSET_BOTTOM - R}`,
    `a ${R} ${R} 0 0 0 ${R} ${R}`,
    `H ${w - INSET_END - R}`,
    `a ${R} ${R} 0 0 0 ${R} ${-R}`,
    `V ${TOP + R}`,
    /* the fourth corner, turning back along the top */
    `a ${R} ${R} 0 0 0 ${-R} ${-R}`,
    /* home: the run ends exactly on the chevron's vertex, so the head
       grows out of the line instead of floating just past its end */
    `H ${LEG_START + R_START + ARROW_TIP}`,
  ].join(" ")
}

/* the head is an open chevron — a < drawn in the line's own stroke, with the
   same rounded joints, its vertex sitting ON the very end of the returning
   run and pointing back at the start of the descent. Open on purpose: a
   filled triangle read as a marker dropped ON the line, where a chevron is
   the line itself turning to point. */
function arrowHead() {
  const tip = LEG_START + R_START + ARROW_TIP
  const back = tip + ARROW_H
  return `M ${back} ${TOP - ARROW_W} L ${tip} ${TOP} L ${back} ${TOP + ARROW_W}`
}

const useIsomorphicLayoutEffect =
  typeof window !== "undefined" ? React.useLayoutEffect : React.useEffect

/** The panel's border-box size, kept live so the loop is always drawn 1:1. */
function usePanelSize(ref: React.RefObject<HTMLDivElement | null>) {
  const [size, setSize] = React.useState<{ w: number; h: number } | null>(null)

  useIsomorphicLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    const measure = () => {
      const { width, height } = el.getBoundingClientRect()
      setSize({ w: Math.round(width), h: Math.round(height) })
    }
    measure()
    /* the svg is absolutely positioned, so writing the size back cannot
       resize the panel — no observer feedback loop */
    const observer = new ResizeObserver(measure)
    observer.observe(el)
    return () => observer.disconnect()
  }, [ref])

  return size
}

/**
 * The band before the footer. The visitor's journey sits inside a loop of light
 * that draws itself as you scroll down and un-draws as you scroll back up:
 * scroll progress IS the ink, and the arrow head lands only once the loop
 * has closed the circuit.
 *
 * THE BAND INVERTS THE PAGE — the one section that does. What it no longer
 * carries is the second surface that used to sit inside it: the stack stood
 * on a lighter plate, so the band had a ground and the steps had another
 * one. The steps now stand on the band itself, drawn rather than filled, so
 * there is exactly one ground here.
 *
 * That is also what lets the trace be plain Lumen. band-inverse re-tints
 * Lumen for its own ground (pale on the day band's navy, deep blue on the
 * night band's Frost), and with no plate in the way the band's Lumen is the
 * right ink for everything drawn on it — the loop, the arrow and the dots all
 * take it, which is why they read as one mark.
 *
 * --lumen, NOT --color-lumen. They are not interchangeable here. Tailwind's
 * theme declares --color-lumen: var(--lumen) once on :root, and a custom
 * property is substituted where it is DECLARED, not where it is used — so
 * --color-lumen is frozen to the page's Lumen and does not follow this band's
 * override. Reaching for it painted the page's deep blue onto the band's navy
 * at about 1.9:1, a trace all but invisible. The raw token resolves at the use
 * site and is the only one that inverts with the band.
 *
 * The band does not drift. Parallax is for media and glow layers, never text
 * columns, and this band is two text columns — it holds still.
 */
export function JourneyBand() {
  const t = useTranslations("footer.journey")
  const ref = React.useRef<HTMLElement>(null)
  const panelRef = React.useRef<HTMLDivElement>(null)
  const reduced = useReducedMotionSafe()
  const size = usePanelSize(panelRef)

  /* the circuit has to CLOSE while the band is still whole on screen — at
     "end 55%" the loop only finished once the heading had scrolled off, so
     the arrow head landed where nobody was looking */
  const { scrollYProgress } = useScroll({
    target: ref,
    offset: ["start 95%", "end 80%"],
  })
  const progress = useSpring(scrollYProgress, SPRING_SCRUB)
  /* the head appears only once the line has actually ARRIVED — not on the
     last stretch of the approach. 0.985 is as close to "done" as the spring
     lands reliably; earlier values showed the head while the stroke was
     still visibly short of it. */
  const arrowOpacity = useTransform(progress, [0.985, 1], [0, 1])

  return (
    <section ref={ref} className="band-inverse overflow-hidden">
      <div className="mx-auto grid w-full max-w-6xl items-center gap-14 px-4 py-24 sm:px-6 sm:py-32 lg:grid-cols-2 lg:gap-20">
        {/* the two lines, and nothing else. The paragraph that used to sit
            under them explained what the loop beside it already draws. */}
        <h2 className="font-heading text-[clamp(2.9rem,6vw,4.9rem)] leading-[1.04] font-extralight text-balance">
          {t("l1")}
          <br />
          {t("l2")}
        </h2>

        <div
          ref={panelRef}
          style={{
            paddingTop: PAD_TOP,
            paddingBottom: PAD_BOTTOM,
            paddingInlineStart: PAD_START,
            paddingInlineEnd: PAD_END,
          }}
          className="relative mx-auto w-full max-w-[24rem]"
        >
          {size ? (
            <svg
              viewBox={`0 0 ${size.w} ${size.h}`}
              fill="none"
              /* rtl mirrors the whole gesture: the descent moves to the right
                 side under the right-aligned dots and the head lands top left,
                 still pointing back at the first step */
              className="pointer-events-none absolute inset-0 size-full rtl:-scale-x-100"
              aria-hidden="true"
            >
              {/* only the drawn line — no faint underlay running ahead of
                  it. A ghost of the full route told the reader where the line
                  was going before the scroll got there, which spoils the
                  draw. */}
              <Motion.path
                d={loopPath(size.w, size.h)}
                stroke="var(--lumen)"
                strokeWidth={STROKE}
                strokeLinecap="round"
                style={{ pathLength: reduced ? 1 : progress }}
              />
              <Motion.path
                d={arrowHead()}
                fill="none"
                stroke="var(--lumen)"
                strokeWidth={STROKE}
                strokeLinecap="round"
                strokeLinejoin="round"
                style={{ opacity: reduced ? 1 : arrowOpacity }}
              />
            </svg>
          ) : null}

          {/*
            ONE COLUMN, ITEMS STRETCHED. Every pill is exactly the column's
            width — the label no longer sets it — so the four dots share a
            single vertical axis at the inline start. The grid's inline axis
            follows `direction`, so rtl mirrors the stack and the dots line up
            on the right edge instead.
          */}
          <ol className="relative grid gap-3.5">
            {STEPS.map((step) => (
              <li
                key={step}
                /* OUTLINED, NOT FILLED. A fill would break the line into four
                   pieces where it crosses the pills; drawn as an outline the
                   thread runs unbroken behind the label and the dot sits on
                   it. The edge takes the band's own Lumen at 40% rather than a
                   grey border, so the pill belongs to the same drawing as the
                   loop it hangs on. Size is unchanged: 56px tall, 28px of
                   inline padding, a 15px label. */
                className="text-foreground flex items-center gap-3.5 rounded-full border px-7 py-4 border-[color-mix(in_oklch,var(--lumen)_40%,transparent)]"
              >
                {/* THE BEAD, AND ITS OWN CLEARANCE. The dot is centred on the
                    line, and the ring around it is painted in the band's own
                    ground — so the thread is cut for a few pixels either side
                    of every dot and the dot reads as sitting in front of it
                    rather than being threaded onto it. A ring rather than a
                    second element: it is one box-shadow, it cannot fall out of
                    register with the dot, and it costs nothing. */}
                <span
                  className="bg-lumen size-3 shrink-0 rounded-full ring-[11px] ring-[var(--background)]"
                  aria-hidden="true"
                />
                <span className="text-lg leading-7 font-medium">
                  {t(`steps.${step}`)}
                </span>
              </li>
            ))}
          </ol>
        </div>
      </div>
    </section>
  )
}
