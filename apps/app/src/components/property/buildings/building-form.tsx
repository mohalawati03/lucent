"use client"

import { useActionState, useEffect, useRef, type FormEvent } from "react"
import { useRouter } from "next/navigation"
import { useTranslations } from "next-intl"
import { toast } from "sonner"

import { FieldPair, FormActions, FormSection } from "@/components/property/form-shell"
import { FormField } from "@/components/property/form-field"
import { useErrorFocus } from "@/components/property/use-error-focus"
import { useFieldValidation } from "@/components/property/use-field-validation"
import { useUnsavedChanges } from "@/components/property/use-unsaved-changes"
import { Input } from "@/components/ui/input"
import { Textarea } from "@/components/ui/textarea"

import type { BuildingFormState } from "./actions"
import { buildingSchema } from "./schema"

export type BuildingDefaults = {
  name_en: string
  name_ar: string
  address_en: string
  address_ar: string
  area: string
  governorate: string
  municipality_number: string
  plot_number: string
  year_built: string
  latitude: string
  longitude: string
  notes: string
}

const EMPTY: BuildingDefaults = {
  name_en: "",
  name_ar: "",
  address_en: "",
  address_ar: "",
  area: "",
  governorate: "",
  municipality_number: "",
  plot_number: "",
  year_built: "",
  latitude: "",
  longitude: "",
  notes: "",
}

/** The action's own FormData reader, mirrored here so blur, submit and the
 *  server all judge the same values (§14 rule 5). */
const readValues = (fd: FormData): BuildingDefaults => ({
  name_en: String(fd.get("name_en") ?? ""),
  name_ar: String(fd.get("name_ar") ?? ""),
  address_en: String(fd.get("address_en") ?? ""),
  address_ar: String(fd.get("address_ar") ?? ""),
  area: String(fd.get("area") ?? ""),
  governorate: String(fd.get("governorate") ?? ""),
  municipality_number: String(fd.get("municipality_number") ?? ""),
  plot_number: String(fd.get("plot_number") ?? ""),
  year_built: String(fd.get("year_built") ?? ""),
  latitude: String(fd.get("latitude") ?? ""),
  longitude: String(fd.get("longitude") ?? ""),
  notes: String(fd.get("notes") ?? ""),
})

type Props = {
  action: (state: BuildingFormState, formData: FormData) => Promise<BuildingFormState>
  mode: "create" | "edit"
  defaults?: Partial<BuildingDefaults>
  /** Where Cancel returns to, and where a successful save lands. */
  cancelHref: string
}

