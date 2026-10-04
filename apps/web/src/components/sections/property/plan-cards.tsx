"use client"

import * as React from "react"
import { motion, useInView } from "motion/react"
import { Check } from "lucide-react"

import { useTranslations } from "next-intl"

import { FreeInk } from "@/components/motion/free-ink"
import { useCurrency } from "@/lib/currency"
import { EASE } from "@/lib/motion"
import { PLAN_PRICES_OMR, YEARLY_PLAN_MONTHS } from "@/lib/pricing"
import { useReducedMotionSafe } from "@/lib/use-reduced-motion-safe"
import { cn } from "@/lib/utils"

/* What each plan lists, in the founder's order (the pricing doc, 0071). */
const FEATURES = {
  sales: ["f1", "f2", "f3", "f4", "f5", "f6", "f7"],
  rental: ["f1", "f2", "f3", "f4", "f5", "f6", "f7", "f8"],
} as const

type PlanKey = keyof typeof FEATURES

const GLYPH_STEP = 0.07

/**
 * A whole figure reads whole — "290", not "290.000" — and a converted one
 * keeps its decimals ("754.23"). Western digits in both locales, always.
 */
const trimWhole = (figure: string) => figure.replace(/\.0+$/, "")

/**
 * One glyph of a price condensing out of light — the pricing stage's own
 * signature, kept for the two plans: each glyph comes into focus in turn,
 * left to right, once the card is in view. Under reduced motion the figure
 * is simply there.
 */
function Glyph({ char, index, shown, reduced }: { char: string; index: number; shown: boolean; reduced: boolean }) {
  if (reduced) return <span className="inline-block">{char}</span>
  return (
    <motion.span
      initial={{ opacity: 0, y: 12, filter: "blur(16px)" }}
      animate={shown ? { opacity: 1, y: 0, filter: "blur(0px)" } : undefined}
      transition={{ delay: 0.15 + index * GLYPH_STEP, duration: 0.6, ease: EASE }}
      className="inline-block will-change-[filter]"
    >
      {char}
    </motion.span>
  )
}

/**
 * THE TWO PLANS (0071) — بيع العقارات and إدارة الأملاك, side by side, no
 * calculator: a flat price each, everything unlimited. The yearly figure
 * leads (ten months' price for twelve, said only as "two months free"),
 * the monthly one follows in brackets, and the features list what each
 * office gets. The figures convert to the visitor's display currency like
 * every price on the site; the invoice is in OMR.
 */
export function PlanCards() {
  const t = useTranslations("property.pricing")
  const { code, convert } = useCurrency()
  const reduced = useReducedMotionSafe()
  const ref = React.useRef<HTMLDivElement>(null)
  const shown = useInView(ref, { once: true, amount: 0.3 })
  /* the hand-drawn stroke under "two months free" waits for the figures,
     then draws itself once */
  const [inked, setInked] = React.useState(false)
  React.useEffect(() => {
    if (!shown) return
    const timer = window.setTimeout(() => setInked(true), 650)
    return () => window.clearTimeout(timer)
  }, [shown])

  const card = (plan: PlanKey) => {
    /* the yearly figure is ten of the SAME rounded monthly the reader sees,
       so the two reconcile exactly in every display currency */
    const monthly = convert(PLAN_PRICES_OMR[plan].monthly)
    const decimals = monthly.split(".")[1]?.length ?? 0
    const yearly = trimWhole((Number(monthly) * YEARLY_PLAN_MONTHS).toFixed(decimals))

    return (
      <article
        key={plan}
        aria-labelledby={`plan-${plan}`}
        className="glass relative flex h-full flex-col rounded-2xl p-6 text-start sm:p-8"
      >
        <h3 id={`plan-${plan}`} className="text-h3">
          {t(`plans.${plan}.name`)}
        </h3>
        <p className="text-muted-foreground mt-1 text-sm">{t(`plans.${plan}.for`)}</p>

        <p className="mt-8 flex items-baseline gap-2">
          <span className="sr-only">{`${yearly} ${code}`}</span>
          <span
            dir="ltr"
            aria-hidden="true"
            className="font-heading text-[clamp(3rem,6vw,4.25rem)] leading-none font-light"
          >
            {Array.from(yearly).map((char, index) => (
              <Glyph key={index} char={char} index={index} shown={shown} reduced={reduced} />
            ))}
          </span>
          <span className="text-muted-foreground text-lg">{code}</span>
        </p>
        <hr
          aria-hidden="true"
          className={cn("mt-4 w-16", shown && "rule-shimmer rule-shimmer-once")}
        />
        <p className="text-muted-foreground mt-4 text-sm">
          {t.rich("perYear", {
            free: (chunks) => (
              <FreeInk drawn={inked} reduced={reduced}>
                {chunks}
              </FreeInk>
            ),
          })}
        </p>
        <p className="text-muted-foreground mt-1 text-sm">
          {/* the figure and its code keep their order inside an Arabic line */}
          {t.rich("orMonthly", {
            amount: `${trimWhole(monthly)} ${code}`,
            m: (chunks) => (
              <span dir="ltr" className="whitespace-nowrap">
                {chunks}
              </span>
            ),
          })}
        </p>

        <ul className="border-border-subtle mt-6 flex flex-col gap-2.5 border-t pt-6 text-sm">
          {FEATURES[plan].map((feature) => (
            <li key={feature} className="flex items-start gap-2.5">
              <Check aria-hidden="true" className="text-ice mt-0.5 size-4 shrink-0" />
              <span className="text-foreground/90">{t(`plans.${plan}.${feature}`)}</span>
            </li>
          ))}
        </ul>
      </article>
    )
  }

  return (
    <div className="flex w-full flex-col items-center text-center">
      <p className="text-eyebrow text-lumen">{t("eyebrow")}</p>
      <hr className="rule-shimmer rule-shimmer-animate mt-3 w-16" aria-hidden="true" />
      <h2 className="text-h2 mt-6 text-balance">{t("title")}</h2>

      <div ref={ref} className="mt-14 grid w-full max-w-4xl items-stretch gap-5 md:grid-cols-2">
        {card("sales")}
        {card("rental")}
      </div>

      {/* under both (the doc): the free week, no card, the move done for you */}
      <p className="text-foreground/90 mt-8 text-sm text-balance">{t("trialLine")}</p>
    </div>
  )
}
