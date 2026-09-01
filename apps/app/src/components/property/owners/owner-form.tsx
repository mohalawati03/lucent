"use client"

import { useRouter } from "next/navigation"
import { useActionState, useEffect, useRef, useState, type FormEvent } from "react"
import { useTranslations } from "next-intl"
import { BuildingIcon } from "lucide-react"
import { toast } from "sonner"

import { saveOwner } from "@/app/(workspace)/(staff)/owners/actions"
import { FieldPair, FormActions, FormSection } from "@/components/property/form-shell"
import { FormField } from "@/components/property/form-field"
import { useErrorFocus } from "@/components/property/use-error-focus"
import { useFieldValidation } from "@/components/property/use-field-validation"
import { useUnsavedChanges } from "@/components/property/use-unsaved-changes"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Textarea } from "@/components/ui/textarea"
import { cn } from "@/lib/utils"

import { ownerFormSchema, type OwnerFieldErrors, type OwnerFormState } from "./schema"

export type OwnerFormData = {
  id: string | null
  name_en: string
  name_ar: string
  phone: string
  email: string
  civil_id: string
  cr_number: string
  nationality: string
  bank_name: string
  bank_account: string
  iban: string
  management_fee_percent: string
  notes: string
}

const initial: OwnerFormState = { ok: false }

/** The action reads the whole form; the schema strips the hidden id. Mirrored
 *  exactly so blur, submit and the server judge the same values. */
const readValues = (fd: FormData) => Object.fromEntries(fd)

/** Every code this schema raises has its own sentence in `form.errors`. */
const OWN_ERROR_CODES = new Set(["required", "tooLong", "email", "feeRange"])

/** The office's own public details, offered as a one-tap prefill when the
 *  office owner, manager and landlord are the same person (#8). */
export type OfficeSelfPrefill = {
  name_en: string
  name_ar: string
  phone: string
  email: string
}

