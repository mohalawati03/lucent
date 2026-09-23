"use client"

import * as React from "react"

import { useTranslations } from "next-intl"

import { BorderBeam } from "@/components/motion/border-beam"
import { FreeInk } from "@/components/motion/free-ink"
import { SilkVeil } from "@/components/motion/silk-veil"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Slider } from "@/components/ui/slider"
import { Link } from "@/i18n/navigation"
import { useReducedMotionSafe } from "@/lib/use-reduced-motion-safe"
import {
  UNITS_MIN,
  baisaToOmr,
  clampUnits,
  isBelowMinimum,
  totalBaisa,
  type PlanCycle,
} from "@/lib/checkout/plan"
import { cn } from "@/lib/utils"

const UNITS_DEFAULT = 100
const SLIDER_STEP = 1
/* The slider's own reach, NOT the validation ceiling: a track stretched to
   10,000 would spend 99% of itself on counts nobody has, and land a small
   office nowhere near its number. Past this, the visitor types. */
const SLIDER_MAX = 500

/** Eastern Arabic (٠-٩) and Extended Arabic-Indic (۰-۹) digits → ASCII. */
const normalizeDigits = (value: string) =>
  value
    .replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x0660))
    .replace(/[۰-۹]/g, (d) => String(d.charCodeAt(0) - 0x06f0))

/* the contact form's field spotlight, worn by the units input */
const inputClass =
  "h-11 bg-background/60 text-center transition-[color,box-shadow] focus-visible:border-ice focus-visible:ring-ice/25 focus-visible:shadow-[0_0_0_1px_var(--ice),0_0_18px_-4px_var(--glow-1)] dark:bg-input/20"

/**
 * Step one of the subscribe flow: the two cycles side by side as glass
 * cards (native radios underneath, so the keyboard gets grouping and arrow
 * keys for free), a portfolio-size control, and totals that follow the
 * count live. Every figure is derived from integer baisa — the PRICING
 * TRUTH lives in lib/checkout/plan.ts — and rendered as a literal
 * Western-digit string in both locales, dir="ltr" so "487.500" never
 * reorders under RTL.
 */
