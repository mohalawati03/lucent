"use client"

import * as React from "react"

import { useTranslations } from "next-intl"

import { Input } from "@/components/ui/input"
import { Slider } from "@/components/ui/slider"
import { useCurrency } from "@/lib/currency"
import {
  UNITS_MAX,
  formatBaisa,
  quoteBaisa,
  quoteIsAtMinimum,
} from "@/lib/checkout/plan"
import { cn } from "@/lib/utils"

const MODULES = ["rental", "sales", "both"] as const
type Module = (typeof MODULES)[number]

/* the spec's starting office (§7.3): 60 active, 50 archived */
const ACTIVE_DEFAULT = 60
const ARCHIVED_DEFAULT = 50
/* the sliders' reach, not the ceiling: past it, the visitor types */
const SLIDER_MAX = 1000

/** Eastern Arabic (٠-٩) and Extended Arabic-Indic (۰-۹) digits → ASCII. */
const normalizeDigits = (value: string) =>
  value
    .replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x0660))
    .replace(/[۰-۹]/g, (d) => String(d.charCodeAt(0) - 0x06f0))

const clampCount = (value: number) => Math.min(UNITS_MAX, Math.max(0, Math.round(value)))

/* the subscribe page's units field, in the same spotlight */
const inputClass =
  "h-10 w-24 bg-background/60 text-center transition-[color,box-shadow] focus-visible:border-ice focus-visible:ring-ice/25 dark:bg-input/20"

function CountControl({
  id,
  label,
  hint,
  value,
  onChange,
}: {
  id: string
  label: string
  hint: string
  value: number
  onChange: (value: number) => void
}) {
  /* the field's draft while typing, committed on blur or Enter — a half-typed
     number is never snapped mid-thought */
  const [draft, setDraft] = React.useState<string | null>(null)

  const commit = () => {
    if (draft === null) return
    const parsed = Number.parseInt(normalizeDigits(draft), 10)
    onChange(Number.isFinite(parsed) ? clampCount(parsed) : value)
    setDraft(null)
  }

  return (
    <div>
      <div className="flex items-center justify-between gap-4">
        <div className="min-w-0">
          <label htmlFor={id} className="text-sm font-medium">
            {label}
          </label>
          <p id={`${id}-hint`} className="text-muted-foreground text-xs">
            {hint}
          </p>
        </div>
        <Input
          id={id}
          dir="ltr"
          inputMode="numeric"
          autoComplete="off"
          value={draft ?? String(value)}
          onChange={(event) => setDraft(event.target.value)}
          onBlur={commit}
          onKeyDown={(event) => {
            if (event.key === "Enter") commit()
          }}
          aria-describedby={`${id}-hint`}
          className={inputClass}
        />
      </div>
      <Slider
        value={[Math.min(value, SLIDER_MAX)]}
        min={0}
        max={SLIDER_MAX}
        step={1}
        onValueChange={(next) => {
          onChange(clampCount(next[0] ?? 0))
          setDraft(null)
        }}
        aria-label={label}
        className="mt-4 [&_[data-slot=slider-range]]:bg-ice [&_[data-slot=slider-thumb]]:border-ice"
      />
    </div>
  )
}

/**
 * The pricing calculator (spec §7.3): active and archived units, and the
 * modules — which change the words, never the price, because nothing in
 * Lucent is gated by module. Every figure is the integer-baisa quote the
 * checkout and the invoice share (lib/checkout/plan.ts ← 0051), with the
 * minimum bill named whenever it is the thing deciding the number.
 */
