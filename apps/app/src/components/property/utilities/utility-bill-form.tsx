"use client"

import {
  useActionState,
  useEffect,
  useMemo,
  useRef,
  useState,
  type FormEvent,
} from "react"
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
import { SelectMenu } from "@/components/ui/select-menu"
import { Textarea } from "@/components/ui/textarea"

import {
  billResponsibles,
  billStatuses,
  utilityBillSchema,
  utilityTypes,
  type UtilityBillFormState,
} from "./schema"

export type UtilityBillDefaults = {
  unit_id: string
  type: string
  period_start: string
  period_end: string
  previous_reading: string
  current_reading: string
  amount_omr: string
  tax_omr: string
  due_date: string
  status: string
  responsible: string
  bill_number: string
  notes: string
}

export type UnitOption = { id: string; label: string; buildingName: string }

const EMPTY: UtilityBillDefaults = {
  unit_id: "",
  type: "electricity",
  period_start: "",
  period_end: "",
  previous_reading: "",
  current_reading: "",
  amount_omr: "",
  tax_omr: "",
  due_date: "",
  status: "unpaid",
  responsible: "tenant",
  bill_number: "",
  notes: "",
}

/** The action's own FormData reader, mirrored here so blur, submit and the
 *  server all judge the same values (§14 rule 5). */
const readValues = (fd: FormData) => ({
  unit_id: String(fd.get("unit_id") ?? ""),
  type: String(fd.get("type") ?? "electricity"),
  period_start: String(fd.get("period_start") ?? ""),
  period_end: String(fd.get("period_end") ?? ""),
  previous_reading: String(fd.get("previous_reading") ?? ""),
  current_reading: String(fd.get("current_reading") ?? ""),
  amount_omr: String(fd.get("amount_omr") ?? ""),
  tax_omr: String(fd.get("tax_omr") ?? ""),
  due_date: String(fd.get("due_date") ?? ""),
  status: String(fd.get("status") ?? "unpaid"),
  responsible: String(fd.get("responsible") ?? "tenant"),
  bill_number: String(fd.get("bill_number") ?? ""),
  notes: String(fd.get("notes") ?? ""),
})

type Props = {
  action: (state: UtilityBillFormState, formData: FormData) => Promise<UtilityBillFormState>
  mode: "create" | "edit"
  /** Selectable units, grouped by building, for the standalone new-bill form. */
  units?: UnitOption[]
  /** The unit, fixed and hidden when adding from a unit page. */
  lockedUnit?: { id: string; label: string }
  defaults?: Partial<UtilityBillDefaults>
  /** Where cancel and a successful save land (the unit page, or the list). */
  returnTo: string
}

/**
 * The manual utility-bill form (§8.7). Omani providers expose no API, so the
 * office types every bill. Meter readings are optional: when both are present a
 * live consumption figure is shown, but it is INFORMATIONAL only, the amount
 * field always holds the figure the office reads off the paper bill (§8.7). The
 * action validates again on the server (§14 rule 5) and converts OMR to baisa.
 */
