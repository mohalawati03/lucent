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
import { CheckboxField } from "@/components/ui/checkbox"
import { Input } from "@/components/ui/input"
import { SelectMenu } from "@/components/ui/select-menu"
import { Textarea } from "@/components/ui/textarea"

import type { UnitFormState } from "./actions"
import { incomeUnitTypes, spaceUnitTypes, unitSchema, unitStatuses } from "./schema"
import { DatePicker } from "@/components/ui/date-picker"
import { isIncomeSource } from "@/lib/units"

export type UnitDefaults = {
  building_id: string
  unit_number: string
  floor: string
  type: string
  bedrooms: string
  bathrooms: string
  area_sqm: string
  furnished: boolean
  status: string
  market_rent_omr: string
  electricity_account: string
  water_account: string
  permit_number: string
  permit_expiry_date: string
  notes: string
}

const EMPTY: UnitDefaults = {
  building_id: "",
  unit_number: "",
  floor: "",
  type: "apartment",
  bedrooms: "",
  bathrooms: "",
  area_sqm: "",
  furnished: false,
  status: "vacant",
  market_rent_omr: "",
  electricity_account: "",
  water_account: "",
  permit_number: "",
  permit_expiry_date: "",
  notes: "",
}

/** The action's own FormData reader, mirrored here so blur, submit and the
 *  server all judge the same values (§14 rule 5). */
const readValues = (fd: FormData) => ({
  building_id: String(fd.get("building_id") ?? ""),
  unit_number: String(fd.get("unit_number") ?? ""),
  floor: String(fd.get("floor") ?? ""),
  type: String(fd.get("type") ?? "apartment"),
  bedrooms: String(fd.get("bedrooms") ?? ""),
  bathrooms: String(fd.get("bathrooms") ?? ""),
  area_sqm: String(fd.get("area_sqm") ?? ""),
  furnished: String(fd.get("furnished") ?? ""),
  status: String(fd.get("status") ?? "vacant"),
  market_rent_omr: String(fd.get("market_rent_omr") ?? ""),
  electricity_account: String(fd.get("electricity_account") ?? ""),
  water_account: String(fd.get("water_account") ?? ""),
  permit_number: String(fd.get("permit_number") ?? ""),
  permit_expiry_date: String(fd.get("permit_expiry_date") ?? ""),
  notes: String(fd.get("notes") ?? ""),
})

type Props = {
  action: (state: UnitFormState, formData: FormData) => Promise<UnitFormState>
  mode: "create" | "edit"
  buildings: { id: string; name: string }[]
  defaults?: Partial<UnitDefaults>
  /** Set when adding from a building page: the building is fixed and hidden. */
  lockedBuildingId?: string
  cancelHref: string
}

