"use client"

import { useTranslations } from "next-intl"

import { Label } from "@/components/ui/label"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { QUIET_SELECT_TRIGGER, SelectMenu } from "@/components/ui/select-menu"
import { cn } from "@/lib/utils"
import {
  DISPLAY_CURRENCIES,
  convertMinorIndicative,
  formatDisplayAmount,
  indicativeRate,
  isDisplayCurrency,
  useDisplayCurrency,
  type DisplayCurrency,
} from "@/lib/display-currency"

/**
 * The display-currency preview (founder note 75), beside the locked ledger
 * currency it deliberately does not touch. The ledger stays in its recorded
 * code — that lock is correct and the card above this one explains it — but
 * an owner may still want to KNOW roughly what a rent means in dirhams or
 * dollars. So: a small select, a per-device choice, and a worked example right
 * here on the card, converted at a fixed indicative rate and saying so.
 *
 * No server action and no column: the choice lives in localStorage
 * (lib/display-currency.ts says why), so this card is a client island with no
 * form around it and nothing here can write to the organisation row.
 */
export const DisplayCurrencyCard = ({
  baseCurrency,
  baseExponent,
}: {
  /** The ledger's own code and exponent, exactly as recorded on the org row. */
  baseCurrency: string
  baseExponent: number
}) => {
  const t = useTranslations("property.settings.org")
  const [choice, setChoice] = useDisplayCurrency()

  // The sentinel keeps Radix happy (an item value may not be empty) and keeps
  // "no conversion" a real, pickable first row rather than a cleared state.
  const LEDGER = "ledger"

  // A target equal to the ledger code is the same as no choice at all.
  const target: DisplayCurrency | null =
    choice !== null && choice !== baseCurrency ? choice : null

  // A worked example beats a rate table: one honest ledger figure, converted.
  // 1,250 major units — a realistic Omani rent — in the ledger's minor units.
  const sampleMinor = 1250 * 10 ** baseExponent
  const converted =
    target === null
      ? null
      : convertMinorIndicative(sampleMinor, baseCurrency, baseExponent, target)
  const rate = target === null ? null : indicativeRate(baseCurrency, target)

  const baseLabel = isDisplayCurrency(baseCurrency)
    ? formatDisplayAmount(sampleMinor / 10 ** baseExponent, baseCurrency)
    : `${baseCurrency} ${sampleMinor / 10 ** baseExponent}`

  return (
    // FLAT (founder note 40): a settings card is a borderless plane on the canvas — the shadow the ui Card ships is silenced in both palettes, nothing else about the dress changes.
    <Card className="[--card-spacing:--spacing(6)] shadow-none">
      <CardHeader>
        <CardTitle className="text-sm">{t("displayCurrencyTitle")}</CardTitle>
        {/* The ledger lock note stays where it is; this card repeats the one
            fact that keeps the two from being confused: the preview changes
            nothing about what is recorded. */}
        <p className="text-xs text-muted-foreground">
          {t("displayCurrencyNote", { code: baseCurrency })}
        </p>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="display_currency">{t("displayCurrencyLabel")}</Label>
          <SelectMenu
            id="display_currency"
            value={choice ?? LEDGER}
            onValueChange={(next) => {
              // The sentinel unwrapped here and nowhere else, so "ledger" can
              // never leak into the store as if it were a currency code.
              if (next === LEDGER) setChoice(null)
              else if (isDisplayCurrency(next)) setChoice(next)
            }}
            options={[
              { value: LEDGER, label: t("displayCurrencyLedger", { code: baseCurrency }) },
              ...DISPLAY_CURRENCIES.filter((code) => code !== baseCurrency).map(
                (code) => ({ value: code, label: code })
              ),
            ]}
            /* THE QUIET DRESS, from the primitive that defines it: ground
               fill, the border-border hairline (note 42), and NO HOVER COLOUR
               (note 32a — the founder's word: the background is identical on
               hover, only the caret and the text may respond). The three
               currency and language dropdowns share one constant now, which
               is the only way they stop drifting apart. Width stays here:
               that is layout, not the dress. */
            className={cn(QUIET_SELECT_TRIGGER, "max-w-64")}
          />
          <p className="text-xs text-muted-foreground">{t("displayCurrencyDevice")}</p>
        </div>

        {target !== null && converted !== null && rate !== null && (
          <div className="flex flex-col gap-1">
            {/* Each amount is one contiguous Latin run ("USD 3,251.00"), which
                the bidi algorithm keeps intact inside an Arabic sentence. */}
            <p className="text-sm text-foreground">
              {t("displayCurrencySample", {
                base: baseLabel,
                converted: formatDisplayAmount(converted, target),
              })}
            </p>
            <p className="text-xs text-muted-foreground">
              {t("displayCurrencyRate", {
                code: baseCurrency,
                rate: new Intl.NumberFormat("en-OM", {
                  maximumFractionDigits: 4,
                }).format(rate),
                target,
              })}
            </p>
          </div>
        )}
      </CardContent>
    </Card>
  )
}