export const BuildingForm = ({ action, mode, defaults, cancelHref }: Props) => {
  const t = useTranslations("property.buildings.form")
  const tv = useTranslations("ui.form.validation")
  const router = useRouter()
  const [state, formAction, pending] = useActionState<BuildingFormState, FormData>(
    action,
    { ok: false }
  )
  const values = { ...EMPTY, ...defaults }
  const handled = useRef(false)

  const guard = useUnsavedChanges()
  const validation = useFieldValidation({ schema: buildingSchema, read: readValues })

  useEffect(() => {
    if (!state.ok || handled.current) return
    handled.current = true
    // Released BEFORE the push: what was just saved is not an unsaved change.
    guard.release()
    toast.success(t(mode === "create" ? "createdToast" : "savedToast"))
    router.push(state.id ? `/buildings/${state.id}` : cancelHref)
  }, [state, mode, cancelHref, router, t, guard])

  useErrorFocus(state.fieldErrors)

  const onSubmit = (event: FormEvent<HTMLFormElement>) => {
    if (!validation.check(event.currentTarget)) event.preventDefault()
  }

  const fieldError = (key: keyof BuildingDefaults) => {
    const issue = validation.issues[key]
    if (issue) {
      return issue.own ? t(`errors.${issue.code}`) : tv(issue.code, { max: issue.max ?? "" })
    }
    const code = state.fieldErrors?.[key]
    return code ? t(`errors.${code}`) : undefined
  }

  const topError =
    state.message === "readOnly"
      ? t("errors.readOnly")
      : state.message === "server"
        ? t("errors.server")
        : undefined

  return (
    /* noValidate: the browser paints its own required bubble in the BROWSER's
       language rather than the page's (§5). The same schema does that job
       below, in the office language, on every control. */
    <form
      action={formAction}
      onSubmit={onSubmit}
      noValidate
      className="flex flex-col gap-4"
      {...guard.formProps}
      {...validation.formProps}
    >
      <FormSection title={t("sectionIdentity")}>
        {/* The bilingual pair: one name, written twice, in the two scripts this
            office works in. Side by side is the only arrangement that shows
            they are one field and not two. */}
        <FieldPair>
          <FormField id="name_en" label={t("nameEn")} required error={fieldError("name_en")}>
            <Input
              id="name_en"
              name="name_en"
              defaultValue={values.name_en}
              maxLength={200}
              aria-required
              aria-invalid={fieldError("name_en") ? true : undefined}
            />
          </FormField>
          <FormField id="name_ar" label={t("nameAr")} error={fieldError("name_ar")}>
            <Input
              id="name_ar"
              name="name_ar"
              defaultValue={values.name_ar}
              maxLength={200}
              dir="rtl"
              aria-invalid={fieldError("name_ar") ? true : undefined}
            />
          </FormField>
        </FieldPair>
      </FormSection>

      <FormSection title={t("sectionAddress")}>
        <FieldPair>
          <FormField id="address_en" label={t("addressEn")} error={fieldError("address_en")}>
            <Input
              id="address_en"
              name="address_en"
              defaultValue={values.address_en}
              aria-invalid={fieldError("address_en") ? true : undefined}
            />
          </FormField>
          <FormField id="address_ar" label={t("addressAr")} error={fieldError("address_ar")}>
            <Input
              id="address_ar"
              name="address_ar"
              defaultValue={values.address_ar}
              dir="rtl"
              aria-invalid={fieldError("address_ar") ? true : undefined}
            />
          </FormField>
        </FieldPair>
        <FieldPair>
          <FormField id="area" label={t("area")} error={fieldError("area")}>
            <Input
              id="area"
              name="area"
              defaultValue={values.area}
              aria-invalid={fieldError("area") ? true : undefined}
            />
          </FormField>
          <FormField id="governorate" label={t("governorate")} error={fieldError("governorate")}>
            <Input
              id="governorate"
              name="governorate"
              defaultValue={values.governorate}
              aria-invalid={fieldError("governorate") ? true : undefined}
            />
          </FormField>
        </FieldPair>
        {/* A coordinate is half a location; the two are never read apart. */}
        <FieldPair>
          <FormField id="latitude" label={t("latitude")} error={fieldError("latitude")}>
            <Input
              id="latitude"
              name="latitude"
              inputMode="decimal"
              defaultValue={values.latitude}
              className="numeric"
              dir="ltr"
              aria-invalid={fieldError("latitude") ? true : undefined}
            />
          </FormField>
          <FormField id="longitude" label={t("longitude")} error={fieldError("longitude")}>
            <Input
              id="longitude"
              name="longitude"
              inputMode="decimal"
              defaultValue={values.longitude}
              className="numeric"
              dir="ltr"
              aria-invalid={fieldError("longitude") ? true : undefined}
            />
          </FormField>
        </FieldPair>
      </FormSection>

      <FormSection title={t("sectionRegistration")}>
        <FieldPair>
          <FormField
            id="municipality_number"
            label={t("municipalityNumber")}
            error={fieldError("municipality_number")}
          >
            <Input
              id="municipality_number"
              name="municipality_number"
              defaultValue={values.municipality_number}
              className="numeric"
              aria-invalid={fieldError("municipality_number") ? true : undefined}
            />
          </FormField>
          <FormField id="plot_number" label={t("plotNumber")} error={fieldError("plot_number")}>
            <Input
              id="plot_number"
              name="plot_number"
              defaultValue={values.plot_number}
              className="numeric"
              aria-invalid={fieldError("plot_number") ? true : undefined}
            />
          </FormField>
        </FieldPair>
        <FormField
          id="year_built"
          label={t("yearBuilt")}
          error={fieldError("year_built")}
          hint={t("yearBuiltHint")}
        >
          {/* A four-digit year has no twin, so it takes its own row — and the
              box is sized to the number rather than to the column. */}
          <Input
            id="year_built"
            name="year_built"
            inputMode="numeric"
            defaultValue={values.year_built}
            className="numeric"
            wrapperClassName="max-w-40"
            dir="ltr"
            aria-invalid={fieldError("year_built") ? true : undefined}
          />
        </FormField>
      </FormSection>

      <FormSection title={t("sectionInternal")}>
        <FormField id="notes" label={t("notes")} error={fieldError("notes")} hint={t("notesHint")}>
          <Textarea
            id="notes"
            name="notes"
            defaultValue={values.notes}
            rows={3}
            maxLength={4000}
            aria-invalid={fieldError("notes") ? true : undefined}
          />
        </FormField>
      </FormSection>

      <FormActions
        submitLabel={t("save")}
        savingLabel={t("saving")}
        pending={pending}
        cancelLabel={t("cancel")}
        onCancel={() => guard.leave(cancelHref)}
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