export const UtilityBillForm = ({
  action,
  mode,
  units = [],
  lockedUnit,
  defaults,
  returnTo,
}: Props) => {
  const t = useTranslations("property.utilities.form")
  const tType = useTranslations("property.utilities.type")
  const tStatus = useTranslations("property.utilities.billStatus")
  const tResp = useTranslations("property.utilities.responsible")
  const tv = useTranslations("ui.form.validation")
  const router = useRouter()
  const [state, formAction, pending] = useActionState<UtilityBillFormState, FormData>(action, {
    ok: false,
  })
  const values = { ...EMPTY, ...defaults, unit_id: lockedUnit?.id ?? defaults?.unit_id ?? "" }
  const handled = useRef(false)

  const [unitId, setUnitId] = useState(values.unit_id)
  const [type, setType] = useState(values.type)
  const [periodStart, setPeriodStart] = useState(values.period_start)
  const [periodEnd, setPeriodEnd] = useState(values.period_end)
  const [dueDate, setDueDate] = useState(values.due_date)
  const [responsible, setResponsible] = useState(values.responsible)
  const [status, setStatus] = useState(values.status)
  const [previous, setPrevious] = useState(values.previous_reading)
  const [current, setCurrent] = useState(values.current_reading)

  const guard = useUnsavedChanges()
  const validation = useFieldValidation({ schema: utilityBillSchema, read: readValues })

  // Units grouped by building for a readable picker (§12); a real office holds
  // many units, so they are named under their building rather than in one flat
  // list.
  const grouped = useMemo(() => {
    const map = new Map<string, UnitOption[]>()
    for (const u of units) {
      const list = map.get(u.buildingName) ?? []
      list.push(u)
      map.set(u.buildingName, list)
    }
    return [...map.entries()].map(([label, list]) => ({
      label,
      options: list.map((u) => ({ value: u.id, label: u.label })),
    }))
  }, [units])

  const consumption = useMemo(() => {
    if (previous.trim() === "" || current.trim() === "") return null
    const p = Number(previous)
    const c = Number(current)
    if (!Number.isFinite(p) || !Number.isFinite(c)) return null
    return c - p
  }, [previous, current])

  useEffect(() => {
    if (!state.ok || handled.current) return
    handled.current = true
    guard.release()
    toast.success(t(mode === "create" ? "createdToast" : "savedToast"))
    router.push(returnTo)
  }, [state, mode, returnTo, router, t, guard])

  useErrorFocus(state.fieldErrors)

  const onSubmit = (event: FormEvent<HTMLFormElement>) => {
    if (!validation.check(event.currentTarget)) event.preventDefault()
  }

  const fieldError = (key: keyof UtilityBillDefaults) => {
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
      <FormSection title={t("sectionBill")}>
        {lockedUnit ? (
          <>
            <input type="hidden" name="unit_id" value={lockedUnit.id} />
            <p className="text-sm text-muted-foreground">
              {t("forUnit", { unit: lockedUnit.label })}
            </p>
          </>
        ) : (
          <FormField id="unit_id" label={t("unit")} required error={fieldError("unit_id")}>
            {/* Grouped under the building each unit belongs to, exactly as the
                <optgroup> did, and searchable because the list is as long as
                the portfolio. */}
            <SelectMenu
              id="unit_id"
              name="unit_id"
              value={unitId}
              onValueChange={guard.track(setUnitId)}
              groups={grouped}
              placeholder={t("unitPlaceholder")}
              searchable
            />
          </FormField>
        )}

        <FieldPair>
          <FormField id="type" label={t("type")} error={fieldError("type")}>
            <SelectMenu
              id="type"
              name="type"
              value={type}
              onValueChange={guard.track(setType)}
              options={utilityTypes.map((value) => ({ value, label: tType(value) }))}
            />
          </FormField>
          <FormField
            id="bill_number"
            label={t("billNumber")}
            error={fieldError("bill_number")}
            hint={t("billNumberHint")}
          >
            <Input
              id="bill_number"
              name="bill_number"
              defaultValue={values.bill_number}
              maxLength={80}
              className="numeric"
              dir="ltr"
              aria-invalid={fieldError("bill_number") ? true : undefined}
            />
          </FormField>
        </FieldPair>
      </FormSection>

      <FormSection title={t("sectionPeriod")}>
        {/* A period is one thing with two ends. */}
        <FieldPair>
          <FormField
            id="period_start"
            label={t("periodStart")}
            required
            error={fieldError("period_start")}
          >
            <DatePicker
              id="period_start"
              name="period_start"
              value={periodStart}
              onValueChange={guard.track(setPeriodStart)}
              required
              aria-invalid={fieldError("period_start") ? true : undefined}
            />
          </FormField>
          <FormField
            id="period_end"
            label={t("periodEnd")}
            required
            error={fieldError("period_end")}
          >
            <DatePicker
              id="period_end"
              name="period_end"
              value={periodEnd}
              onValueChange={guard.track(setPeriodEnd)}
              required
              /* The schema refuses an end on or before the start; the picker
                 refuses to offer one. */
              min={periodStart || undefined}
              aria-invalid={fieldError("period_end") ? true : undefined}
            />
          </FormField>
        </FieldPair>
        <FormField id="due_date" label={t("dueDate")} error={fieldError("due_date")}>
          <DatePicker
            id="due_date"
            name="due_date"
            value={dueDate}
            onValueChange={guard.track(setDueDate)}
            wrapperClassName="max-w-56"
            aria-invalid={fieldError("due_date") ? true : undefined}
          />
        </FormField>
      </FormSection>

      {/* Meter readings are OPTIONAL and INFORMATIONAL (§8.7): the consumption
          they imply is shown, but the amount below is always what the office
          types from the paper bill, never a computed number. */}
      <FormSection title={t("readingsLegend")}>
        <FieldPair>
          <FormField
            id="previous_reading"
            label={t("previousReading")}
            error={fieldError("previous_reading")}
          >
            <Input
              id="previous_reading"
              name="previous_reading"
              inputMode="decimal"
              value={previous}
              onChange={(e) => setPrevious(e.target.value)}
              className="numeric"
              dir="ltr"
              aria-invalid={fieldError("previous_reading") ? true : undefined}
            />
          </FormField>
          <FormField
            id="current_reading"
            label={t("currentReading")}
            error={fieldError("current_reading")}
          >
            <Input
              id="current_reading"
              name="current_reading"
              inputMode="decimal"
              value={current}
              onChange={(e) => setCurrent(e.target.value)}
              className="numeric"
              dir="ltr"
              aria-invalid={fieldError("current_reading") ? true : undefined}
            />
          </FormField>
        </FieldPair>
        <p className="numeric text-sm text-muted-foreground" aria-live="polite">
          {consumption == null
            ? t("consumptionHint")
            : t("consumptionValue", { n: consumption })}
        </p>
      </FormSection>

      <FormSection title={t("sectionAmount")}>
        <FieldPair>
          <FormField
            id="amount_omr"
            label={t("amount")}
            required
            error={fieldError("amount_omr")}
            hint={t("amountHint")}
          >
            <Input
              id="amount_omr"
              name="amount_omr"
              inputMode="decimal"
              defaultValue={values.amount_omr}
              className="numeric"
              dir="ltr"
              aria-required
              aria-invalid={fieldError("amount_omr") ? true : undefined}
            />
          </FormField>
          <FormField id="tax_omr" label={t("tax")} error={fieldError("tax_omr")} hint={t("taxHint")}>
            <Input
              id="tax_omr"
              name="tax_omr"
              inputMode="decimal"
              defaultValue={values.tax_omr}
              className="numeric"
              dir="ltr"
              aria-invalid={fieldError("tax_omr") ? true : undefined}
            />
          </FormField>
        </FieldPair>
        <FieldPair>
          <FormField id="responsible" label={t("responsible")} error={fieldError("responsible")}>
            <SelectMenu
              id="responsible"
              name="responsible"
              value={responsible}
              onValueChange={guard.track(setResponsible)}
              options={billResponsibles.map((value) => ({ value, label: tResp(value) }))}
            />
          </FormField>
          <FormField id="status" label={t("status")} error={fieldError("status")}>
            <SelectMenu
              id="status"
              name="status"
              value={status}
              onValueChange={guard.track(setStatus)}
              options={billStatuses.map((value) => ({ value, label: tStatus(value) }))}
            />
          </FormField>
        </FieldPair>
      </FormSection>

      <FormSection title={t("sectionInternal")}>
        <FormField id="notes" label={t("notes")} error={fieldError("notes")}>
          <Textarea
            id="notes"
            name="notes"
            defaultValue={values.notes}
            rows={3}
            maxLength={2000}
            aria-invalid={fieldError("notes") ? true : undefined}
          />
        </FormField>
      </FormSection>

      <FormActions
        submitLabel={t("save")}
        savingLabel={t("saving")}
        pending={pending}
        cancelLabel={t("cancel")}
        onCancel={() => guard.leave(returnTo)}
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
