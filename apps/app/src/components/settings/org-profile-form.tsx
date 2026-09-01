"use client"

import { useActionState, useEffect, useRef, useState } from "react"
import { useRouter } from "next/navigation"
import { useTranslations } from "next-intl"
import { toast } from "sonner"

import {
  saveCurrency,
  saveOrganisation,
} from "@/app/(workspace)/(staff)/settings/actions"
import {
  type CurrencyState,
  orgProfileSchema,
  type OrgProfileFieldErrors,
  type OrgProfileState,
} from "@/components/settings/schema"
import { DisplayCurrencyCard } from "@/components/settings/display-currency-card"
import { useFieldValidation } from "@/components/property/use-field-validation"
import { useUnsavedChanges } from "@/components/property/use-unsaved-changes"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { QUIET_SELECT_TRIGGER, SelectMenu } from "@/components/ui/select-menu"
import { formatPhoneDisplay, maskPhoneInput } from "@/lib/phone"
import { CURRENCY_CODES, CURRENCY_EXPONENTS } from "@/lib/settings/currency"
import { cn } from "@/lib/utils"

export type OrgProfileData = {
  name_en: string
  name_ar: string
  cr_number: string
  vat_number: string
  phone: string
  email: string
  address: string
  governorate: string
  default_language: "en" | "ar"
  timezone: string
  currency: string
  currency_exponent: number
}

const initial: OrgProfileState = { ok: false }

/** The action reads the whole form and the schema strips what it does not
 *  name, so blur, submit and the server judge exactly the same values. */
const readValues = (fd: FormData) => Object.fromEntries(fd)

/** Both codes this schema raises have their own sentence in `org.errors`. */
const OWN_ERROR_CODES = new Set(["required", "email"])

/**
 * The organisation identity form (§8.12): names, registration numbers, contact
 * details and workspace defaults. The logo and brand colours live on their own
 * Branding tab now (BrandingForm), so an owner scanning settings finds each by
 * name; this form writes only the identity columns.
 */
