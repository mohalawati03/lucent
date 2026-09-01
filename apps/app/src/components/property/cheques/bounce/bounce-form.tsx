"use client"

import { useActionState, useEffect, useRef, useState, type FormEvent } from "react"
import { useTranslations } from "next-intl"

import { FieldPair } from "@/components/property/form-shell"
import { FormField } from "@/components/property/form-field"
import { useErrorFocus } from "@/components/property/use-error-focus"
import { useFieldValidation } from "@/components/property/use-field-validation"
import { Button } from "@/components/ui/button"
import { CheckboxField } from "@/components/ui/checkbox"
import { DatePicker } from "@/components/ui/date-picker"
import { Input } from "@/components/ui/input"
import { Textarea } from "@/components/ui/textarea"
import {
  bounceOnlySchema,
  replacementSchema,
  type BounceFormState,
} from "@/lib/cheques/schema"

export type BounceMode = "bounce" | "replace"

type Props = {
  /** submitBounce already bound to the original cheque id. */
  action: (state: BounceFormState, formData: FormData) => Promise<BounceFormState>
  /**
   * "bounce": the cheque is still open (pending/deposited); a reason is recorded
   * and a replacement is optional. "replace": the cheque already bounced; only
   * the replacement is captured and its recorded reason stands.
   */
  mode: BounceMode
  /** The original's amount in OMR, prefilled: a replacement usually matches it. */
  defaultAmountOmr: string
  defaultBankName?: string
  defaultAccountName?: string
  onDone: (newId?: string) => void
  onCancel: () => void
}

/** Both schemas name their own codes, and `bounce.errors` has a sentence for
 *  each of them. */
const OWN_ERROR_CODES = new Set(["required", "tooLong", "invalid"])

const readReplacement = (fd: FormData) => ({
  cheque_number: String(fd.get("cheque_number") ?? ""),
  due_date: String(fd.get("due_date") ?? ""),
  amount_omr: String(fd.get("amount_omr") ?? ""),
  bank_name: String(fd.get("bank_name") ?? ""),
  account_name: String(fd.get("account_name") ?? ""),
  reason: String(fd.get("reason") ?? ""),
})

const readBounceOnly = (fd: FormData) => ({ reason: String(fd.get("reason") ?? "") })

/**
 * The bounce/replace form (§8.2). It records the bounce reason, and when the
 * office has the replacement cheque in hand, captures its office-supplied number,
 * due date and amount so the action links the whole thing atomically. The number
 * is never invented: it is typed from the paper cheque and is unique per org.
 *
 * It lives inside a Modal, so it carries no sticky action bar and no leave
 * guard: the dialog IS the boundary, its own Cancel and Escape are the way out,
 * and a second "are you sure" over a dialog would be a question about a question.
 */
