"use client"

import * as React from "react"
import {
  animate,
  motion,
  useMotionValue,
  useMotionValueEvent,
  useScroll,
  useSpring,
  useTransform,
  type MotionValue,
} from "motion/react"

import { useTranslations } from "next-intl"

import { useReducedMotionSafe } from "@/lib/use-reduced-motion-safe"

import { Slider } from "@/components/ui/slider"
import { useCurrency } from "@/lib/currency"
import { EASE, SPRING_SCRUB } from "@/lib/motion"
import {
  PROPERTY_PRICE_OMR as PRICE_OMR,
  YEARLY_PLAN_MONTHS,
} from "@/lib/pricing"
import { cn } from "@/lib/utils"
const UNITS_MIN = 50
const UNITS_MAX = 2000
const UNITS_STEP = 50
const UNITS_DEFAULT = 300

const GLYPH_STEP = 0.07

/**
 * One glyph of the price condensing out of light. Each glyph owns its own
 * scrub window so the figure resolves left-to-right as the visitor scrolls.
 */
function Glyph({
  p,
  char,
  index,
}: {
  p: MotionValue<number>
  char: string
  index: number
}) {
  const start = 0.1 + index * GLYPH_STEP
  const end = 0.26 + index * GLYPH_STEP
  const opacity = useTransform(p, [start, end], [0, 1])
  const y = useTransform(p, [start, end], [12, 0])
  const filter = useTransform(p, [start, end], ["blur(16px)", "blur(0px)"])

  return (
    <motion.span
      style={{ opacity, y, filter }}
      className="inline-block will-change-[filter]"
    >
      {char}
    </motion.span>
  )
}

/* one short irregular ink stroke — a hand's pass under the words, not a
   ruler's: it dips and lifts twice across its run */
const FREE_STROKE = "M2 5.4 C 16 3.4, 30 6.6, 48 4.8 C 66 3.1, 84 6.3, 98 4.4"

/**
 * The quiet emphasis on "two months free": ink text over a hand-drawn
 * underline. The stroke stretches to the words in either language
 * (preserveAspectRatio="none"; the height is em-based so the rendered
 * weight stays a fine line at every size), mirrors under rtl so the pen
 * still starts at the logical start, and draws exactly once — `drawn`
 * flips when the stage's own scrub has landed the example line, never
 * before the words are visible.
 *
 * Round 6: RESTORED. Round 5 read "the founder removed the pill and the
 * signature" as both gone for good, but only the pill was rejected —
 * "i LOVED the signature line". This is the round-4 stroke, verbatim,
 * in the brand's own runtime light (var(--lumen), the token every band
 * scope re-points) rather than any fixed hex.
 */
function FreeInk({
  children,
  drawn,
  reduced,
}: {
  children: React.ReactNode
  drawn: boolean
  reduced: boolean
}) {
  return (
    <span className="text-foreground/90 relative inline-block font-medium whitespace-nowrap">
      {children}
      <svg
        viewBox="0 0 100 8"
        preserveAspectRatio="none"
        aria-hidden="true"
        className="absolute inset-x-0 -bottom-[0.3em] h-[0.34em] w-full rtl:-scale-x-100"
      >
        {/* no vector-effect here: non-scaling-stroke and the dash-based
            pathLength draw disagree across engines, and a draw that might
            not run is worse than a stroke a hair thicker on long words */}
        {reduced ? (
          <path
            d={FREE_STROKE}
            fill="none"
            stroke="var(--lumen)"
            strokeWidth="2.5"
            strokeLinecap="round"
          />
        ) : (
          <motion.path
            d={FREE_STROKE}
            fill="none"
            stroke="var(--lumen)"
            strokeWidth="2.5"
            strokeLinecap="round"
            initial={{ pathLength: 0 }}
            animate={{ pathLength: drawn ? 1 : 0 }}
            transition={{ duration: 0.7, ease: EASE, delay: 0.2 }}
          />
        )}
      </svg>
    </span>
  )
}

/**
 * Act I of the pricing signature — a sticky stage over native scroll (never
 * scroll-jacking). The heading rises, the figure's glyphs come into focus one
 * by one, the backdrop glow swells, and past the lock point a one-shot
 * shimmer + bloom seals the moment. The figure keeps dir="ltr" so "0.650"
 * never reorders under RTL — prices are literal Western-digit strings in
 * both locales.
 */