export const OwnerForm = ({
  owner,
  canReadSensitive,
  officeSelf,
}: {
  owner: OwnerFormData
  /** Staff never read civil_id/bank fields back, so their inputs stay blank. */
  canReadSensitive: boolean
  /** When creating: enables "This is my own office" prefill (#8). */
  officeSelf?: OfficeSelfPrefill | null
}) => {
  const t = useTranslations("property.owners.form")
  const tToast = useTranslations("property.owners.toast")
  const tv = useTranslations("ui.form.validation")
  const router = useRouter()
  const [state, action, pending] = useActionState(saveOwner, initial)
  const isEdit = owner.id !== null
  const handled = useRef(false)

  // Identity fields are uncontrolled (defaultValue); the one-tap prefill swaps
  // the defaults and remounts them via the key below. Everything stays editable
  // afterwards — it is a head start, not a lock.
  const [identity, setIdentity] = useState(owner)
  const [fillKey, setFillKey] = useState(0)

  const guard = useUnsavedChanges()
  const validation = useFieldValidation({
    schema: ownerFormSchema,
    read: readValues,
    ownCodes: OWN_ERROR_CODES,
  })

  const fillFromOffice = () => {
    if (!officeSelf) return
    // Four fields just gained values that are not on the record yet.
    guard.markDirty()
    setIdentity((current) => ({
      ...current,
      name_en: officeSelf.name_en,
      name_ar: officeSelf.name_ar,
      phone: officeSelf.phone,
      email: officeSelf.email,
    }))
    setFillKey((k) => k + 1)
  }

  useEffect(() => {
    if (state.ok && state.savedId && !handled.current) {
      handled.current = true
      guard.release()
      toast.success(isEdit ? tToast("updated") : tToast("created"))
      router.push(`/owners/${state.savedId}`)
      router.refresh()
    }
  }, [state, isEdit, router, tToast, guard])

  /* submitIssues, never `issues`: a blur that reports an empty field must not
     drag the caret back out of the field the reader just moved to. Focus is
     moved only when a SAVE was refused. */
  useErrorFocus(validation.submitIssues ?? state.fieldErrors)

  const onSubmit = (event: FormEvent<HTMLFormElement>) => {
    if (!validation.check(event.currentTarget)) event.preventDefault()
  }

  const errors: OwnerFieldErrors = state.fieldErrors ?? {}
  const err = (key: keyof OwnerFieldErrors) => {
    const issue = validation.issues[key]
    if (issue) {
      return issue.own ? t(`errors.${issue.code}`) : tv(issue.code, { max: issue.max ?? "" })
    }
    return errors[key] ? t(`errors.${errors[key]}`) : undefined
  }

  const backHref = isEdit ? `/owners/${owner.id}` : "/owners"

  return (
    <form
      action={action}
      onSubmit={onSubmit}
      noValidate
      className="flex flex-col gap-4"
      {...guard.formProps}
      {...validation.formProps}
    >
      {owner.id && <input type="hidden" name="id" value={owner.id} />}

      {/* #8: in Oman the office owner, manager and landlord are often the SAME
          person. One tap fills the owner record from the office's own details;
          no portal invite is needed for yourself (the workspace already shows
          more than the portal ever will). */}
      {!isEdit && officeSelf && (
        <div className="flex flex-col gap-1.5 rounded-card border border-dashed border-border bg-muted/40 px-6 py-5">
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="w-fit"
            onClick={fillFromOffice}
          >
            <BuildingIcon aria-hidden />
            {t("selfOwned")}
          </Button>
          <p className="text-xs text-muted-foreground">{t("selfOwnedHint")}</p>
        </div>
      )}

      <FormSection title={t("sectionIdentity")}>
        {/* Keyed on fillKey so the one-tap prefill remounts ONLY these four
            with fresh defaults; the rest of the form keeps whatever was typed. */}
        <FieldPair>
          <TextField
            key={`name_en-${fillKey}`}
            name="name_en"
            label={t("nameEn")}
            defaultValue={identity.name_en}
            error={err("name_en")}
            required
            autoFocus
          />
          <TextField
            key={`name_ar-${fillKey}`}
            name="name_ar"
            label={t("nameAr")}
            defaultValue={identity.name_ar}
            error={err("name_ar")}
            dir="rtl"
          />
        </FieldPair>
        {/* The two ways to reach the same person. */}
        <FieldPair>
          <TextField
            key={`phone-${fillKey}`}
            name="phone"
            label={t("phone")}
            defaultValue={identity.phone}
            error={err("phone")}
            inputMode="tel"
          />
          <TextField
            key={`email-${fillKey}`}
            name="email"
            label={t("email")}
            defaultValue={identity.email}
            error={err("email")}
            inputMode="email"
          />
        </FieldPair>
        {/* Two registrations for the same landlord: personal, and commercial. */}
        <FieldPair>
          <TextField
            name="civil_id"
            label={t("civilId")}
            defaultValue={canReadSensitive ? owner.civil_id : ""}
            placeholder={canReadSensitive ? undefined : "••••••"}
            error={err("civil_id")}
          />
          <TextField
            name="cr_number"
            label={t("crNumber")}
            defaultValue={owner.cr_number}
            error={err("cr_number")}
          />
        </FieldPair>
        <TextField
          name="nationality"
          label={t("nationality")}
          defaultValue={owner.nationality}
          error={err("nationality")}
        />
        <TextField
          name="management_fee_percent"
          label={t("fee")}
          defaultValue={owner.management_fee_percent}
          error={err("management_fee_percent")}
          inputMode="decimal"
          numeric
          wrapperClassName="max-w-40"
          dir="ltr"
        />
        {!canReadSensitive && (
          <p className="text-xs text-muted-foreground">{t("sensitiveHint")}</p>
        )}
      </FormSection>

      <FormSection title={t("sectionBank")}>
        <TextField
          name="bank_name"
          label={t("bankName")}
          defaultValue={owner.bank_name}
          error={err("bank_name")}
        />
        {/* Two ways of naming the same account. */}
        <FieldPair>
          <TextField
            name="bank_account"
            label={t("bankAccount")}
            defaultValue={canReadSensitive ? owner.bank_account : ""}
            placeholder={canReadSensitive ? undefined : "••••••"}
            error={err("bank_account")}
            numeric
            dir="ltr"
          />
          <TextField
            name="iban"
            label={t("iban")}
            defaultValue={canReadSensitive ? owner.iban : ""}
            placeholder={canReadSensitive ? undefined : "••••••"}
            error={err("iban")}
            numeric
            dir="ltr"
          />
        </FieldPair>
      </FormSection>

      <FormSection title={t("sectionInternal")}>
        <FormField id="notes" label={t("notes")} error={err("notes")}>
          <Textarea
            id="notes"
            name="notes"
            defaultValue={owner.notes}
            rows={3}
            maxLength={4000}
            aria-invalid={err("notes") ? true : undefined}
          />
        </FormField>
      </FormSection>

      <FormActions
        submitLabel={t("save")}
        savingLabel={t("saving")}
        pending={pending}
        cancelLabel={t("cancel")}
        onCancel={() => guard.leave(backHref)}
      >
        {state.formError && (
          <p role="alert" className="text-sm text-destructive-ink">
            {t(`errors.${state.formError}`)}
          </p>
        )}
      </FormActions>

      {guard.dialog}
    </form>
  )
}

const TextField = ({
  name,
  label,
  error,
  numeric,
  required,
  wrapperClassName,
  ...props
}: {
  name: string
  label: string
  error?: string
  numeric?: boolean
  wrapperClassName?: string
} & React.ComponentProps<"input">) => (
  <FormField id={name} label={label} error={error} required={required}>
    <Input
      id={name}
      name={name}
      aria-invalid={error ? true : undefined}
      aria-required={required || undefined}
      className={cn(numeric && "numeric")}
      wrapperClassName={wrapperClassName}
      {...props}
    />
  </FormField>
)
