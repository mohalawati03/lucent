"use client"

import * as React from "react"

import { useTranslations } from "next-intl"

import { BorderBeam } from "@/components/motion/border-beam"
import { FreeInk } from "@/components/motion/free-ink"
import { SilkVeil } from "@/components/motion/silk-veil"
import { Button } from "@/components/ui/button"
import { Link } from "@/i18n/navigation"
import { useReducedMotionSafe } from "@/lib/use-reduced-motion-safe"
import {
  annualSavingBaisa,
  baisaToOmr,
  PLAN_KEYS,
  totalBaisa,
  type PlanCycle,
  type PlanKey,
} from "@/lib/checkout/plan"
import { cn } from "@/lib/utils"

/**
 * Step one of the subscribe flow: the two cycles side by side as glass
 * cards (native radios underneath, so the keyboard gets grouping and arrow
 * keys for free), the plan — an office that sells, or one that manages
 * rentals (0071) — and figures that follow the plan live. Every figure is
 * derived from integer baisa — the PRICING TRUTH lives in
 * lib/checkout/plan.ts — and rendered as a literal Western-digit string in
 * both locales, dir="ltr" so "490.000" never reorders under RTL. The free
 * week is the first way in; paying now is the second.
 */
export function PlanChooser({
  initialCycle = "annual",
  initialPlan = "rental",
}: {
  /** The YEARLY cycle greets the visitor pre-chosen (founder, reversing
   *  the earlier nothing-selected rest); a deep link still restores its
   *  own cycle, and null remains legal for any future resting state. */
  initialCycle?: PlanCycle | null
  initialPlan?: PlanKey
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

  const [cycle, setCycle] = React.useState<PlanCycle | null>(initialCycle)
  /* which card the pointer is over — the beam runs on hover and must stay
     mounted into the click so its expansion starts where the light is */
  const [hovered, setHovered] = React.useState<PlanCycle | null>(null)
  const [plan, setPlan] = React.useState<PlanKey>(initialPlan)

  const monthly = baisaToOmr(totalBaisa(plan, "monthly"))
  const annualTotal = baisaToOmr(totalBaisa(plan, "annual"))
  /* what the annual cycle saves on this plan: twelve monthly invoices
     against the ten-month year, in integer baisa first so the figure
     reconciles exactly with the two cards above it */
  const savedYearly = baisaToOmr(annualSavingBaisa(plan))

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
        {/* the plan the figure below is for — it follows the choice under
            the cards, the way the unit count once did */}
        <span className="text-muted-foreground relative mt-4 block text-sm">
          {t(`plans.${plan}.name`)}
        </span>
        <span className="text-muted-foreground relative mt-5 block text-sm whitespace-nowrap">
          {t.rich(`${value}.total`, {
            amount: value === "monthly" ? monthly : annualTotal,
            f: figure,
          })}
        </span>
        {annual ? (
          /* the arithmetic spelled out: what two months free actually saves
             on THIS plan, following the plan choice live — plain lumen, the
             design the founder asked back */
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

      {/* the plan — the choice the whole page turns on (0071): an office
          that sells, or one that manages rentals for owners. Native radios
          under the labels, the same way the cycle cards are built. */}
      <fieldset className="glass mt-5 rounded-2xl p-6 sm:p-8">
        <legend className="sr-only">{t("planLabel")}</legend>
        <p aria-hidden="true" className="text-sm font-medium">
          {t("planLabel")}
        </p>
        <div className="mt-4 grid gap-3 sm:grid-cols-2">
          {PLAN_KEYS.map((key) => (
            <label
              key={key}
              className={cn(
                "bg-background/40 relative flex cursor-pointer flex-col rounded-xl border p-4 transition-[border-color,box-shadow] duration-300 dark:bg-input/20",
                "has-[:focus-visible]:ring-3 has-[:focus-visible]:ring-ring/50",
                plan === key
                  ? "border-ice shadow-[0_0_18px_-6px_var(--glow-1)]"
                  : "border-input hover:border-ice/60"
              )}
            >
              <input
                type="radio"
                name="plan-key"
                value={key}
                checked={plan === key}
                onChange={() => setPlan(key)}
                className="sr-only"
              />
              <span className="font-medium">{t(`plans.${key}.name`)}</span>
              <span className="text-muted-foreground mt-1 text-sm">{t(`plans.${key}.for`)}</span>
              <span className="text-muted-foreground mt-3 text-sm tabular-nums">
                {t("plans.price", {
                  month: baisaToOmr(totalBaisa(key, "monthly")),
                  year: baisaToOmr(totalBaisa(key, "annual")),
                })}
              </span>
            </label>
          ))}
        </div>
        <p className="text-muted-foreground mt-4 text-xs">{t("plans.hint")}</p>
        {/* the free week, said where the choice is made */}
        <p className="text-muted-foreground mt-1.5 text-xs">{t("trialNote")}</p>
      </fieldset>

      {/* one live region for both totals, so a screen reader hears the
          figures change with the plan without either card shouting */}
      <p aria-live="polite" className="sr-only">
        {t("srTotals", { plan: t(`plans.${plan}.name`), monthly, annual: annualTotal })}
      </p>

      <div className="mt-10 text-center">
        {/* phones: the funnel's one action goes full width, like the submit
            buttons on the two steps after it; sm restores the pill. The
            header CTA's quiet pulse rides along — same invitation, same
            breath. */}
        {cycle ? (
          <div className="flex flex-col items-center gap-3 sm:flex-row sm:justify-center">
            {/* the free week first (0071): seven days, no card */}
            <span className="cta-pulse block w-full rounded-full sm:inline-flex sm:w-auto">
              <Button variant="luminous" size="xl" className="w-full sm:w-auto" asChild>
                <Link
                  href={{
                    pathname: "/subscribe/details",
                    query: { plan, cycle, trial: "1" },
                  }}
                >
                  {t("startTrial")}
                </Link>
              </Button>
            </span>
            <Button variant="outline" size="xl" className="w-full sm:w-auto" asChild>
              <Link
                href={{
                  pathname: "/subscribe/details",
                  query: { plan, cycle },
                }}
              >
                {t("payNow")}
              </Link>
            </Button>
          </div>
        ) : (
          /* nothing chosen yet (the resting default): the action waits,
             visibly present but quiet, until a cycle is picked */
          <Button variant="luminous" size="xl" className="w-full sm:w-auto" disabled>
            {t("startTrial")}
          </Button>
        )}
      </div>
    </div>
  )
}
