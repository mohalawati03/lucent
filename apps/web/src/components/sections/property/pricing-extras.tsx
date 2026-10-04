"use client"

import * as React from "react"
import { useTranslations } from "next-intl"

import { Slider } from "@/components/ui/slider"
import { useCurrency } from "@/lib/currency"
import {
  MAX_MONTHLY_OMR,
  MIN_MONTHLY_OMR,
  PROPERTY_PRICE_OMR as PRICE_OMR,
  YEARLY_PLAN_MONTHS,
} from "@/lib/pricing"

/* The pricing update's second calculator input (founder doc §6): archived
   units, which visibly compute to zero — "that zero is the selling point, so
   show it rather than hiding the field". It sits under the price stage, not
   inside it: the stage's sticky choreography was tuned over many rounds and
   a second slider would crowd it on short phones. */
const ARCHIVED_DEFAULT = 100
const ARCHIVED_MAX = 2000

export function ArchivedProof() {
  const t = useTranslations("property.pricing.archived")
  const { code, convert } = useCurrency()
  const [archived, setArchived] = React.useState(ARCHIVED_DEFAULT)

  return (
    <div className="glass mx-auto w-full max-w-md rounded-2xl px-6 py-5 text-center">
      <div className="text-muted-foreground flex items-center justify-between text-sm">
        <span>{t("label")}</span>
        <span dir="ltr">{t("units", { count: String(archived) })}</span>
      </div>
      <Slider
        value={[archived]}
        min={0}
        max={ARCHIVED_MAX}
        step={10}
        onValueChange={(value) => setArchived(value[0] ?? ARCHIVED_DEFAULT)}
        aria-label={t("label")}
        className="mt-3 [&_[data-slot=slider-range]]:bg-ice [&_[data-slot=slider-thumb]]:border-ice"
      />
      <p className="mt-5 flex items-baseline justify-center gap-2" aria-live="polite">
        <span dir="ltr" className="font-heading text-[2.25rem] leading-none font-light">
          +{convert(0)}
        </span>
        <span className="text-muted-foreground">{code}</span>
      </p>
      <p className="text-muted-foreground mt-2 text-sm text-balance">{t("caption")}</p>
    </div>
  )
}

/* The worked examples (doc §6), at today's figures: the 15 OMR minimum, the
   250 OMR maximum, the yearly plan at ten months. Converted for display like
   the stage above it; archived units never move a figure. */
const EXAMPLES: [active: number, archived: number][] = [
  [10, 0],
  [40, 60],
  [60, 100],
  [100, 200],
  [0, 500],
]

export function PricingExamples() {
  const t = useTranslations("property.pricing.examples")
  const { code, convert } = useCurrency()

  return (
    <div className="glass mx-auto w-full max-w-2xl rounded-2xl px-4 py-5 sm:px-6">
      <p className="font-heading text-base font-medium">{t("title")}</p>
      <div className="mt-4 overflow-x-auto">
        <table className="w-full text-sm">
          <thead>
            <tr className="text-muted-foreground border-border/60 border-b">
              <th className="py-2 pe-3 text-start font-normal">{t("active")}</th>
              <th className="py-2 pe-3 text-start font-normal">{t("archived")}</th>
              <th className="py-2 pe-3 text-end font-normal">{t("monthly")}</th>
              <th className="py-2 text-end font-normal">{t("yearly")}</th>
            </tr>
          </thead>
          <tbody>
            {EXAMPLES.map(([active, archived]) => {
              const raw = active * PRICE_OMR
              const floored = raw < MIN_MONTHLY_OMR
              const monthly = convert(Math.min(Math.max(raw, MIN_MONTHLY_OMR), MAX_MONTHLY_OMR))
              const decimals = monthly.split(".")[1]?.length ?? 0
              const yearly = (Number(monthly) * YEARLY_PLAN_MONTHS).toFixed(decimals)
              return (
                <tr key={`${active}-${archived}`} className="border-border/40 border-b last:border-0">
                  {/* the direction sits on the figures, never on the cells:
                      a dir="ltr" cell flips its own text-start in Arabic */}
                  <td className="py-2.5 pe-3 text-start tabular-nums">
                    <span dir="ltr">{active}</span>
                  </td>
                  <td className="text-muted-foreground py-2.5 pe-3 text-start tabular-nums">
                    <span dir="ltr">{archived}</span>
                  </td>
                  <td className="py-2.5 pe-3 text-end">
                    <span dir="ltr" className="whitespace-nowrap tabular-nums">
                      {monthly} {code}
                    </span>
                    {floored ? <span className="text-muted-foreground block text-xs">{t("minimum")}</span> : null}
                  </td>
                  <td className="py-2.5 text-end">
                    <span dir="ltr" className="whitespace-nowrap tabular-nums">
                      {yearly} {code}
                    </span>
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
      <p className="text-muted-foreground mt-3 text-xs text-balance">{t("note")}</p>
    </div>
  )
}
