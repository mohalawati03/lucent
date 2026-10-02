"use client"

import * as React from "react"
import { useActionState, useState } from "react"
import { AnimatePresence } from "motion/react"
import * as Motion from "motion/react-m"
import { useLocale, useTranslations } from "next-intl"

import { WHATSAPP_HREF, WhatsAppGlyph } from "@/components/chat/whatsapp"
import { LucentMarkHero } from "@/components/motion/lucent-mark-hero"
import { Button } from "@/components/ui/button"
import { Field, FieldDescription, FieldError, FieldGroup, FieldLabel } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { Textarea } from "@/components/ui/textarea"
import { Link, usePathname } from "@/i18n/navigation"
import { submitDemoRequest } from "@/lib/actions/submit-demo-request"
import { DEMO_INTERESTS, DEMO_SYSTEMS, demoRequestSchema } from "@/lib/demo-request-schema"
import { EASE } from "@/lib/motion"
import { useReducedMotionSafe } from "@/lib/use-reduced-motion-safe"
import { cn } from "@/lib/utils"

/* the contact form's field spotlight, so the two forms are one family */
const inputClass =
  "h-11 bg-background/60 transition-[color,box-shadow] focus-visible:border-ice focus-visible:ring-ice/25 focus-visible:shadow-[0_0_0_1px_var(--ice),0_0_18px_-4px_var(--glow-1)] dark:bg-input/20"

type Validated = "name" | "office" | "phone" | "area" | "units" | "message"

const emptySubscribe = () => () => {}

/** A row of pill radios — native inputs underneath, so arrows and Tab work. */
function ChoiceRow({
  name,
  legend,
  options,
  optionalLabel,
}: {
  name: string
  legend: string
  options: { value: string; label: string }[]
  optionalLabel: string
}) {
  const [value, setValue] = useState("")
  return (
    <fieldset>
      <legend className="flex items-center gap-1.5 text-sm font-medium">
        {legend}
        <span className="text-muted-foreground text-xs font-normal">{optionalLabel}</span>
      </legend>
      <div className="mt-2.5 flex flex-wrap gap-2">
        {options.map((option) => (
          <label
            key={option.value}
            className={cn(
              "cursor-pointer rounded-full border px-3.5 py-1.5 text-sm transition-colors",
              "has-[:focus-visible]:ring-ring/50 has-[:focus-visible]:ring-2",
              value === option.value
                ? "border-ice bg-ice-veil text-foreground"
                : "border-input text-muted-foreground hover:text-foreground"
            )}
          >
            <input
              type="radio"
              name={name}
              value={option.value}
              checked={value === option.value}
              onChange={() => setValue(option.value)}
              className="sr-only"
            />
            {option.label}
          </label>
        ))}
      </div>
    </fieldset>
  )
}

/**
 * The demo request (the Oct 2026 spec §10): name, office, phone/WhatsApp
 * (required), area, roughly how many units, rental / sales / both, what the
 * office uses today, and a message. On success the form gives way to a
 * bilingual thank-you in place; on a failure the WhatsApp number is offered
 * right there, so a lead is never stranded by a network error.
 */