export function PricingCalculator() {
  const t = useTranslations("pricing.calculator")
  const { code, convert } = useCurrency()

  const [module, setModule] = React.useState<Module>("both")
  const [active, setActive] = React.useState(ACTIVE_DEFAULT)
  const [archived, setArchived] = React.useState(ARCHIVED_DEFAULT)

  const monthly = quoteBaisa("monthly", active, archived)
  const yearly = quoteBaisa("annual", active, archived)
  const saving = monthly * 12 - yearly
  const atMinimum = quoteIsAtMinimum("monthly", active, archived)
  const perUnitMonthly = active * 650 + archived * 100

  /* the visitor's display currency, as an approximation under the OMR
     figure (invoices are always in rials). The line keeps the page's
     alignment; only the figure inside it is held left-to-right. */
  const approx = (baisa: number) => {
    if (code === "OMR") return null
    const [whole, decimals] = convert(baisa / 1000).split(".")
    const grouped = whole.replace(/\B(?=(\d{3})+(?!\d))/g, ",") + (decimals ? `.${decimals}` : "")
    return (
      <span className="text-muted-foreground mt-1 block text-xs">
        <span dir="ltr">{t("approx", { amount: grouped, code })}</span>
      </span>
    )
  }

  return (
    <div className="glass mx-auto mt-12 w-full max-w-4xl rounded-3xl p-6 sm:p-10">
      <fieldset>
        <legend className="text-sm font-medium">{t("module.label")}</legend>
        <div className="bg-muted/60 mt-3 inline-flex rounded-full p-1">
          {MODULES.map((value) => (
            <label
              key={value}
              className={cn(
                "cursor-pointer rounded-full px-4 py-1.5 text-sm transition-colors",
                "has-[:focus-visible]:ring-ring/50 has-[:focus-visible]:ring-2",
                module === value
                  ? "bg-card text-foreground shadow-sm"
                  : "text-muted-foreground hover:text-foreground"
              )}
            >
              <input
                type="radio"
                name="pricing-module"
                value={value}
                checked={module === value}
                onChange={() => setModule(value)}
                className="sr-only"
              />
              {t(`module.${value}`)}
            </label>
          ))}
        </div>
        <p className="text-muted-foreground mt-2 text-xs">{t("moduleNote")}</p>
      </fieldset>

      <div className="mt-8 grid gap-8 md:grid-cols-2 md:gap-10">
        <CountControl
          id="calc-active"
          label={t("active.label")}
          hint={t(`active.hint.${module}`)}
          value={active}
          onChange={setActive}
        />
        <CountControl
          id="calc-archived"
          label={t("archived.label")}
          hint={t("archived.hint")}
          value={archived}
          onChange={setArchived}
        />
      </div>

      <div className="border-border/70 mt-10 grid gap-6 border-t pt-8 sm:grid-cols-2">
        <div>
          <p className="text-muted-foreground text-sm">{t("monthly")}</p>
          <p className="mt-1 flex items-baseline gap-2">
            <span dir="ltr" className="font-heading text-4xl font-light sm:text-5xl">
              {formatBaisa(monthly)}
            </span>
            <span className="text-muted-foreground text-sm">{t("currency")}</span>
          </p>
          {approx(monthly)}
        </div>
        <div>
          <p className="text-muted-foreground text-sm">
            {t("yearly")} · <span className="text-lumen">{t("yearlyNote")}</span>
          </p>
          <p className="mt-1 flex items-baseline gap-2">
            <span dir="ltr" className="font-heading text-4xl font-light sm:text-5xl">
              {formatBaisa(yearly)}
            </span>
            <span className="text-muted-foreground text-sm">{t("currency")}</span>
          </p>
          {approx(yearly)}
        </div>
      </div>

      <div className="mt-6 space-y-2 text-sm">
        <p className="text-muted-foreground">
          {/* only the arithmetic is held left-to-right; the words around it
              keep the page's direction, so Arabic reads the sum, then
              "ريال عماني شهريًا", in its natural order */}
          {t.rich("breakdown", {
            active: active.toLocaleString("en-US"),
            archived: archived.toLocaleString("en-US"),
            total: formatBaisa(perUnitMonthly),
            m: (chunks) => (
              <span dir="ltr" className="inline-block">
                {chunks}
              </span>
            ),
          })}
        </p>
        {saving > 0 ? (
          <p className="text-lumen font-medium">{t("save", { amount: formatBaisa(saving) })}</p>
        ) : null}
        {atMinimum ? (
          <p className="border-amber/40 bg-amber/10 text-foreground rounded-lg border px-3 py-2">
            {t("minimum")}
          </p>
        ) : null}
      </div>

      <p aria-live="polite" className="sr-only">
        {t("sr", { monthly: formatBaisa(monthly), yearly: formatBaisa(yearly) })}
      </p>
    </div>
  )
}
