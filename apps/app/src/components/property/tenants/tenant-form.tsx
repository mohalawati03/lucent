"use client"

import { useRouter } from "next/navigation"
import { useActionState, useEffect, useRef, useState, type FormEvent } from "react"
import { useTranslations } from "next-intl"
import { toast } from "sonner"

import { saveTenant } from "@/app/(workspace)/(staff)/tenants/actions"
import { FieldPair, FormActions, FormSection } from "@/components/property/form-shell"
import { FormField } from "@/components/property/form-field"
import { useErrorFocus } from "@/components/property/use-error-focus"
import { useFieldValidation } from "@/components/property/use-field-validation"
import { useUnsavedChanges } from "@/components/property/use-unsaved-changes"
import { DatePicker } from "@/components/ui/date-picker"
import { Input } from "@/components/ui/input"
import { Textarea } from "@/components/ui/textarea"
import { cn } from "@/lib/utils"

import { tenantFormSchema, type TenantFieldErrors, type TenantFormState } from "./schema"

export type TenantFormData = {
  id: string | null
  name_en: string
  name_ar: string
  phone: string
  email: string
  civil_id: string
  passport_number: string
  nationality: string
  employer: string
  employer_phone: string
  emergency_contact_name: string
  emergency_contact_phone: string
  cr_number: string
  cr_expiry_date: string
  notes: string
}

const initial: TenantFormState = { ok: false }

/** The action reads the whole form; the schema strips the hidden id. Mirrored
 *  exactly so blur, submit and the server judge the same values. */
const readValues = (fd: FormData) => Object.fromEntries(fd)

/** Every code this schema raises has its own sentence in `form.errors`. */
const OWN_ERROR_CODES = new Set(["required", "tooLong", "email", "invalid"])