export function PricingStage() {
  const t = useTranslations("property.pricing")
  const { code, convert } = useCurrency()
  const ref = React.useRef<HTMLDivElement>(null)
  const reduced = useReducedMotionSafe()
  const [locked, setLocked] = React.useState(false)
  const lockedRef = React.useRef(false)
  /* like the lock: flips when the scrub has landed the example line, and
     the underline draws itself under the words exactly once */
  const [inked, setInked] = React.useState(false)
  const inkedRef = React.useRef(false)

  const [units, setUnits] = React.useState(UNITS_DEFAULT)

  const eyebrow = t("eyebrow")
  const title = t("title")
  const unit = t("unit")
  const price = convert(PRICE_OMR)
  const currency = code
  /* The yearly plan bills 10 of 12 months (two months free). Both figures
     are derived from the SAME rounded monthly the reader can see: converting
     the yearly independently from the unrounded OMR base left the two out of
     step by the rounding remainder in non-OMR currencies (USD read "507.16
     per month, or 5071.56 per year"), so anyone multiplying by ten found an
     error. Rounding first, then multiplying, makes them reconcile exactly in
     every currency; OMR, where the rate is 1, is unchanged. */
  const monthlyAmount = convert(PRICE_OMR * units)
  const decimals = monthlyAmount.split(".")[1]?.length ?? 0
  const yearlyAmount = (Number(monthlyAmount) * YEARLY_PLAN_MONTHS).toFixed(decimals)
  // count passes as a STRING so ICU never reformats it into Arabic-Indic digits
  const example = t.rich("example", {
    /* the halves ride the sentence’s own comma (founder: "it should be 2
       LINES in ALL UNIT COUNTS"): each half refuses to wrap internally and
       the break between them is forced on phones, so the count can grow to
       2,000 without ever finding a third line. From sm the br vanishes and
       the sentence flows as one line again. */
    l1: (chunks) => <span className="whitespace-nowrap">{chunks}</span>,
    l2: (chunks) => (
      <>
        <br className="sm:hidden" />
        <span className="whitespace-nowrap">{chunks}</span>
      </>
    ),
    count: String(units),
    monthly: `${monthlyAmount} ${code}`,
    yearly: `${yearlyAmount} ${code}`,
    /* "two months free" wore a pill (rejected), then the hand-drawn
       signature underline the founder LOVED — round 5 removed both by a
       misreading, and round 6 restores the signature: ink text over the
       stroke, drawn once when the scrub lands the example line. Under
       reduced motion the stroke is simply there, already drawn. */
    free: (chunks) => (
      <FreeInk drawn={inked} reduced={reduced}>
        {chunks}
      </FreeInk>
    ),
  })

  const slider = (
    <div className="mx-auto mt-6 w-full max-w-xs">
      <div className="text-muted-foreground flex items-center justify-between text-sm">
        <span>{t("slider.label")}</span>
        <span dir="ltr">{t("slider.units", { count: String(units) })}</span>
      </div>
      <Slider
        value={[units]}
        min={UNITS_MIN}
        max={UNITS_MAX}
        step={UNITS_STEP}
        onValueChange={(value) => setUnits(value[0] ?? UNITS_DEFAULT)}
        aria-label={t("slider.label")}
        className="mt-3 [&_[data-slot=slider-range]]:bg-ice [&_[data-slot=slider-thumb]]:border-ice"
      />
    </div>
  )

  const { scrollYProgress } = useScroll({
    target: ref,
    offset: ["start start", "end end"],
  })
  const p = useSpring(scrollYProgress, SPRING_SCRUB)

  /* Arriving AT the track via the #pricing anchor (footer "Pricing", the
     "See pricing" CTAs) parks the viewport at scroll progress 0, where every
     scrubbed element sits at opacity 0 — a blank stage until the visitor
     happens to scroll. `floor` is a time-driven lower bound on the scrub: on
     anchor arrival it rises once, so the condensation plays itself in place
     (no scroll is moved for the visitor). Reaching the section by scrolling
     leaves it at 0 and the scroll scrub stays the only driver. */
  const floor = useMotionValue(0)
  const pv = useTransform([p, floor], (values: number[]) =>
    Math.max(values[0] ?? 0, values[1] ?? 0)
  )

  React.useEffect(() => {
    if (reduced) return
    const reveal = () => {
      if (window.location.hash !== "#pricing") return
      const el = ref.current
      if (!el) return
      const { top } = el.getBoundingClientRect()
      // Only when the jump landed the viewport near the track start (the
      // anchor sits on the section wrapper, so the track top rests a little
      // below the viewport top). A reader already mid-track sees the
      // scrubbed content and needs no help.
      if (top < -160 || top > window.innerHeight * 0.6) return
      animate(floor, 0.82, { duration: 1.6, ease: [0.22, 1, 0.36, 1] })
    }
    // After the browser's own anchor positioning, which on a fresh page load
    // can settle a frame after hydration.
    const raf = requestAnimationFrame(reveal)
    window.addEventListener("hashchange", reveal)
    return () => {
      cancelAnimationFrame(raf)
      window.removeEventListener("hashchange", reveal)
    }
  }, [reduced, floor])

  /* The heading rises with the first touch of scroll — a short window, so
     arriving from "See pricing" it is there almost immediately. */
  const headingOpacity = useTransform(pv, [0, 0.06], [0, 1])
  const headingY = useTransform(pv, [0, 0.06], [14, 0])
  const glowScale = useTransform(pv, [0.05, 0.5], [0.85, 1])
  const glowOpacity = useTransform(pv, [0.05, 0.5], [0.15, 0.45])
  const unitOpacity = useTransform(pv, [0.4, 0.55], [0, 1])
  const unitY = useTransform(pv, [0.4, 0.55], [8, 0])
  const ruleOpacity = useTransform(pv, [0.5, 0.6], [0, 1])
  const ruleScale = useTransform(pv, [0.5, 0.62], [0.2, 1])
  const exampleOpacity = useTransform(pv, [0.62, 0.78], [0, 1])
  const exampleY = useTransform(pv, [0.62, 0.78], [12, 0])

  // The lock is an event, not derived state — the flag flips exactly once.
  useMotionValueEvent(pv, "change", (value) => {
    if (value >= 0.58 && !lockedRef.current) {
      lockedRef.current = true
      setLocked(true)
    }
    /* the ink waits for the example line itself (it fades in over
       0.62–0.78): at 0.74 the words are legible and the pen starts */
    if (value >= 0.74 && !inkedRef.current) {
      inkedRef.current = true
      setInked(true)
    }
  })

  if (reduced) {
    return (
      <div className="flex w-full flex-col items-center text-center">
        <p className="text-eyebrow text-ice">{eyebrow}</p>
        <hr className="rule-shimmer rule-shimmer-animate mt-3 w-16" aria-hidden="true" />
        <h2 className="text-h2 mt-6">{title}</h2>
        <div className="my-16">
          <p className="flex items-baseline justify-center gap-3">
            <span
              dir="ltr"
              className="font-heading font-light text-[clamp(4rem,8vw,6.5rem)] leading-none"
            >
              {price}
            </span>
            <span className="text-h3 text-muted-foreground">{currency}</span>
          </p>
          <p className="text-muted-foreground mt-5">{unit}</p>
        </div>
        <p
          aria-live="polite"
          className="text-muted-foreground min-h-[3.2em] text-[0.8125rem] text-balance min-[400px]:text-sm sm:text-base"
        >
          {example}
        </p>
        {slider}
      </div>
    )
  }

  return (
    <div ref={ref} className="h-[125svh] w-full sm:h-[150svh]">
      <div className="sticky top-0 flex h-svh flex-col items-center justify-center text-center">
        <motion.div
          style={{ opacity: headingOpacity, y: headingY }}
          className="flex flex-col items-center"
        >
          <p className="text-eyebrow text-ice">{eyebrow}</p>
          <hr className="rule-shimmer rule-shimmer-animate mt-3 w-16" aria-hidden="true" />
          <h2 className="text-h2 mt-6">{title}</h2>
        </motion.div>

        <div className="relative mt-16">
          <motion.div
            aria-hidden="true"
            style={{ scale: glowScale, opacity: glowOpacity }}
            className={cn(
              "absolute -inset-x-24 -inset-y-16 rounded-full bg-[radial-gradient(closest-side,var(--glow-1),transparent_75%)] blur-2xl",
              locked && "animate-glow-bloom"
            )}
          />
          <p className="relative flex items-baseline justify-center gap-3">
            <span className="sr-only">{price}</span>
            <span
              dir="ltr"
              aria-hidden="true"
              className="font-heading font-light text-[clamp(4rem,8vw,6.5rem)] leading-none"
            >
              {Array.from(price).map((char, index) => (
                <Glyph key={index} p={pv} char={char} index={index} />
              ))}
            </span>
            <motion.span
              style={{ opacity: unitOpacity, y: unitY }}
              className="text-h3 text-muted-foreground"
            >
              {currency}
            </motion.span>
          </p>
          {/* the rule draws itself open as the figure settles */}
          <motion.hr
            aria-hidden="true"
            style={{ opacity: ruleOpacity, scaleX: ruleScale }}
            className={cn(
              "relative mx-auto mt-6 w-24",
              locked && "rule-shimmer rule-shimmer-once"
            )}
          />
          <motion.p
            style={{ opacity: unitOpacity, y: unitY }}
            className="text-muted-foreground relative mt-5"
          >
            {unit}
          </motion.p>
        </div>

        <motion.div
          style={{ opacity: exampleOpacity, y: exampleY }}
          className="mt-12 w-full max-w-2xl"
        >
          <p
            aria-live="polite"
            className="text-muted-foreground min-h-[3.2em] text-[0.8125rem] text-balance min-[400px]:text-sm sm:text-base"
          >
            {example}
          </p>
          {slider}
        </motion.div>
      </div>
    </div>
  )
}