export const OrgProfileForm = ({
  org,
  currencyLocked,
}: {
  org: OrgProfileData
  /** True once the office has recorded money — see CurrencyCard below. */
  currencyLocked: boolean
}) => {
  const t = useTranslations("property.settings.org")
  const tv = useTranslations("ui.form.validation")
  const router = useRouter()
  const [state, action, pending] = useActionState(saveOrganisation, initial)
  // The state object already thanked. Identity, not a counter (the counter
  // that stood here was written and never read — note 74a): the effect re-runs
  // when router.refresh() re-renders and `t` takes a new identity while
  // state.ok is still true, and each successful submit returns a DISTINCT
  // object, so remembering the object keeps the toast at one per save.
  const handled = useRef<OrgProfileState | null>(null)
  // Held here because the menu is controlled; it still posts as
  // `default_language` through the hidden native select Radix mounts in the
  // form, so saveOrganisation reads the same key.
  const [language, setLanguage] = useState<OrgProfileData["default_language"]>(
    org.default_language
  )

  const guard = useUnsavedChanges()
  const validation = useFieldValidation({
    schema: orgProfileSchema,
    read: readValues,
    ownCodes: OWN_ERROR_CODES,
  })

  useEffect(() => {
    if (!state.ok || handled.current === state) return
    handled.current = state
    guard.release()
    toast.success(t("saved"))
    // The sidebar header renders the org name; refresh pulls a rename through.
    router.refresh()
  }, [state, router, t, guard])

  const errors: OrgProfileFieldErrors = state.ok ? {} : (state.fieldErrors ?? {})
  const err = (key: keyof OrgProfileFieldErrors) => {
    const issue = validation.issues[key]
    if (issue) {
      return issue.own ? t(`errors.${issue.code}`) : tv(issue.code, { max: issue.max ?? "" })
    }
    return errors[key] ? t(`errors.${errors[key]}`) : undefined
  }
  const formError = !state.ok ? state.formError : undefined

  return (
    // gap-8 between groups and p-6 in the cards (note 29): this is the longest
    // form on the settings surface, and it is exactly the one that read as a
    // wall — the overview's spacing gives each field pair its own breath.
    <div className="flex flex-col gap-8">
      {/* noValidate: a native bubble is painted in the browser's language,
          not the office's (§5); the schema below says it in theirs. */}
      <form
        action={action}
        noValidate
        onSubmit={(event) => {
          if (!validation.check(event.currentTarget)) event.preventDefault()
        }}
        className="flex flex-col gap-8"
        {...guard.formProps}
        {...validation.formProps}
      >
      {/* FLAT (founder note 40): a settings card is a borderless plane on the canvas — the shadow the ui Card ships is silenced in both palettes, nothing else about the dress changes. */}
      <Card className="[--card-spacing:--spacing(6)] shadow-none">
        <CardHeader>
          <CardTitle className="text-sm">{t("sectionIdentity")}</CardTitle>
        </CardHeader>
        <CardContent className="grid grid-cols-1 gap-5 sm:grid-cols-2">
          <TextField name="name_en" label={t("nameEn")} defaultValue={org.name_en} error={err("name_en")} required />
          <TextField name="name_ar" label={t("nameAr")} defaultValue={org.name_ar} error={err("name_ar")} dir="rtl" />
          <TextField name="cr_number" label={t("crNumber")} defaultValue={org.cr_number} error={err("cr_number")} />
          <TextField name="vat_number" label={t("vatNumber")} defaultValue={org.vat_number} error={err("vat_number")} />
          {/* The number is grouped WHILE TYPING now (note 76): every input
              event re-spaces the digits per the country code's own convention
              (+968 4-4, +971 2-3-4, … lib/phone.ts holds the map) with the
              caret pinned to the digit it was on, so typing into the middle of
              a number never throws the cursor. The field is uncontrolled — the
              mask writes the element the form posts — and blur runs the fuller
              display pass that also normalises "00968…"/bare-968 entries. A
              value that is not phone-shaped passes through untouched at every
              layer. */}
          <TextField
            name="phone"
            label={t("phone")}
            defaultValue={formatPhoneDisplay(org.phone)}
            error={err("phone")}
            inputMode="tel"
            dir="ltr"
            onChange={(event) => maskPhoneInput(event.currentTarget)}
            onBlur={(event) => {
              event.currentTarget.value = formatPhoneDisplay(event.currentTarget.value)
            }}
          />
          <TextField name="email" label={t("email")} defaultValue={org.email} error={err("email")} inputMode="email" dir="ltr" />
          <TextField name="address" label={t("address")} defaultValue={org.address} error={err("address")} className="sm:col-span-2" />
          <TextField name="governorate" label={t("governorate")} defaultValue={org.governorate} error={err("governorate")} />
          <TextField name="timezone" label={t("timezone")} defaultValue={org.timezone} error={err("timezone")} dir="ltr" />
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="default_language">{t("defaultLanguage")}</Label>
            <SelectMenu
              id="default_language"
              name="default_language"
              value={language}
              onValueChange={(next) =>
                setLanguage(next as OrgProfileData["default_language"])
              }
              options={[
                { value: "en", label: t("langEn") },
                { value: "ar", label: t("langAr") },
              ]}
              /* THE FIELD THE FOUNDER PICKED OUT (notes 42, 32a, 32b, round
                 10 — and this round's corner). The quiet dress alone still
                 left this trigger in the filter pill's GEOMETRY (h-11,
                 rounded-pill, 2xs type) while every sibling input in this
                 card is the h-8 rounded-md field out of ui/input — the shape
                 mismatch the founder flagged. So THIS field, and only it,
                 opts back into the input geometry exactly the way
                 ui/select-menu's own doc offers: the input's height, radius,
                 padding and type over the quiet border-border edge, the card
                 fill its siblings wear, and still NO hover colour (note 32a)
                 — the trailing `hover:bg-card!` outranks the pill's
                 generated hover mix the same way QUIET's own cancellation
                 does.

                 THE RADIUS CARRIES `!` WHERE THE HEIGHT DOES NOT, and the
                 asymmetry is the whole bug of the earlier fix: `h-8` beats
                 the pill's `h-11` because tailwind-merge knows both as the
                 height group and drops the earlier one, but `rounded-pill`
                 is a NAMED radius outside the merger's rounded vocabulary,
                 so both classes survived to the stylesheet and the pill's —
                 generated later from the radius scale — won the cascade. The
                 corner stayed a capsule while the height obeyed. The
                 important marker pins the trigger to ui/input's own
                 `rounded-md` (--radius-md), the exact value every sibling
                 field in this card wears. */
              className={cn(
                QUIET_SELECT_TRIGGER,
                "h-8 rounded-md! bg-card px-2.5 py-1 text-base pointer-fine:md:text-sm pointer-coarse:h-11 pointer-coarse:px-3 hover:bg-card!"
              )}
            />
          </div>
        </CardContent>
      </Card>

      {formError && (
        <p role="alert" className="text-sm text-destructive-ink">
          {t(`errors.${formError}`)}
        </p>
      )}

      {guard.dialog}

      <div className="flex items-center gap-2">
        {/* loading, not disabled: the label stays, a spinner joins it, the
            button goes aria-busy and a second click cannot post twice. */}
        <Button type="submit" loading={pending}>
          {pending ? t("saving") : t("save")}
        </Button>
      </div>
      </form>

      {/* Its own form and its own action: the currency does not travel with the
          identity fields, because it is not a label — it is the unit every
          integer in the ledger is denominated in. */}
      <CurrencyCard
        currency={org.currency}
        exponent={org.currency_exponent}
        locked={currencyLocked}
      />

      {/* The view aid beside the lock (note 75): the ledger stays in its
          recorded currency, and this card lets the owner preview what a figure
          roughly means in another one, at a rate the card itself calls
          indicative. */}
      <DisplayCurrencyCard
        baseCurrency={org.currency}
        baseExponent={org.currency_exponent}
      />
    </div>
  )
}

