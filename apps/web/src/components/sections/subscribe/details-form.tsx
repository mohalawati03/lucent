"use client"

import * as React from "react"
import { useActionState, useState } from "react"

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
import { submitDetails, type DetailsActionState } from "@/lib/checkout/actions"
import type { PlanCycle } from "@/lib/checkout/plan"
import { detailsSchema } from "@/lib/checkout/schema"

/* the contact form's field spotlight — same focus bloom, same register */
const inputClass =
  "h-11 bg-background/60 transition-[color,box-shadow] focus-visible:border-ice focus-visible:ring-ice/25 focus-visible:shadow-[0_0_0_1px_var(--ice),0_0_18px_-4px_var(--glow-1)] dark:bg-input/20"

type ValidatedField = "officeName" | "contactName" | "email" | "phone"

/**
 * Step two: four fields that name the workspace and the person behind it.
 * Validation mirrors the contact lead form's manners — nothing is flagged
 * before the first submit attempt, blur re-checks after it, and the server
 * (submitDetails) runs the same zod schema before redirecting onward to
 * checkout with the whole request in the URL.
 */
export function DetailsForm({ plan, units }: { plan: PlanCycle; units: number }) {
  const t = useTranslations("subscribe.details")

  const [state, formAction, pending] = useActionState(submitDetails, {
    status: "idle",
  } as DetailsActionState)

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

  const errorFor = (field: string): string | undefined => {
    const client = clientErrors[field]
    if (client !== undefined) return client ? t(`errors.${client}`) : undefined
    const server = state.status === "error" ? state.fields?.[field] : undefined
    return server ? t(`errors.${server}`) : undefined
  }

  const describedBy = (field: string, extra?: string): string | undefined => {
    const ids = [errorFor(field) ? `subscribe-${field}-error` : null, extra ?? null].filter(
      Boolean
    )
    return ids.length ? ids.join(" ") : undefined
  }

  // Only possible if the hidden plan/units were tampered with — the calm way
  // out is back to the start of the flow.
  const planBroken =
    state.status === "error" && (state.fields.plan || state.fields.units)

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

  return (
    <form action={formAction} onSubmit={() => setAttempted(true)} noValidate>
      <FieldGroup>
        {field("officeName", { autoComplete: "organization" })}
        {field("contactName", { autoComplete: "name" })}
        <div className="grid gap-5 sm:grid-cols-2">
          {field("email", { autoComplete: "email", type: "email", dir: "ltr" })}
          {field("phone", { autoComplete: "tel", type: "tel", dir: "ltr", hint: true })}
        </div>

        {/* honeypot — bots fill it, people never see it */}
        <div className="sr-only" aria-hidden="true">
          <input name="website" type="text" tabIndex={-1} autoComplete="off" />
        </div>
        <input type="hidden" name="plan" value={plan} />
        <input type="hidden" name="units" value={units} />

        {planBroken ? (
          <p className="text-destructive text-sm">
            {t("errors.plan")}{" "}
            <Link href="/subscribe" className="underline underline-offset-4">
              {t("startOver")}
            </Link>
          </p>
        ) : null}

        <Button
          type="submit"
          variant="luminous"
          size="xl"
          className="w-full"
          disabled={pending}
        >
          {pending ? t("submitting") : t("submit")}
        </Button>
      </FieldGroup>
    </form>
  )
}