export const BounceForm = ({
  action,
  mode,
  defaultAmountOmr,
  defaultBankName = "",
  defaultAccountName = "",
  onDone,
  onCancel,
}: Props) => {
  const t = useTranslations("property.cheques.bounce")
  const tv = useTranslations("ui.form.validation")
  const [state, formAction, pending] = useActionState<BounceFormState, FormData>(action, {
    ok: false,
  })
  // In replace mode the replacement fields are always shown; in bounce mode they
  // appear only once the manager says the replacement is in hand.
  const [hasReplacement, setHasReplacement] = useState(mode === "replace")
  const [dueDate, setDueDate] = useState("")
  const handled = useRef(false)

  const showReplacement = mode === "replace" || hasReplacement
  const effectiveMode = showReplacement ? "replace" : "bounce_only"

  /* The action picks its schema from the posted mode; so does this. The one it
     runs is the one the server will run. */
  const validation = useFieldValidation({
    schema: showReplacement ? replacementSchema : bounceOnlySchema,
    read: (showReplacement ? readReplacement : readBounceOnly) as (fd: FormData) => never,
    ownCodes: OWN_ERROR_CODES,
  })

  useEffect(() => {
    if (!state.ok || handled.current) return
    handled.current = true
    onDone(state.id)
  }, [state, onDone])

  /* submitIssues, never `issues`: a blur that reports an empty field must not
     drag the caret back out of the field the reader just moved to. Focus is
     moved only when a SAVE was refused. */
  useErrorFocus(validation.submitIssues ?? state.fieldErrors)

  const onSubmit = (event: FormEvent<HTMLFormElement>) => {
    if (!validation.check(event.currentTarget)) event.preventDefault()
  }

  /* Widened to a plain key: the bank and account names carry no server code
     (ReplaceFieldErrors names only the four the action reports on) but they DO
     carry a client-side length rule, so they need somewhere to say so. */
  const fieldError = (key: string) => {
    const issue = validation.issues[key]
    if (issue) {
      return issue.own ? t(`errors.${issue.code}`) : tv(issue.code, { max: issue.max ?? "" })
    }
    const code = (state.fieldErrors as Record<string, string> | undefined)?.[key]
    return code ? t(`errors.${code}`) : undefined
  }

  const topError =
    state.message === "readOnly"
      ? t("errors.readOnly")
      : state.message === "notEligible"
        ? t("errors.notEligible")
        : state.message === "server"
          ? t("errors.server")
          : undefined

  return (
    <form
      action={formAction}
      onSubmit={onSubmit}
      noValidate
      className="flex flex-col gap-5"
      {...validation.formProps}
    >
      <input type="hidden" name="mode" value={effectiveMode} />

      {mode === "bounce" && (
        <FormField
          id="reason"
          label={t("reason")}
          required
          hint={t("reasonHint")}
          error={fieldError("reason")}
        >
          {/* The shared multi-line field, not six hand-copied class strings:
              same fill, same edge, same focus ring, same error grammar. */}
          <Textarea
            id="reason"
            name="reason"
            rows={2}
            maxLength={2000}
            aria-required
            aria-invalid={fieldError("reason") ? true : undefined}
          />
        </FormField>
      )}

      {mode === "bounce" && (
        <CheckboxField
          label={t("hasReplacement")}
          checked={hasReplacement}
          onCheckedChange={(next) => setHasReplacement(next === true)}
        />
      )}

      {showReplacement && (
        <fieldset className="flex flex-col gap-4 rounded-md border border-border p-3">
          <legend className="px-1 text-xs font-medium text-muted-foreground">
            {t("replacementTitle")}
          </legend>

          <FormField
            id="cheque_number"
            label={t("chequeNumber")}
            required
            error={fieldError("cheque_number")}
            hint={t("chequeNumberHint")}
          >
            <Input
              id="cheque_number"
              name="cheque_number"
              maxLength={40}
              autoComplete="off"
              aria-required
              aria-invalid={fieldError("cheque_number") ? true : undefined}
            />
          </FormField>

          {/* When it clears and what it is worth: one cheque, two facts. */}
          <FieldPair>
            <FormField id="due_date" label={t("dueDate")} required error={fieldError("due_date")}>
              <DatePicker
                id="due_date"
                name="due_date"
                value={dueDate}
                onValueChange={setDueDate}
                required
                aria-invalid={fieldError("due_date") ? true : undefined}
              />
            </FormField>
            <FormField
              id="amount_omr"
              label={t("amount")}
              required
              error={fieldError("amount_omr")}
            >
              <Input
                id="amount_omr"
                name="amount_omr"
                inputMode="decimal"
                defaultValue={defaultAmountOmr}
                className="numeric"
                dir="ltr"
                aria-required
                aria-invalid={fieldError("amount_omr") ? true : undefined}
              />
            </FormField>
          </FieldPair>

          <FieldPair>
            <FormField id="bank_name" label={t("bankName")} error={fieldError("bank_name")}>
              <Input
                id="bank_name"
                name="bank_name"
                defaultValue={defaultBankName}
                maxLength={120}
                autoComplete="off"
                aria-invalid={fieldError("bank_name") ? true : undefined}
              />
            </FormField>
            <FormField
              id="account_name"
              label={t("accountName")}
              error={fieldError("account_name")}
            >
              <Input
                id="account_name"
                name="account_name"
                defaultValue={defaultAccountName}
                maxLength={120}
                autoComplete="off"
                aria-invalid={fieldError("account_name") ? true : undefined}
              />
            </FormField>
          </FieldPair>
        </fieldset>
      )}

      {topError && (
        <p role="alert" className="text-sm text-destructive-ink">
          {topError}
        </p>
      )}

      <div className="flex flex-wrap items-center justify-end gap-2">
        <Button type="button" variant="outline" disabled={pending} onClick={onCancel}>
          {t("cancel")}
        </Button>
        <Button
          type="submit"
          variant={showReplacement ? "default" : "destructive"}
          loading={pending}
        >
          {pending ? t("saving") : showReplacement ? t("submitReplace") : t("submitBounce")}
        </Button>
      </div>
    </form>
  )
}