export const TenantForm = ({
  tenant,
  canReadSensitive,
}: {
  tenant: TenantFormData
  canReadSensitive: boolean
}) => {
  const t = useTranslations("property.tenants.form")
  const tToast = useTranslations("property.tenants.toast")
  const tv = useTranslations("ui.form.validation")
  const router = useRouter()
  const [state, action, pending] = useActionState(saveTenant, initial)
  const isEdit = tenant.id !== null
  const handled = useRef(false)
  const [crExpiry, setCrExpiry] = useState(tenant.cr_expiry_date)

  const guard = useUnsavedChanges()
  const validation = useFieldValidation({
    schema: tenantFormSchema,
    read: readValues,
    ownCodes: OWN_ERROR_CODES,
  })

  useEffect(() => {
    if (state.ok && state.savedId && !handled.current) {
      handled.current = true
      guard.release()
      toast.success(isEdit ? tToast("updated") : tToast("created"))
      router.push(`/tenants/${state.savedId}`)
      router.refresh()
    }
  }, [state, isEdit, router, tToast, guard])

  // A failed validation moves focus to the first errored field (ids equal the
  // error-map keys via TextField below).
  /* submitIssues, never `issues`: a blur that reports an empty field must not
     drag the caret back out of the field the reader just moved to. Focus is
     moved only when a SAVE was refused. */
  useErrorFocus(validation.submitIssues ?? state.fieldErrors)

  const onSubmit = (event: FormEvent<HTMLFormElement>) => {
    if (!validation.check(event.currentTarget)) event.preventDefault()
  }

  const errors: TenantFieldErrors = state.fieldErrors ?? {}
  const err = (key: keyof TenantFieldErrors) => {
    const issue = validation.issues[key]
    if (issue) {
      return issue.own ? t(`errors.${issue.code}`) : tv(issue.code, { max: issue.max ?? "" })
    }
    return errors[key] ? t(`errors.${errors[key]}`) : undefined
  }

  const backHref = isEdit ? `/tenants/${tenant.id}` : "/tenants"

  return (
    <form
      action={action}
      onSubmit={onSubmit}
      noValidate
      className="flex flex-col gap-4"
      {...guard.formProps}
      {...validation.formProps}
    >
      {tenant.id && <input type="hidden" name="id" value={tenant.id} />}

      <FormSection title={t("sectionIdentity")}>
        {/* One name, in the two scripts the office writes in. */}
        <FieldPair>
          <TextField
            name="name_en"
            label={t("nameEn")}
            defaultValue={tenant.name_en}
            error={err("name_en")}
            required
            autoFocus
          />
          <TextField
            name="name_ar"
            label={t("nameAr")}
            defaultValue={tenant.name_ar}
            error={err("name_ar")}
            dir="rtl"
          />
        </FieldPair>
        {/* The two ways to reach the same person. */}
        <FieldPair>
          <TextField
            name="phone"
            label={t("phone")}
            defaultValue={tenant.phone}
            error={err("phone")}
            inputMode="tel"
          />
          <TextField
            name="email"
            label={t("email")}
            defaultValue={tenant.email}
            error={err("email")}
            inputMode="email"
          />
        </FieldPair>
        <TextField
          name="nationality"
          label={t("nationality")}
          defaultValue={tenant.nationality}
          error={err("nationality")}
        />
        {/* Two identity documents for the same person. */}
        <FieldPair>
          <TextField
            name="civil_id"
            label={t("civilId")}
            defaultValue={canReadSensitive ? tenant.civil_id : ""}
            placeholder={canReadSensitive ? undefined : "••••••"}
            error={err("civil_id")}
            numeric
          />
          <TextField
            name="passport_number"
            label={t("passport")}
            defaultValue={canReadSensitive ? tenant.passport_number : ""}
            placeholder={canReadSensitive ? undefined : "••••••"}
            error={err("passport_number")}
          />
        </FieldPair>
        {!canReadSensitive && (
          <p className="text-xs text-muted-foreground">{t("sensitiveHint")}</p>
        )}
      </FormSection>

      <FormSection title={t("sectionEmployment")}>
        <FieldPair>
          <TextField
            name="employer"
            label={t("employer")}
            defaultValue={tenant.employer}
            error={err("employer")}
          />
          <TextField
            name="employer_phone"
            label={t("employerPhone")}
            defaultValue={tenant.employer_phone}
            error={err("employer_phone")}
            inputMode="tel"
          />
        </FieldPair>
      </FormSection>

      {/* A company tenant's CR (0056): the shop leases carry the rest. */}
      <FormSection title={t("sectionCompany")}>
        <FieldPair>
          <TextField
            name="cr_number"
            label={t("crNumber")}
            defaultValue={tenant.cr_number}
            error={err("cr_number")}
            maxLength={40}
            numeric
            dir="ltr"
          />
          <FormField
            id="cr_expiry_date"
            label={t("crExpiry")}
            hint={t("crExpiryHint")}
            error={err("cr_expiry_date")}
          >
            <DatePicker
              id="cr_expiry_date"
              name="cr_expiry_date"
              value={crExpiry}
              onValueChange={guard.track(setCrExpiry)}
              wrapperClassName="max-w-56"
              aria-invalid={err("cr_expiry_date") ? true : undefined}
            />
          </FormField>
        </FieldPair>
      </FormSection>

      <FormSection title={t("sectionEmergency")}>
        <FieldPair>
          <TextField
            name="emergency_contact_name"
            label={t("emergencyName")}
            defaultValue={tenant.emergency_contact_name}
            error={err("emergency_contact_name")}
          />
          <TextField
            name="emergency_contact_phone"
            label={t("emergencyPhone")}
            defaultValue={tenant.emergency_contact_phone}
            error={err("emergency_contact_phone")}
            inputMode="tel"
          />
        </FieldPair>
      </FormSection>

      <FormSection title={t("sectionInternal")}>
        <FormField id="notes" label={t("notes")} error={err("notes")}>
          <Textarea
            id="notes"
            name="notes"
            defaultValue={tenant.notes}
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
  ...props
}: {
  name: string
  label: string
  error?: string
  numeric?: boolean
} & React.ComponentProps<"input">) => (
  <FormField id={name} label={label} error={error} required={required}>
    <Input
      id={name}
      name={name}
      aria-invalid={error ? true : undefined}
      aria-required={required || undefined}
      className={cn(numeric && "numeric")}
      {...props}
    />
  </FormField>
)