export function PlanChooser({
  initialPlan = "annual",
  initialUnits = UNITS_DEFAULT,
}: {
  /** The YEARLY cycle greets the visitor pre-chosen (founder, reversing
   *  the earlier nothing-selected rest); a deep link still restores its
   *  own plan, and null remains legal for any future resting state. */
  initialPlan?: PlanCycle | null
  initialUnits?: number
}) {
  const t = useTranslations("subscribe.plan")
  const reduced = useReducedMotionSafe()

  /* the hand stroke under "two months free" draws itself once the page has
     settled — a beat after mount, like a pen arriving at the card */
  const [inked, setInked] = React.useState(false)
  React.useEffect(() => {
    const timer = window.setTimeout(() => setInked(true), 350)
    return () => window.clearTimeout(timer)
  }, [])

  const [cycle, setCycle] = React.useState<PlanCycle | null>(initialPlan)
  /* which card the pointer is over — the beam runs on hover and must stay
     mounted into the click so its expansion starts where the light is */
  const [hovered, setHovered] = React.useState<PlanCycle | null>(null)
  const [units, setUnits] = React.useState(() => clampUnits(initialUnits))
  // the input's draft while typing — committed (and clamped) on blur, so a
  // half-typed "1" is never snapped to 10 mid-thought
  const [draft, setDraft] = React.useState<string | null>(null)

  const monthly = baisaToOmr(totalBaisa("monthly", units))
  const annualTotal = baisaToOmr(totalBaisa("annual", units))
  /* what the annual cycle actually saves at this count: twelve monthly
     invoices against the ten-month year, in integer baisa first so the
     figure reconciles exactly with the two cards above it */
  const savedYearly = baisaToOmr(totalBaisa("monthly", units) * 12 - totalBaisa("annual", units))

  const commitDraft = () => {
    if (draft === null) return
    const parsed = Number.parseInt(normalizeDigits(draft), 10)
    setUnits(Number.isFinite(parsed) ? clampUnits(parsed) : units)
    setDraft(null)
  }

  const setCount = (value: number) => {
    setUnits(clampUnits(value))
    setDraft(null)
  }

  /* one big figure inside a translated sentence: the message decides where
     the amount sits ("<f>487.500</f> OMR…" / "…ريال عماني"), the tag styles
     it. ONE fixed size for both cards (founder: no resizing while the
     slider moves, and the yearly figure must never crowd the card's edge —
     the 4xl yearly did at high counts). */
  const figure = (chunks: React.ReactNode) => (
    <span dir="ltr" className="font-heading text-foreground text-3xl font-light">
      {chunks}
    </span>
  )

  const card = (value: PlanCycle) => {
    const selected = cycle === value
    const annual = value === "annual"
    return (
      /* the wrapper exists for the BADGE: the label clips its overflow (the
         silk window and the beam need it), so the "Best value" marker
         straddling the top border - the pasted component's signature - has
         to hang from an unclipped parent */
      /* the hover LIFT lives on this wrapper, not the label, so the badge
         rises with the card as one object (founder: "make the effect of
         Best value also hover same as the card so it matches") */
      <div className="relative transition-transform duration-300 hover:-translate-y-1 motion-reduce:transition-none motion-reduce:hover:translate-y-0">
        {/* dark: --lumen turns pale there, so white text washed out
            (founder: "light on light") - the ink flips to the page's own
            dark ground instead, like the luminous button does */}
        {annual && (
          <span className="bg-lumen dark:text-background absolute -top-3 start-1/2 z-20 -translate-x-1/2 rounded-full px-3 py-1 text-xs font-medium whitespace-nowrap text-white shadow-[0_2px_10px_-2px_var(--glow-1)] rtl:translate-x-1/2">
            {t("annual.badge")}
          </span>
        )}
        <label
        onMouseEnter={() => setHovered(value)}
        onMouseLeave={() => setHovered(null)}
        className={cn(
          "glass relative flex h-full cursor-pointer flex-col overflow-hidden rounded-2xl p-6 transition-all duration-300 sm:p-8",
          "has-[:focus-visible]:ring-3 has-[:focus-visible]:ring-ring/50",
          /* the yearly card is WHITE (the card/paper token over the glass
             tint) so its drifting icy light has a clean ground (founder) */
          annual && "[--glass:var(--card)] dark:[--glass:oklch(0.26_0.018_252_/_42%)]",
          /* the LIFT moved up to the wrapper (it carries the badge too);
             hover on the card itself changes nothing but the beam */
          /* the chosen card: the expanded blue light IS the border - no
             static edge swap underneath it (founder, seventh pass). Only a
             soft glow for depth, and the ice edge solely where the beam
             cannot render (reduced motion). */
          selected &&
            "shadow-[0_0_28px_-10px_var(--glow-1)] motion-reduce:[--glass-edge:var(--ice)]"
        )}
      >
        {/* the yearly card is a WINDOW ONTO THE HERO (founder, after three
            misses: "look how the hero section is"). The silk canvas sizes
            its waves to its container, so a card-sized canvas shrank them
            into dense ripples that read nothing like the homepage. The
            canvas now believes it is dressing a full first viewport
            (80x56rem) and the card crops a corner of it - the same huge
            soft sheets over the same warm ground, at the hero's own
            scale. */}
        {annual && (
          <span
            aria-hidden="true"
            /* opacity-65: the silk paints its own warm hero base edge to
               edge, which buried the card's white ground - letting the
               white breathe through cools the sheets toward ice and
               lightens the whole card (founder: "a little white background
               ... and icy blue color instead") */
            className="pointer-events-none absolute inset-0 overflow-hidden rounded-[inherit] opacity-25 dark:opacity-15"
          >
            <span className="absolute -top-64 -left-40 block h-[56rem] w-[80rem]">
              <SilkVeil plain />
            </span>
          </span>
        )}
        {/* always mounted, FADED in and out (founder: the hover change must
            arrive and leave smoothly, never suddenly) — and because the
            same instance persists from hover into the click, the selection
            expansion starts from wherever the light happens to be. z-10 so
            the ring rides ABOVE the yearly silk. */}
        <BorderBeam
          expanded={selected}
          className={cn(
            "z-10 transition-opacity duration-500",
            hovered === value || selected ? "opacity-100" : "opacity-0"
          )}
        />
        <input
          type="radio"
          name="plan-cycle"
          value={value}
          checked={selected}
          onChange={() => setCycle(value)}
          className="sr-only"
        />
        {/* the title row as the founder settled it: "Two months free" back
            at the top-right in its hand-inked dress (the relocation
            experiment was reversed at his word) */}
        <span className="relative flex flex-wrap items-center justify-between gap-2">
          <span className="text-h3">{t(`${value}.title`)}</span>
          {annual && (
            <span className="text-sm">
              <FreeInk drawn={inked} reduced={reduced} delay={0.4}>
                {t("annual.free")}
              </FreeInk>
            </span>
          )}
        </span>
        {/* the one-line character of the cycle — the pasted component's
            CardDescription, in the house voice */}
        <span className="text-muted-foreground relative mt-1 block text-sm">
          {t(`${value}.blurb`)}
        </span>
        <span className="text-muted-foreground relative mt-4 block text-sm">
          {t(`${value}.perUnit`)}
        </span>
        {/* the minimum, said OUT LOUD the moment it decides the price — a
            small office must never multiply 0.650 by its unit count, believe
            the answer, and meet a different figure at payment. Under 8 units
            the floor is what the total above already shows; from 8 up
            (5.200) the per-unit rate takes over and this line disappears. */}
        {isBelowMinimum(value, units) && (
          <span className="text-muted-foreground relative mt-1 block text-xs">
            {t(`${value}.minimum`)}
          </span>
        )}
        <span className="text-muted-foreground relative mt-5 block text-sm whitespace-nowrap">
          {t.rich(`${value}.total`, {
            amount: value === "monthly" ? monthly : annualTotal,
            f: figure,
          })}
        </span>
        {annual ? (
          /* the arithmetic spelled out: what two months free actually saves
             at THIS unit count, following the slider live — plain lumen,
             the design the founder asked back */
          <span className="text-lumen relative mt-2 block text-sm font-medium">
            {t("annual.saves", { amount: savedYearly })}
          </span>
        ) : (
          /* the monthly card RESERVES this row invisibly, so both cards'
             closing paragraphs start on the same line (founder: "start and
             end on same place so its clean") */
          <span aria-hidden="true" className="invisible relative mt-2 block text-sm font-medium">
            {t("annual.saves", { amount: savedYearly })}
          </span>
        )}
        {/* the quiet paragraph, restored (founder: "no bullet points, i
            feel a small paragraph like before is better") */}
        <span className="text-muted-foreground relative mt-4 block text-xs leading-relaxed">
          {t(`${value}.note`)}
        </span>
        </label>
      </div>
    )
  }

  return (
    <div>
      <fieldset>
        <legend className="sr-only">{t("cycleLabel")}</legend>
        <div className="grid gap-4 sm:grid-cols-2 sm:gap-5">
          {card("monthly")}
          {card("annual")}
        </div>
      </fieldset>

      {/* the portfolio-size control — the number the whole page turns on */}
      <div className="glass mt-5 rounded-2xl p-6 sm:p-8">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <label htmlFor="subscribe-units" className="text-sm font-medium">
            {t("units.label")}
          </label>
          <Input
            id="subscribe-units"
            dir="ltr"
            inputMode="numeric"
            autoComplete="off"
            value={draft ?? String(units)}
            onChange={(event) => setDraft(event.target.value)}
            onBlur={commitDraft}
            onKeyDown={(event) => {
              if (event.key === "Enter") commitDraft()
            }}
            aria-describedby="subscribe-units-hint"
            className={cn(inputClass, "w-24")}
          />
        </div>
        <Slider
          value={[units]}
          min={UNITS_MIN}
          max={SLIDER_MAX}
          step={SLIDER_STEP}
          onValueChange={(value) => setCount(value[0] ?? UNITS_DEFAULT)}
          aria-label={t("units.label")}
          className="mt-5 [&_[data-slot=slider-range]]:bg-ice [&_[data-slot=slider-thumb]]:border-ice"
        />
        <div className="text-muted-foreground mt-2 flex justify-between text-xs">
          <span dir="ltr">{UNITS_MIN}</span>
          <span dir="ltr">{SLIDER_MAX}+</span>
        </div>
        <p id="subscribe-units-hint" className="text-muted-foreground mt-4 text-xs">
          {t("units.hint")}
        </p>
        {/* the honest quiet line: counts are re-checked on the 1st */}
        <p className="text-muted-foreground mt-1.5 text-xs">{t("recheck")}</p>
      </div>

      {/* one live region for both totals, so a screen reader hears the
          arithmetic without either card shouting on every slider tick */}
      <p aria-live="polite" className="sr-only">
        {t("srTotals", { count: String(units), monthly, annual: annualTotal })}
      </p>

      <div className="mt-10 text-center">
        {/* phones: the funnel's one action goes full width, like the submit
            buttons on the two steps after it; sm restores the pill. The
            header CTA's quiet pulse rides along — same invitation, same
            breath. */}
        {cycle ? (
          <span className="cta-pulse block rounded-full sm:inline-flex sm:w-auto">
            <Button variant="luminous" size="xl" className="w-full sm:w-auto" asChild>
              <Link
                href={{
                  pathname: "/subscribe/details",
                  query: { plan: cycle, units: String(units) },
                }}
              >
                {t("continue")}
              </Link>
            </Button>
          </span>
        ) : (
          /* nothing chosen yet (the resting default): the action waits,
             visibly present but quiet, until a cycle is picked */
          <Button variant="luminous" size="xl" className="w-full sm:w-auto" disabled>
            {t("continue")}
          </Button>
        )}
      </div>
    </div>
  )
}
