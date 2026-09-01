"use client"

import { useActionState, useEffect, useRef, useState, type FormEvent } from "react"
import { useRouter } from "next/navigation"
import { useTranslations } from "next-intl"
import { toast } from "sonner"

import { FieldPair, FormActions, FormSection } from "@/components/property/form-shell"
import { FormField } from "@/components/property/form-field"
import { useErrorFocus } from "@/components/property/use-error-focus"
import { useFieldValidation } from "@/components/property/use-field-validation"
import { useUnsavedChanges } from "@/components/property/use-unsaved-changes"
import { DatePicker } from "@/components/ui/date-picker"
import { Input } from "@/components/ui/input"
import { Textarea } from "@/components/ui/textarea"

import type { TerminateFormState } from "./actions"
import { terminateSchema } from "./schema"

export type TerminateDefaults = {
  terminated_at: string
  deposit_returned_omr: string
  deposit_returned_at: string
}

/** The action's own reader, mirrored so blur, submit and the server agree. */
const readValues = (fd: FormData) => ({
  terminated_at: String(fd.get("terminated_at") ?? ""),
  termination_reason: String(fd.get("termination_reason") ?? ""),
  deposit_returned_omr: String(fd.get("deposit_returned_omr") ?? ""),
  deposit_returned_at: String(fd.get("deposit_returned_at") ?? ""),
})

type Props = {
  action: (state: TerminateFormState, formData: FormData) => Promise<TerminateFormState>
  defaults: TerminateDefaults
  contractId: string
  cancelHref: string
}

/**
 * Terminate a contract (§8.3): the reason and date are recorded, the deposit is
 * settled with an explicit returned figure and date, and the action waives the
 * rent that will never be billed. Manager+ only, so this component is only
 * placed in the tree by a page that has already checked the role.
 *
 * IRREVERSIBLE, AND THEREFORE NOT AN UNDO. The workspace deletes with a toast
 * and a ten-second Undo (§8.16) wherever the row can come back. This one cannot:
 * terminating waives future rent, closes the schedule and settles the deposit,
 * so the guard is the screen itself — a considered page with its own fields and
 * its own destructive submit, never a dialog fired from a row. That is why there
 * is no confirm step layered on top of it: the whole page IS the confirmation.
 */
export const TerminateForm = ({ action, defaults, contractId, cancelHref }: Props) => {
  const t = useTranslations("property.contracts.terminateForm")
  const tv = useTranslations("ui.form.validation")
  const router = useRouter()
  const [state, formAction, pending] = useActionState<TerminateFormState, FormData>(action, {
    ok: false,
  })
  const handled = useRef(false)

  const [terminatedAt, setTerminatedAt] = useState(defaults.terminated_at)
  const [returnedAt, setReturnedAt] = useState(defaults.deposit_returned_at)

  const guard = useUnsavedChanges()
  const validation = useFieldValidation({ schema: terminateSchema, read: readValues })

  useEffect(() => {
    if (!state.ok || handled.current) return
    handled.current = true
    guard.release()
    toast.success(t("doneToast"))
    router.push(`/contracts/${contractId}`)
  }, [state, contractId, router, t, guard])

  useErrorFocus(state.fieldErrors)

  const onSubmit = (event: FormEvent<HTMLFormElement>) => {
    if (!validation.check(event.currentTarget)) event.preventDefault()
  }

  const fieldError = (key: keyof TerminateDefaults | "termination_reason") => {
    const issue = validation.issues[key]
    if (issue) {
      return issue.own ? t(`errors.${issue.code}`) : tv(issue.code, { max: issue.max ?? "" })
    }
    const code = state.fieldErrors?.[key as keyof typeof state.fieldErrors]
    return code ? t(`errors.${code}`) : undefined
  }

  const topError =
    state.message === "readOnly"
      ? t("errors.readOnly")
      : state.message === "server"
        ? t("errors.server")
        : undefined

  return (
    <form
      action={formAction}
      onSubmit={onSubmit}
      noValidate
      className="flex flex-col gap-4"
      {...guard.formProps}
      {...validation.formProps}
    >
      <FormSection title={t("sectionTermination")}>
        <FormField
          id="termination_reason"
          label={t("reason")}
          required
          hint={t("reasonHint")}
          error={fieldError("termination_reason")}
        >
          <Textarea
            id="termination_reason"
            name="termination_reason"
            rows={3}
            maxLength={2000}
            aria-required
            aria-invalid={fieldError("termination_reason") ? true : undefined}
          />
        </FormField>
        <FormField
          id="terminated_at"
          label={t("terminatedAt")}
          required
          error={fieldError("terminated_at")}
        >
          <DatePicker
            id="terminated_at"
            name="terminated_at"
            value={terminatedAt}
            onValueChange={guard.track(setTerminatedAt)}
            required
            wrapperClassName="max-w-56"
            aria-invalid={fieldError("terminated_at") ? true : undefined}
          />
        </FormField>
      </FormSection>

      <FormSection title={t("sectionDeposit")} description={t("waiveNote")}>
        {/* A figure and the day it was handed back: one settlement. */}
        <FieldPair>
          <FormField
            id="deposit_returned_omr"
            label={t("depositReturned")}
            error={fieldError("deposit_returned_omr")}
            hint={t("depositReturnedHint")}
          >
            <Input
              id="deposit_returned_omr"
              name="deposit_returned_omr"
              inputMode="decimal"
              defaultValue={defaults.deposit_returned_omr}
              className="numeric"
              dir="ltr"
              aria-invalid={fieldError("deposit_returned_omr") ? true : undefined}
            />
          </FormField>
          <FormField
            id="deposit_returned_at"
            label={t("depositReturnedAt")}
            error={fieldError("deposit_returned_at")}
          >
            <DatePicker
              id="deposit_returned_at"
              name="deposit_returned_at"
              value={returnedAt}
              onValueChange={guard.track(setReturnedAt)}
              aria-invalid={fieldError("deposit_returned_at") ? true : undefined}
            />
          </FormField>
        </FieldPair>
      </FormSection>

      <FormActions
        submitLabel={t("submit")}
        savingLabel={t("saving")}
        pending={pending}
        cancelLabel={t("cancel")}
        onCancel={() => guard.leave(cancelHref)}
        variant="destructive"
      >
        {topError && (
          <p role="alert" className="text-sm text-destructive-ink">
            {topError}
          </p>
        )}
      </FormActions>

      {guard.dialog}
    </form>
  )
}