export function DemoRequestForm({ liveDemoHref }: { liveDemoHref: string }) {
  const t = useTranslations("bookDemo")
  const locale = useLocale()
  const pathname = usePathname()
  const reduced = useReducedMotionSafe()

  const [state, formAction, pending] = useActionState(submitDemoRequest, {
    status: "idle" as const,
  })
  const [clientErrors, setClientErrors] = useState<Record<string, string>>({})
  const [attempted, setAttempted] = useState(false)

  /* where the visitor came from, read after hydration so the form stays in
     the prerendered HTML: a utm tag, and the referring site's host */
  const search = React.useSyncExternalStore(emptySubscribe, () => window.location.search, () => "")
  const referrer = React.useSyncExternalStore(emptySubscribe, () => document.referrer, () => "")
  const utm = new URLSearchParams(search).get("utm_source") ?? ""
  let refHost = ""
  try {
    refHost = referrer ? new URL(referrer).hostname : ""
  } catch {
    refHost = ""
  }

  const [prevState, setPrevState] = useState(state)
  if (state !== prevState) {
    setPrevState(state)
    setClientErrors({})
  }

  const successHeadingRef = React.useRef<HTMLHeadingElement>(null)

  const handleBlur = (event: React.FocusEvent<HTMLInputElement | HTMLTextAreaElement>) => {
    if (!attempted) return
    const { name, value } = event.target
    if (!(name in demoRequestSchema.shape)) return
    const result = demoRequestSchema.shape[name as Validated].safeParse(value)
    setClientErrors((prev) => ({
      ...prev,
      [name]: result.success ? "" : (result.error.issues[0]?.message ?? ""),
    }))
  }

  const errorFor = (field: string): string | undefined => {
    const client = clientErrors[field]
    if (client !== undefined) return client ? t(`form.errors.${client}`) : undefined
    const server = state.status === "error" ? state.fields?.[field] : undefined
    return server ? t(`form.errors.${server}`) : undefined
  }

  const optional = <span className="text-muted-foreground text-xs font-normal">{t("form.optional")}</span>
  const required = (
    <span aria-hidden="true" className="text-lumen">
      *
    </span>
  )

  const swap = {
    initial: reduced ? { opacity: 0 } : { opacity: 0, y: 8 },
    animate: reduced ? { opacity: 1 } : { opacity: 1, y: 0 },
    exit: reduced ? { opacity: 0 } : { opacity: 0, y: 8 },
    transition: { duration: 0.35, ease: EASE },
  }

  const whatsapp = (chunks: React.ReactNode) => (
    <a
      href={WHATSAPP_HREF}
      target="_blank"
      rel="noopener noreferrer"
      dir="ltr"
      className="text-foreground inline-flex items-center gap-1.5 font-medium underline-offset-4 hover:underline"
    >
      <WhatsAppGlyph className="size-4" />
      {chunks}
    </a>
  )

  return (
    <AnimatePresence mode="wait" initial={false}>
      {state.status === "success" ? (
        <Motion.div
          key="success"
          {...swap}
          onAnimationComplete={() => successHeadingRef.current?.focus()}
          role="status"
          className="flex min-h-[30rem] flex-col items-center justify-center text-center"
        >
          <LucentMarkHero className="text-primary dark:text-ice size-16" />
          <h2 ref={successHeadingRef} tabIndex={-1} className="text-h2 mt-8 outline-none">
            {state.name ? t("success.titleNamed", { name: state.name }) : t("success.title")}
          </h2>
          <p className="text-muted-foreground mt-4 max-w-sm leading-relaxed text-balance">
            {t("success.body")}
          </p>
          <div className="mt-8 flex flex-wrap items-center justify-center gap-3">
            <Button variant="outline" asChild>
              <a href={liveDemoHref}>{t("success.live")}</a>
            </Button>
            <Button variant="ghost" asChild>
              <Link href="/pricing">{t("success.pricing")}</Link>
            </Button>
          </div>
        </Motion.div>
      ) : (
        <Motion.form
          key="form"
          {...swap}
          noValidate
          onSubmit={(event) => {
            /* submitted by hand rather than through action={…}: React resets a
               form's fields after an action completes, and a visitor who
               mistyped one number would lose everything else they wrote.
               Checked here first, so most mistakes never make the trip. */
            event.preventDefault()
            setAttempted(true)
            const data = new FormData(event.currentTarget)
            const check = demoRequestSchema.safeParse(Object.fromEntries(data))
            if (!check.success) {
              const errors: Record<string, string> = {}
              for (const issue of check.error.issues) {
                const field = String(issue.path[0] ?? "")
                if (field && !(field in errors)) errors[field] = issue.message
              }
              setClientErrors(errors)
              return
            }
            React.startTransition(() => formAction(data))
          }}
        >
          <FieldGroup>
            <div className="grid gap-5 sm:grid-cols-2">
              <Field data-invalid={!!errorFor("name") || undefined}>
                <FieldLabel htmlFor="demo-name">
                  {t("form.labels.name")} {required}
                </FieldLabel>
                <Input
                  id="demo-name"
                  name="name"
                  autoComplete="name"
                  required
                  aria-invalid={!!errorFor("name") || undefined}
                  aria-describedby={errorFor("name") ? "demo-name-error" : undefined}
                  onBlur={handleBlur}
                  className={inputClass}
                />
                <FieldError id="demo-name-error">{errorFor("name")}</FieldError>
              </Field>
              <Field data-invalid={!!errorFor("office") || undefined}>
                <FieldLabel htmlFor="demo-office">
                  {t("form.labels.office")} {optional}
                </FieldLabel>
                <Input
                  id="demo-office"
                  name="office"
                  autoComplete="organization"
                  onBlur={handleBlur}
                  className={inputClass}
                />
                <FieldError>{errorFor("office")}</FieldError>
              </Field>
            </div>

            <div className="grid gap-5 sm:grid-cols-2">
              <Field data-invalid={!!errorFor("phone") || undefined}>
                <FieldLabel htmlFor="demo-phone">
                  {t("form.labels.phone")} {required}
                </FieldLabel>
                <Input
                  id="demo-phone"
                  name="phone"
                  type="tel"
                  dir="ltr"
                  autoComplete="tel"
                  required
                  aria-invalid={!!errorFor("phone") || undefined}
                  aria-describedby={
                    errorFor("phone") ? "demo-phone-error demo-phone-hint" : "demo-phone-hint"
                  }
                  onBlur={handleBlur}
                  className={inputClass}
                />
                <FieldDescription id="demo-phone-hint">{t("form.phoneHint")}</FieldDescription>
                <FieldError id="demo-phone-error">{errorFor("phone")}</FieldError>
              </Field>
              <Field data-invalid={!!errorFor("area") || undefined}>
                <FieldLabel htmlFor="demo-area">
                  {t("form.labels.area")} {optional}
                </FieldLabel>
                <Input
                  id="demo-area"
                  name="area"
                  autoComplete="address-level2"
                  placeholder={t("form.placeholders.area")}
                  onBlur={handleBlur}
                  className={inputClass}
                />
                <FieldError>{errorFor("area")}</FieldError>
              </Field>
            </div>

            <Field data-invalid={!!errorFor("units") || undefined}>
              <FieldLabel htmlFor="demo-units">
                {t("form.labels.units")} {optional}
              </FieldLabel>
              <Input
                id="demo-units"
                name="units"
                dir="ltr"
                inputMode="numeric"
                autoComplete="off"
                placeholder={t("form.placeholders.units")}
                aria-invalid={!!errorFor("units") || undefined}
                onBlur={handleBlur}
                className={cn(inputClass, "sm:max-w-[12rem]")}
              />
              <FieldError>{errorFor("units")}</FieldError>
            </Field>

            <ChoiceRow
              name="interest"
              legend={t("form.labels.interest")}
              optionalLabel={t("form.optional")}
              options={DEMO_INTERESTS.map((value) => ({ value, label: t(`form.interest.${value}`) }))}
            />
            <ChoiceRow
              name="system"
              legend={t("form.labels.system")}
              optionalLabel={t("form.optional")}
              options={DEMO_SYSTEMS.map((value) => ({ value, label: t(`form.system.${value}`) }))}
            />

            <Field data-invalid={!!errorFor("message") || undefined}>
              <FieldLabel htmlFor="demo-message">
                {t("form.labels.message")} {optional}
              </FieldLabel>
              <Textarea
                id="demo-message"
                name="message"
                rows={3}
                maxLength={1000}
                onBlur={handleBlur}
                className="bg-background/60 focus-visible:border-ice focus-visible:ring-ice/25 dark:bg-input/20 min-h-24 transition-[color,box-shadow] focus-visible:shadow-[0_0_0_1px_var(--ice),0_0_18px_-4px_var(--glow-1)]"
              />
              <FieldError>{errorFor("message")}</FieldError>
            </Field>

            <div className="sr-only" aria-hidden="true">
              <input name="website" type="text" tabIndex={-1} autoComplete="off" />
            </div>
            <input type="hidden" name="locale" value={locale} />
            <input type="hidden" name="sourcePage" value={`${pathname}${search}`.slice(0, 200)} />
            <input type="hidden" name="utm" value={utm} />
            <input type="hidden" name="refHost" value={refHost} />

            {state.status === "error" && state.error === "server" ? (
              <p role="alert" className="text-sm">
                {t.rich("form.serverError", { wa: whatsapp })}
              </p>
            ) : null}

            <Button type="submit" variant="luminous" size="xl" className="w-full" disabled={pending}>
              {pending ? t("form.submitting") : t("form.submit")}
            </Button>
          </FieldGroup>
        </Motion.form>
      )}
    </AnimatePresence>
  )
}
