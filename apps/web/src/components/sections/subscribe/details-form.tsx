"use client"

import * as React from "react"
import { useActionState, useState } from "react"
import { flushSync } from "react-dom"

import { useTranslations } from "next-intl"

import { Button } from "@/components/ui/button"
import {
  Field,
  FieldDescription,
  FieldError,
  FieldGroup,
  FieldLabel,
} from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { Link } from "@/i18n/navigation"
import {
  checkSubdomain,
  submitDetails,
  type DetailsActionState,
  type SubdomainCheckResult,
} from "@/lib/checkout/actions"
import type { PlanCycle, PlanKey } from "@/lib/checkout/plan"
import { detailsSchema, WORKSPACE_ROOT_DOMAIN } from "@/lib/checkout/schema"
import { cn } from "@/lib/utils"

/* the contact form's field spotlight — same focus bloom, same register */
const inputClass =
  "h-11 bg-background/60 transition-[color,box-shadow] focus-visible:border-ice focus-visible:ring-ice/25 focus-visible:shadow-[0_0_0_1px_var(--ice),0_0_18px_-4px_var(--glow-1)] dark:bg-input/20"

/* inputClass's spotlight restated with focus-WITHIN, because here the dress
   moves one seam out: the address input and its ".lucentsuite.com" suffix
   share ONE shell (the lead-form select precedent — reuse the field's skin
   on a non-input — taken a step further), so the border, glass and focus
   bloom wrap the pair as a single control instead of lighting half of it */
const slugShell =
  "border-input flex h-11 w-full items-stretch overflow-hidden rounded-lg border bg-background/60 transition-[color,box-shadow] focus-within:border-ice focus-within:ring-3 focus-within:ring-ice/25 focus-within:shadow-[0_0_0_1px_var(--ice),0_0_18px_-4px_var(--glow-1)] dark:bg-input/20"

/* the shell owns the chrome, so the input inside sheds its own — border,
   ring, background and radius all zeroed, in every state */
const slugInput =
  "h-full flex-1 rounded-none border-0 bg-transparent focus-visible:border-0 focus-visible:ring-0 aria-invalid:border-0 aria-invalid:ring-0 dark:bg-transparent"

type ValidatedField =
  | "officeName"
  | "subdomain"
  | "contactName"
  | "email"
  | "phone"
  | "ref"

type Availability = "idle" | "checking" | SubdomainCheckResult["state"]

/**
 * Step two: five fields that name the workspace, choose its address, and
 * name the person behind it. Validation mirrors the contact lead form's
 * manners — nothing is flagged before the first submit attempt, blur
 * re-checks after it, and the server (submitDetails) runs the same zod
 * schema before redirecting onward to checkout with the whole request in
 * the URL. The address field alone also asks the platform (debounced)
 * whether its slug is free — an advisory line under the field, never a
 * wall: only a confirmed "taken" holds the submit, and an unreachable
 * check degrades to a promise to confirm availability by hand.
 *
 * The free week (0071) ends here: submitting starts it, with no payment
 * step. An email that has already had one is told so, and offered the paid
 * start with everything it typed kept.
 */