export const UnitForm = ({
  action,
  mode,
  buildings,
  defaults,
  lockedBuildingId,
  cancelHref,
}: Props) => {
  const t = useTranslations("property.units.form")
  const tType = useTranslations("property.units.type")
  const tStatus = useTranslations("property.units.status")
  const tv = useTranslations("ui.form.validation")
  const router = useRouter()
  const [state, formAction, pending] = useActionState<UnitFormState, FormData>(action, {
    ok: false,
  })
  const values = {
    ...EMPTY,
    ...defaults,
    building_id: lockedBuildingId ?? defaults?.building_id ?? "",
  }
  const handled = useRef(false)

  // Each closed control holds its value here and posts it through the hidden
  // input Radix mounts beside the trigger, under the same name as before.
  const [buildingId, setBuildingId] = useState(values.building_id)
  const [type, setType] = useState(values.type)
  const [status, setStatus] = useState(values.status)
  const [permitExpiry, setPermitExpiry] = useState(values.permit_expiry_date)
  // A billboard or a parking space has no bedrooms; it has a permit (0056).
  const incomeSource = isIncomeSource(type)
  const showPermit = incomeSource || Boolean(values.permit_number || values.permit_expiry_date)

  const guard = useUnsavedChanges()
  const validation = useFieldValidation({ schema: unitSchema, read: readValues })

  useEffect(() => {
    if (!state.ok || handled.current) return
    handled.current = true
    guard.release()
    toast.success(t(mode === "create" ? "createdToast" : "savedToast"))
    router.push(state.id ? `/units/${state.id}` : cancelHref)
  }, [state, mode, cancelHref, router, t, guard])

  useErrorFocus(state.fieldErrors)

  const onSubmit = (event: FormEvent<HTMLFormElement>) => {
    if (!validation.check(event.currentTarget)) event.preventDefault()
  }

  const fieldError = (key: keyof UnitDefaults) => {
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
    <form
      action={formAction}
      onSubmit={onSubmit}
      noValidate
      className="flex flex-col gap-4"
      {...guard.formProps}
      {...validation.formProps}
    >
      <FormSection title={t("sectionUnit")}>
        {lockedBuildingId ? (
          <input type="hidden" name="building_id" value={lockedBuildingId} />
        ) : (
          <FormField
            id="building_id"
            label={t("building")}
            required
            error={fieldError("building_id")}
          >
            <SelectMenu
              id="building_id"
              name="building_id"
              value={buildingId}
              onValueChange={guard.track(setBuildingId)}
              options={buildings.map((b) => ({ value: b.id, label: b.name }))}
              placeholder={t("buildingPlaceholder")}
              /* A list that grows with the portfolio gets a search field over
                 it; a fixed handful of choices does not. */
              searchable
            />
          </FormField>
        )}

        <FieldPair>
          <FormField
            id="unit_number"
            label={t("unitNumber")}
            required
            error={fieldError("unit_number")}
          >
            <Input
              id="unit_number"
              name="unit_number"
              defaultValue={values.unit_number}
              maxLength={40}
              className="numeric"
              aria-required
              aria-invalid={fieldError("unit_number") ? true : undefined}
            />
          </FormField>
          <FormField id="floor" label={t("floor")} error={fieldError("floor")} hint={t("floorHint")}>
            <Input
              id="floor"
              name="floor"
              inputMode="numeric"
              defaultValue={values.floor}
              className="numeric"
              dir="ltr"
              aria-invalid={fieldError("floor") ? true : undefined}
            />
          </FormField>
        </FieldPair>

        {/* Two classifications of the same unit, read together. */}
        <FieldPair>
          <FormField id="type" label={t("type")} error={fieldError("type")}>
            <SelectMenu
              id="type"
              name="type"
              value={type}
              onValueChange={guard.track(setType)}
              groups={[
                {
                  label: t("typeGroupSpaces"),
                  options: spaceUnitTypes.map((value) => ({ value, label: tType(value) })),
                },
                {
                  label: t("typeGroupIncome"),
                  options: incomeUnitTypes.map((value) => ({ value, label: tType(value) })),
                },
              ]}
            />
          </FormField>
          <FormField id="status" label={t("status")} error={fieldError("status")}>
            <SelectMenu
              id="status"
              name="status"
              value={status}
              onValueChange={guard.track(setStatus)}
              options={unitStatuses.map((value) => ({ value, label: tStatus(value) }))}
            />
          </FormField>
        </FieldPair>
      </FormSection>

      {incomeSource && (
        <p className="-mt-1 text-sm text-muted-foreground">{t("incomeSourceNote")}</p>
      )}

      {showPermit && (
        <FormSection title={t("sectionPermit")}>
          <FieldPair>
            <FormField
              id="permit_number"
              label={t("permitNumber")}
              error={fieldError("permit_number")}
            >
              <Input
                id="permit_number"
                name="permit_number"
                defaultValue={values.permit_number}
                maxLength={60}
                className="numeric"
                dir="ltr"
                aria-invalid={fieldError("permit_number") ? true : undefined}
              />
            </FormField>
            <FormField
              id="permit_expiry_date"
              label={t("permitExpiry")}
              hint={t("permitExpiryHint")}
              error={fieldError("permit_expiry_date")}
            >
              <DatePicker
                id="permit_expiry_date"
                name="permit_expiry_date"
                value={permitExpiry}
                onValueChange={guard.track(setPermitExpiry)}
                aria-invalid={fieldError("permit_expiry_date") ? true : undefined}
              />
            </FormField>
          </FieldPair>
        </FormSection>
      )}

      {!incomeSource && (
      <FormSection title={t("sectionLayout")}>
        <FieldPair>
          <FormField id="bedrooms" label={t("bedrooms")} error={fieldError("bedrooms")}>
            <Input
              id="bedrooms"
              name="bedrooms"
              inputMode="numeric"
              defaultValue={values.bedrooms}
              className="numeric"
              dir="ltr"
              aria-invalid={fieldError("bedrooms") ? true : undefined}
            />
          </FormField>
          <FormField id="bathrooms" label={t("bathrooms")} error={fieldError("bathrooms")}>
            <Input
              id="bathrooms"
              name="bathrooms"
              inputMode="numeric"
              defaultValue={values.bathrooms}
              className="numeric"
              dir="ltr"
              aria-invalid={fieldError("bathrooms") ? true : undefined}
            />
          </FormField>
        </FieldPair>
        <FormField id="area_sqm" label={t("area")} error={fieldError("area_sqm")}>
          <Input
            id="area_sqm"
            name="area_sqm"
            inputMode="decimal"
            defaultValue={values.area_sqm}
            className="numeric"
            wrapperClassName="max-w-48"
            dir="ltr"
            aria-invalid={fieldError("area_sqm") ? true : undefined}
          />
        </FormField>
        {/* A real 20px box with the brand as its tick, not `accent-color` on the
            operating system's own widget. It still posts "furnished=on". */}
        <CheckboxField
          id="furnished"
          name="furnished"
          label={t("furnished")}
          defaultChecked={values.furnished}
          onCheckedChange={guard.markDirty}
        />
      </FormSection>
      )}

      <FormSection title={t("sectionRent")}>
        <FormField
          id="market_rent_omr"
          label={t("marketRent")}
          error={fieldError("market_rent_omr")}
          hint={t("marketRentHint")}
        >
          <Input
            id="market_rent_omr"
            name="market_rent_omr"
            inputMode="decimal"
            defaultValue={values.market_rent_omr}
            className="numeric"
            wrapperClassName="max-w-48"
            dir="ltr"
            aria-invalid={fieldError("market_rent_omr") ? true : undefined}
          />
        </FormField>
        {/* Two meter accounts for the same unit: one thing, in two utilities. */}
        <FieldPair>
          <FormField
            id="electricity_account"
            label={t("electricityAccount")}
            error={fieldError("electricity_account")}
          >
            <Input
              id="electricity_account"
              name="electricity_account"
              defaultValue={values.electricity_account}
              className="numeric"
              dir="ltr"
              aria-invalid={fieldError("electricity_account") ? true : undefined}
            />
          </FormField>
          <FormField
            id="water_account"
            label={t("waterAccount")}
            error={fieldError("water_account")}
          >
            <Input
              id="water_account"
              name="water_account"
              defaultValue={values.water_account}
              className="numeric"
              dir="ltr"
              aria-invalid={fieldError("water_account") ? true : undefined}
            />
          </FormField>
        </FieldPair>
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
