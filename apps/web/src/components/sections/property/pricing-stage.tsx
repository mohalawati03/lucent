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

import { FreeInk } from "@/components/motion/free-ink"
import { Slider } from "@/components/ui/slider"
import { Link } from "@/i18n/navigation"
import { useCurrency } from "@/lib/currency"
import { SPRING_SCRUB } from "@/lib/motion"
import {
  LARGE_PORTFOLIO_UNITS,
  MAX_MONTHLY_OMR,
  MIN_MONTHLY_OMR,
  PROPERTY_PRICE_OMR as PRICE_OMR,
  YEARLY_PLAN_MONTHS,
} from "@/lib/pricing"
import { cn } from "@/lib/utils"
/* Founder: "from 1 to 2000, and increments 1 → 10 → 20 … +10 each time".
   The TRACK opens at 0 so every notch after it is a round ten, and the one
   position below ten reads as a single unit — the smallest office there is —
   so the scale runs 1, 10, 20 … 2000 exactly as asked. The funnel's own
   chooser takes a typed count beyond 2000. */
const UNITS_MIN = 1
const SLIDER_MIN = 0
const SLIDER_MAX = 2000
const SLIDER_STEP = 10
/* the October 2026 price list opens the example on a 60-unit office */
const UNITS_DEFAULT = 60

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

/* The hand-drawn "two months free" underline was born here (round 6:
   RESTORED — round 5 misread the founder; "i LOVED the signature line")
   and now lives in components/motion/free-ink.tsx so the subscribe funnel
   wears the same stroke. */

/**
 * Act I of the pricing signature — a sticky stage over native scroll (never
 * scroll-jacking). The heading rises, the figure's glyphs come into focus one
 * by one, the backdrop glow swells, and past the lock point a one-shot
 * shimmer + bloom seals the moment. The figure keeps dir="ltr" so "0.950"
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
  /* The 25 OMR minimum and the 250 OMR maximum, applied in OMR BEFORE
     conversion — both are billing figures, so they bite on the currency the
     invoice is issued in, not on whatever the reader is browsing in. A
     one-unit office reads 25.000 OMR here, is quoted 25.000 OMR in the funnel
     and is billed 25.000 OMR by app.subscription_line_baisa: one number,
     three surfaces. The yearly line multiplies this by ten, landing on the
     same 250 / 2,500 OMR annual figures the invoice carries. The site quotes
     the list price only; above 100 units the caption invites an offer. */
  const rawMonthly = PRICE_OMR * units
  const atMinimum = rawMonthly < MIN_MONTHLY_OMR
  const atMaximum = rawMonthly > MAX_MONTHLY_OMR
  const monthlyAmount = convert(Math.min(Math.max(rawMonthly, MIN_MONTHLY_OMR), MAX_MONTHLY_OMR))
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
        value={[units === UNITS_MIN ? SLIDER_MIN : units]}
        min={SLIDER_MIN}
        max={SLIDER_MAX}
        step={SLIDER_STEP}
        onValueChange={(value) => setUnits(Math.max(UNITS_MIN, value[0] ?? UNITS_DEFAULT))}
        aria-label={t("slider.label")}
        className="mt-3 [&_[data-slot=slider-range]]:bg-ice [&_[data-slot=slider-thumb]]:border-ice"
      />
      <div className="text-muted-foreground mt-2 flex justify-between text-xs">
        <span dir="ltr">{UNITS_MIN}</span>
        <span dir="ltr">{SLIDER_MAX}+</span>
      </div>
      {/* the bill's two limits, named when they decide the figure, and the
          large-portfolio invitation above 100 units — space held for two
          lines so nothing moves as the caption changes */}
      <p aria-live="polite" className="text-muted-foreground mt-3 min-h-[2.6em] text-xs text-balance">
        {atMinimum ? t("caption.minimum") : null}
        {atMaximum ? t("caption.maximum") : null}
        {units > LARGE_PORTFOLIO_UNITS ? (
          <>
            {atMaximum ? " " : null}
            {t.rich("caption.large", {
              contact: (chunks) => (
                <Link href="/contact" className="text-foreground/85 underline underline-offset-4">
                  {chunks}
                </Link>
              ),
            })}
          </>
        ) : null}
      </p>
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
        <p className="text-eyebrow text-lumen">{eyebrow}</p>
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
          <p className="text-eyebrow text-lumen">{eyebrow}</p>
          <hr className="rule-shimmer rule-shimmer-animate mt-3 w-16" aria-hidden="true" />
          <h2 className="text-h2 mt-6">{title}</h2>
        </motion.div>

        {/* No glow behind the figure (founder, 2026-09-05, right after the
            seam lamp finally lit): with a real light above the stage, the
            halo behind the price read as a second, competing source. The
            number stands on the bare wool now. */}
        <div className="relative mt-16">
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