export function DetailsForm({
  plan,
  cycle,
  trial,
  linkedCode = null,
  typedCode = null,
}: {
  plan: PlanKey
  cycle: PlanCycle
  /** The free week: this form's submit starts it, no payment step. */
  trial: boolean
  /** A partner code this browser arrived with by LINK (0047) — first touch,
      so it is applied as-is and no field is offered to override it. */
  linkedCode?: string | null
  /** A code typed on an earlier visit to this step (back navigation). */
  typedCode?: string | null
}) {
  const t = useTranslations("subscribe.details")

  const [state, formAction, pending] = useActionState(submitDetails, {
    status: "idle",
  } as DetailsActionState)

  // The free week, until the visitor takes the paid start instead (an email
  // that has had its week already). The form keeps everything they typed.
  const [asTrial, setAsTrial] = useState(trial)
  const formRef = React.useRef<HTMLFormElement>(null)
  const payInstead = () => {
    flushSync(() => setAsTrial(false))
    formRef.current?.requestSubmit()
  }

  // "" = validated clean on blur; undefined = untouched
  const [clientErrors, setClientErrors] = useState<Record<string, string>>({})
  const [attempted, setAttempted] = useState(false)

  // A fresh server result must not be masked by stale blur-time validation —
  // adjust during render (the sanctioned prev-state pattern), not in an effect.
  const [prevState, setPrevState] = useState(state)
  if (state !== prevState) {
    setPrevState(state)
    setClientErrors({})
  }

  const handleBlur = (event: React.FocusEvent<HTMLInputElement>) => {
    if (!attempted) return
    const { name, value } = event.target
    if (!(name in detailsSchema.shape)) return
    const result = detailsSchema.shape[name as ValidatedField].safeParse(value)
    setClientErrors((prev) => ({
      ...prev,
      [name]: result.success ? "" : (result.error.issues[0]?.message ?? ""),
    }))
  }

  const [availability, setAvailability] = useState<Availability>("idle")
  // A sequence counter, not a boolean: two checks can be in flight when the
  // visitor types through a slow answer, and only the newest may speak.
  const slugSeq = React.useRef(0)
  const slugTimer = React.useRef<ReturnType<typeof setTimeout> | null>(null)
  React.useEffect(
    () => () => {
      if (slugTimer.current) clearTimeout(slugTimer.current)
    },
    []
  )

  const runSlugCheck = (raw: string) => {
    const seq = ++slugSeq.current
    // the schema's own normalization, so what we check is what submits
    const value = raw.trim().toLowerCase().replace(/\s+/g, "")
    if (!value) {
      setAvailability("idle")
      return
    }
    setAvailability("checking")
    checkSubdomain(value).then(
      (result) => {
        if (slugSeq.current === seq) {
          setAvailability(result.state)
          // a fresh "available" lifts the submit-time taken flag — without
          // this the field kept blocking an address that had come free
          if (result.state === "available") {
            setClientErrors((prev) =>
              prev.subdomain === "subdomainTaken" ? { ...prev, subdomain: "" } : prev
            )
          }
        }
      },
      () => {
        // a dropped action call is the same story as an unreachable RPC
        if (slugSeq.current === seq) setAvailability("unknown")
      }
    )
  }

  const handleSlugChange = (event: React.ChangeEvent<HTMLInputElement>) => {
    const { value } = event.target
    // The old text's verdict dies with the keystroke: bumping the sequence
    // orphans any in-flight answer, and idle — not checking, nothing is
    // running yet — clears a settled verdict so a stale "taken" can't
    // render against the new text or hold the submit.
    slugSeq.current++
    setAvailability("idle")
    if (slugTimer.current) clearTimeout(slugTimer.current)
    slugTimer.current = setTimeout(() => runSlugCheck(value), 500)
  }

  const handleSlugBlur = (event: React.FocusEvent<HTMLInputElement>) => {
    if (slugTimer.current) clearTimeout(slugTimer.current)
    runSlugCheck(event.target.value)
    handleBlur(event)
  }

  const errorFor = (field: string): string | undefined => {
    const client = clientErrors[field]
    if (client !== undefined) return client ? t(`errors.${client}`) : undefined
    const server = state.status === "error" && state.error === "validation" ? state.fields[field] : undefined
    return server ? t(`errors.${server}`) : undefined
  }

  const describedBy = (field: string, extra?: string): string | undefined => {
    const ids = [errorFor(field) ? `subscribe-${field}-error` : null, extra ?? null].filter(
      Boolean
    )
    return ids.length ? ids.join(" ") : undefined
  }

  // Only possible if the hidden plan/cycle were tampered with — the calm way
  // out is back to the start of the flow.
  const planBroken =
    state.status === "error" && state.error === "validation" && (state.fields.plan || state.fields.cycle)
  const trialUsed = state.status === "error" && state.error === "trialUsed" && asTrial
  const busy = state.status === "error" && state.error === "busy"

  const requiredMark = (
    <span aria-hidden="true" className="text-lumen">
      *
    </span>
  )

  const field = (
    name: ValidatedField,
    options: {
      autoComplete: string
      type?: string
      dir?: "ltr"
      hint?: boolean
    }
  ) => (
    <Field data-invalid={!!errorFor(name) || undefined}>
      <FieldLabel htmlFor={`subscribe-${name}`} className="transition-colors duration-200">
        {t(`labels.${name}`)} {requiredMark}
      </FieldLabel>
      <Input
        id={`subscribe-${name}`}
        name={name}
        type={options.type ?? "text"}
        dir={options.dir}
        required
        autoComplete={options.autoComplete}
        aria-invalid={!!errorFor(name) || undefined}
        aria-describedby={describedBy(name, options.hint ? `subscribe-${name}-hint` : undefined)}
        onBlur={handleBlur}
        className={inputClass}
      />
      {options.hint ? (
        <FieldDescription id={`subscribe-${name}-hint`}>
          {t(`hints.${name}`)}
        </FieldDescription>
      ) : null}
      <FieldError id={`subscribe-${name}-error`}>{errorFor(name)}</FieldError>
    </Field>
  )

  /* The advisory line under the address field. A field ERROR (blur/submit
     validation) outranks it — showing both would say the same thing twice —
     and "unknown" stays deliberately neutral: an unreachable check must
     read as "we'll confirm with you", never as a problem with the address
     the visitor chose. Quiet text only; no spinner. */
  const availabilityTone: Record<string, string> = {
    checking: "text-muted-foreground",
    available: "text-lumen",
    taken: "text-destructive",
    reserved: "text-destructive",
    format: "text-destructive",
    unknown: "text-muted-foreground",
  }
  const availabilityText =
    availability === "idle" || errorFor("subdomain")
      ? null
      : availability === "format"
        ? t("errors.subdomainFormat")
        : t(`availability.${availability}`)
  const availabilityLine = availabilityText ? (
    <p
      id="subscribe-subdomain-availability"
      role={availabilityTone[availability] === "text-destructive" ? "alert" : "status"}
      className={cn("text-sm", availabilityTone[availability])}
    >
      {availabilityText}
    </p>
  ) : null

  const handleSubmit = (event: React.FormEvent<HTMLFormElement>) => {
    setAttempted(true)
    // Client-side courtesy only: a KNOWN-taken address should not travel to
    // payment. Everything softer (unknown, still checking) passes through —
    // provisioning re-checks the slug server-side regardless.
    if (availability === "taken") {
      event.preventDefault()
      setClientErrors((prev) => ({ ...prev, subdomain: "subdomainTaken" }))
    }
  }

  return (
    <form ref={formRef} action={formAction} onSubmit={handleSubmit} noValidate>
      <FieldGroup>
        {field("officeName", { autoComplete: "organization" })}
        <Field data-invalid={!!errorFor("subdomain") || undefined}>
          <FieldLabel
            htmlFor="subscribe-subdomain"
            className="transition-colors duration-200"
          >
            {t("labels.subdomain")} {requiredMark}
          </FieldLabel>
          {/* dir=ltr on the shell: a web address is latin left-to-right in
              both locales, suffix hanging off the input's end */}
          <div
            dir="ltr"
            className={cn(
              slugShell,
              errorFor("subdomain") &&
                "border-destructive ring-3 ring-destructive/20 dark:border-destructive/50 dark:ring-destructive/40"
            )}
          >
            <Input
              id="subscribe-subdomain"
              name="subdomain"
              type="text"
              dir="ltr"
              required
              autoComplete="off"
              autoCapitalize="off"
              spellCheck={false}
              placeholder="al-manara"
              aria-invalid={!!errorFor("subdomain") || undefined}
              aria-describedby={describedBy(
                "subdomain",
                availabilityLine
                  ? "subscribe-subdomain-hint subscribe-subdomain-availability"
                  : "subscribe-subdomain-hint"
              )}
              onChange={handleSlugChange}
              onBlur={handleSlugBlur}
              className={slugInput}
            />
            <span
              aria-hidden="true"
              className="text-muted-foreground border-input flex items-center border-s bg-background/40 px-3 text-sm select-none dark:bg-input/30"
            >
              .{WORKSPACE_ROOT_DOMAIN}
            </span>
          </div>
          <FieldDescription id="subscribe-subdomain-hint">
            {t("hints.subdomain")}
          </FieldDescription>
          {/* The question this field invites — "can we use our own domain?" —
              answered here rather than left to be discovered after payment.
              A sentence, not a step: no field, no checkbox, nothing to
              decide now. Deliberately OUTSIDE aria-describedby, because the
              answer is a LINK — flattened into a description it loses the
              one thing that makes it useful, and a keyboard or screen-reader
              visitor meets it on the very next tab stop anyway. */}
          <FieldDescription>
            {/* Own domains ride with the YEARLY plan. A monthly visitor is
                told so plainly rather than quoted a price they cannot buy —
                the sentence becomes a reason to take the year. */}
            {t.rich(cycle === "annual" ? "customDomain" : "customDomainMonthly", {
              contact: (chunks) => <Link href="/contact">{chunks}</Link>,
            })}
          </FieldDescription>
          {availabilityLine}
          <FieldError id="subscribe-subdomain-error">
            {errorFor("subdomain")}
          </FieldError>
        </Field>
        {field("contactName", { autoComplete: "name" })}
        <div className="grid gap-5 sm:grid-cols-2">
          {field("email", { autoComplete: "email", type: "email", dir: "ltr" })}
          {field("phone", { autoComplete: "tel", type: "tel", dir: "ltr", hint: true })}
        </div>

        {/* THE REFERRAL CODE (0047). A partner's link has already been
            remembered for this browser, so it is simply confirmed; without
            one, the visitor may type the code a partner sent them (most are
            shared over WhatsApp). Optional either way — nobody is held up by
            a code they do not have. */}
        {linkedCode ? (
          <p className="text-muted-foreground text-sm">
            {t.rich("referral.applied", {
              code: linkedCode,
              c: (chunks) => (
                <span dir="ltr" className="text-foreground font-medium">
                  {chunks}
                </span>
              ),
            })}
          </p>
        ) : (
          <Field data-invalid={!!errorFor("ref") || undefined}>
            <FieldLabel htmlFor="subscribe-ref" className="transition-colors duration-200">
              {t("labels.ref")}{" "}
              <span className="text-muted-foreground font-normal">{t("optional")}</span>
            </FieldLabel>
            <Input
              id="subscribe-ref"
              name="ref"
              type="text"
              dir="ltr"
              defaultValue={typedCode ?? ""}
              autoComplete="off"
              autoCapitalize="characters"
              spellCheck={false}
              maxLength={12}
              aria-invalid={!!errorFor("ref") || undefined}
              aria-describedby={describedBy("ref", "subscribe-ref-hint")}
              onBlur={handleBlur}
              className={cn(inputClass, "uppercase placeholder:normal-case")}
            />
            <FieldDescription id="subscribe-ref-hint">{t("hints.ref")}</FieldDescription>
            <FieldError id="subscribe-ref-error">{errorFor("ref")}</FieldError>
          </Field>
        )}

        {/* honeypot — bots fill it, people never see it */}
        <div className="sr-only" aria-hidden="true">
          <input name="website" type="text" tabIndex={-1} autoComplete="off" />
        </div>
        <input type="hidden" name="plan" value={plan} />
        <input type="hidden" name="cycle" value={cycle} />
        <input type="hidden" name="trial" value={asTrial ? "1" : "0"} />

        {planBroken ? (
          <p className="text-destructive text-sm">
            {t("errors.plan")}{" "}
            <Link href="/subscribe" className="underline underline-offset-4">
              {t("startOver")}
            </Link>
          </p>
        ) : null}

        {trialUsed ? (
          <div role="alert" className="text-sm">
            <p className="text-destructive">{t("errors.trialUsed")}</p>
            <Button type="button" variant="outline" className="mt-3 w-full" onClick={payInstead} disabled={pending}>
              {t("payInstead")}
            </Button>
          </div>
        ) : null}
        {busy ? (
          <p role="alert" className="text-destructive text-sm">
            {t("errors.busy")}
          </p>
        ) : null}

        <Button
          type="submit"
          variant="luminous"
          size="xl"
          className="w-full"
          disabled={pending}
        >
          {pending ? t("submitting") : asTrial ? t("submitTrial") : t("submit")}
        </Button>
      </FieldGroup>
    </form>
  )
}