const currencyInitial: CurrencyState = { ok: false }

/**
 * The ledger currency, in whichever of its two honest states this office is in.
 *
 * OPEN — the office has recorded nothing, so there is no historical figure to
 * misstate and the currency is simply a setup choice. A select, and a note
 * saying plainly that this is the moment to get it right.
 *
 * LOCKED — money exists. Every amount in the database is an INTEGER of minor
 * units with no currency of its own, so relabelling the organisation row would
 * silently restate every figure the office has ever printed. The field goes
 * read-only and the explanation says WHY and WHAT TO DO, rather than just
 * refusing. This was previously the only state, described as "set by Lucent",
 * which was true and unhelpful to an office on its first day.
 *
 * The database is the authority either way: public.set_org_currency() re-runs
 * the same emptiness test inside the writing transaction, so a colleague
 * recording the office's first payment while this page is open cannot produce a
 * relabelled ledger.
 */
const CurrencyCard = ({
  currency,
  exponent,
  locked,
}: {
  currency: string
  exponent: number
  locked: boolean
}) => {
  const t = useTranslations("property.settings.org")
  const router = useRouter()
  const [state, action, pending] = useActionState(saveCurrency, currencyInitial)
  // Only ever mounted in the OPEN state below, but held unconditionally: hooks
  // do not run behind a branch.
  const [code, setCode] = useState(currency)
  // One toast per save (note 74a): each successful submit is a distinct
  // object, and the effect can re-run with the same one after a refresh.
  const handled = useRef<CurrencyState | null>(null)

  useEffect(() => {
    if (!state.ok || handled.current === state) return
    handled.current = state
    toast.success(t("currencySaved"))
    // Every money figure in the workspace formats against this code.
    router.refresh()
  }, [state, router, t])

  const formError = !state.ok ? state.formError : undefined

  return (
    <form action={action}>
      <Card className="[--card-spacing:--spacing(6)] shadow-none">
        <CardHeader>
          <CardTitle className="flex flex-wrap items-center gap-2 text-sm">
            {t("sectionCurrency")}
            {locked && <Badge variant="outline">{t("currencyLockedBadge")}</Badge>}
          </CardTitle>
          <p className="text-xs text-muted-foreground">
            {locked ? t("currencyLockedNote") : t("currencyOpenNote")}
          </p>
        </CardHeader>
        <CardContent className="flex flex-col gap-4">
          {locked ? (
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="org_currency">{t("currency")}</Label>
              <Input
                id="org_currency"
                value={t("currencyValue", { code: currency, exponent })}
                readOnly
                aria-readonly="true"
                tabIndex={-1}
                className="pointer-events-none max-w-64 bg-muted text-muted-foreground"
              />
              <p className="text-xs text-muted-foreground">{t("currencyLockedHelp")}</p>
            </div>
          ) : (
            <>
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="org_currency">{t("currency")}</Label>
                <SelectMenu
                  id="org_currency"
                  name="currency"
                  value={code}
                  onValueChange={setCode}
                  options={CURRENCY_CODES.map((value) => ({
                    value,
                    label: t("currencyValue", {
                      code: value,
                      exponent: CURRENCY_EXPONENTS[value],
                    }),
                  }))}
                  /* The same quiet dress the default-language dropdown wears,
                     hover colour and all (notes 42 and 32a) — one constant,
                     never a restated class string. */
                  className={cn(QUIET_SELECT_TRIGGER, "max-w-64")}
                />
                {/* The office never names the number of decimals: it is fixed
                    per currency by ISO 4217 and derived by the database, so no
                    office can end up recording AED at three decimal places. */}
                <p className="text-xs text-muted-foreground">{t("currencyExponentNote")}</p>
              </div>

              <div>
                <Button type="submit" variant="outline" loading={pending}>
                  {pending ? t("saving") : t("currencySave")}
                </Button>
              </div>
            </>
          )}

          {formError && (
            <p role="alert" className="text-sm text-destructive-ink">
              {t(`errors.${formError}`)}
            </p>
          )}
        </CardContent>
      </Card>
    </form>
  )
}

const TextField = ({
  name,
  label,
  error,
  className,
  ...props
}: {
  name: string
  label: string
  error?: string
  className?: string
} & React.ComponentProps<"input">) => (
  <div className={cn("flex flex-col gap-1.5", className)}>
    <Label htmlFor={name}>{label}</Label>
    <Input id={name} name={name} aria-invalid={error ? true : undefined} {...props} />
    {error && (
      <p className="text-xs text-destructive-ink" role="alert">
        {error}
      </p>
    )}
  </div>
)
