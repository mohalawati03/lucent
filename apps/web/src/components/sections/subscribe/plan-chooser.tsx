"use client"

import * as React from "react"

import { useTranslations } from "next-intl"

import { BorderBeam } from "@/components/motion/border-beam"
import { FreeInk } from "@/components/motion/free-ink"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Slider } from "@/components/ui/slider"
import { Link } from "@/i18n/navigation"
import { useReducedMotionSafe } from "@/lib/use-reduced-motion-safe"
import {
  UNITS_MAX,
  UNITS_MIN,
  baisaToOmr,
  clampUnits,
  totalBaisa,
  type PlanCycle,
} from "@/lib/checkout/plan"
import { cn } from "@/lib/utils"

const UNITS_DEFAULT = 100
const SLIDER_STEP = 10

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
  initialPlan = "monthly",
  initialUnits = UNITS_DEFAULT,
}: {
  initialPlan?: PlanCycle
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

  const [cycle, setCycle] = React.useState<PlanCycle>(initialPlan)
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
     it — the yearly figure stands a step taller, and both step DOWN as the
     slider grows the number so the sentence never breaks onto a second
     line (founder: the two-line wrap at high unit counts) */
  const figure = (large: boolean, amount: string) => {
    const long = amount.length > 8
    const render = (chunks: React.ReactNode) => (
      <span
        dir="ltr"
        className={cn(
          "font-heading text-foreground font-light",
          large
            ? long
              ? "text-2xl sm:text-3xl"
              : "text-4xl"
            : long
              ? "text-2xl sm:text-3xl"
              : "text-3xl"
        )}
      >
        {chunks}
      </span>
    )
    return render
  }

  const card = (value: PlanCycle) => {
    const selected = cycle === value
    const annual = value === "annual"
    return (
      <label
        onMouseEnter={() => setHovered(value)}
        onMouseLeave={() => setHovered(null)}
        className={cn(
          "glass relative flex cursor-pointer flex-col overflow-hidden rounded-2xl p-6 transition-all duration-300 sm:p-8",
          "has-[:focus-visible]:ring-3 has-[:focus-visible]:ring-ring/50",
          /* ONE hover, worn by both cards alike (founder): the card LIFTS
             like the site's other cards, the edge wakes, a glow gathers -
             and the beam below starts its run */
          "hover:-translate-y-1 hover:[--glass-edge:var(--ice)] hover:shadow-[0_0_24px_-12px_var(--glow-1)] motion-reduce:transition-none motion-reduce:hover:translate-y-0",
          /* the chosen card: the beam expands into a FULL lit border (the
             static edge-swap is gone - founder); these classes stay as the
             reduced-motion fallback and the glow beneath the light */
          selected && "[--glass-edge:var(--ice)] shadow-[0_0_28px_-10px_var(--glow-1)]"
        )}
      >
        {/* mounted through hover AND selection so the expansion starts
            from wherever the traveling light happens to be at the click */}
        {(hovered === value || selected) && (
          <BorderBeam expanded={selected} borderWidth={selected ? 2 : 1.5} />
        )}
        {/* the yearly card's ONE resting distinction: the aurora drifting
            quietly inside the glass (founder: "add the aurora one on it
            perhaps on background") */}
        {annual && <span aria-hidden="true" className="aurora-wash" />}
        <input
          type="radio"
          name="plan-cycle"
          value={value}
          checked={selected}
          onChange={() => setCycle(value)}
          className="sr-only"
        />
        <span className="relative flex flex-wrap items-center justify-between gap-2">
          <span className="text-h3">{t(`${value}.title`)}</span>
          {/* the monthly card's corner dot is gone (founder) — selection is
              already told by the edge, the glow and the traveling beam */}
          {annual && (
            /* the pill is gone (founder: "doesnt look like AI pill") — the
               claim is HAND-MARKED instead: ink text over the same drawn
               lumen stroke the pricing stage signs with */
            <span className="text-sm">
              <FreeInk drawn={inked} reduced={reduced} delay={0.4}>
                {t("annual.free")}
              </FreeInk>
            </span>
          )}
        </span>
        <span className="text-muted-foreground relative mt-1.5 block text-sm">
          {t(`${value}.perUnit`)}
        </span>
        <span className="text-muted-foreground relative mt-6 block text-sm whitespace-nowrap">
          {t.rich(`${value}.total`, {
            amount: value === "monthly" ? monthly : annualTotal,
            f: figure(annual, value === "monthly" ? monthly : annualTotal),
          })}
        </span>
        {annual && (
          /* the arithmetic spelled out: what two months free actually saves
             at THIS unit count, following the slider live */
          <span className="text-lumen relative mt-2 block text-sm font-medium">
            {t("annual.saves", { amount: savedYearly })}
          </span>
        )}
        <span className="text-muted-foreground relative mt-2 block text-xs leading-relaxed">
          {t(`${value}.note`)}
        </span>
      </label>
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
          max={UNITS_MAX}
          step={SLIDER_STEP}
          onValueChange={(value) => setCount(value[0] ?? UNITS_DEFAULT)}
          aria-label={t("units.label")}
          className="mt-5 [&_[data-slot=slider-range]]:bg-ice [&_[data-slot=slider-thumb]]:border-ice"
        />
        <div className="text-muted-foreground mt-2 flex justify-between text-xs">
          <span dir="ltr">{UNITS_MIN}</span>
          <span dir="ltr">{UNITS_MAX}</span>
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
      </div>
    </div>
  )
}
