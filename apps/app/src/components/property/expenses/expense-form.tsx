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
import { CheckboxField } from "@/components/ui/checkbox"
import { DatePicker } from "@/components/ui/date-picker"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { SelectMenu } from "@/components/ui/select-menu"
import { Textarea } from "@/components/ui/textarea"

import type { ExpenseFormState } from "./actions"
import { expenseCategories, expenseRecurrences, expenseSchema } from "./schema"

export type ExpenseUnit = { id: string; building_id: string; label: string }

export type ExpenseDefaults = {
  building_id: string
  unit_id: string
  category: string
  amount_omr: string
  tax_omr: string
  expense_date: string
  vendor: string
  invoice_number: string
  billable_to_owner: boolean
  recurrence: string
  recurs_until: string
  notes: string
}

const today = () => new Date().toISOString().slice(0, 10)

const EMPTY: ExpenseDefaults = {
  building_id: "",
  unit_id: "",
  category: "maintenance",
  amount_omr: "",
  tax_omr: "",
  expense_date: "",
  vendor: "",
  invoice_number: "",
  billable_to_owner: true,
  recurrence: "none",
  recurs_until: "",
  notes: "",
}

/** The action's own FormData reader, mirrored here so blur, submit and the
 *  server all judge the same values (§14 rule 5). */
const readValues = (fd: FormData) => ({
  building_id: String(fd.get("building_id") ?? ""),
  unit_id: String(fd.get("unit_id") ?? ""),
  category: String(fd.get("category") ?? "other"),
  amount_omr: String(fd.get("amount_omr") ?? ""),
  tax_omr: String(fd.get("tax_omr") ?? ""),
  expense_date: String(fd.get("expense_date") ?? ""),
  vendor: String(fd.get("vendor") ?? ""),
  invoice_number: String(fd.get("invoice_number") ?? ""),
  billable_to_owner: String(fd.get("billable_to_owner") ?? ""),
  recurrence: String(fd.get("recurrence") ?? "none"),
  recurs_until: String(fd.get("recurs_until") ?? ""),
  notes: String(fd.get("notes") ?? ""),
})

const OWN_CODES = new Set(["untilBeforeStart"])

type Props = {
  action: (state: ExpenseFormState, formData: FormData) => Promise<ExpenseFormState>
  mode: "create" | "edit"
  buildings: { id: string; name: string }[]
  units: ExpenseUnit[]
  defaults?: Partial<ExpenseDefaults>
  /** Set when adding from a building page: the building is fixed and hidden. */
  lockedBuildingId?: string
  /** Set when adding from a unit page: both building and unit are fixed. */
  lockedUnitId?: string
  /** The name of an invoice already attached (edit), shown with a replace hint. */
  currentInvoiceName?: string | null
  /** Set when editing one repeat of a recurring expense: it cannot itself repeat. */
  isOccurrence?: boolean
  cancelHref: string
}

export const ExpenseForm = ({
  action,
  mode,
  buildings,
  units,
  defaults,
  lockedBuildingId,
  lockedUnitId,
  currentInvoiceName,
  isOccurrence = false,
  cancelHref,
}: Props) => {
  const t = useTranslations("property.expenses.form")
  const tCategory = useTranslations("property.expenses.category")
  const tRecurrence = useTranslations("property.expenses.recurrence")
  const tv = useTranslations("ui.form.validation")
  const router = useRouter()
  const [state, formAction, pending] = useActionState<ExpenseFormState, FormData>(action, {
    ok: false,
  })
  const values = {
    ...EMPTY,
    expense_date: today(),
    ...defaults,
    building_id: lockedBuildingId ?? defaults?.building_id ?? "",
    unit_id: lockedUnitId ?? defaults?.unit_id ?? "",
  }
  const [buildingId, setBuildingId] = useState(values.building_id)
  const [unitId, setUnitId] = useState(values.unit_id)
  const [category, setCategory] = useState(values.category)
  const [expenseDate, setExpenseDate] = useState(values.expense_date)
  const [recurrence, setRecurrence] = useState(values.recurrence || "none")
  const [recursUntil, setRecursUntil] = useState(values.recurs_until)
  const [invoiceName, setInvoiceName] = useState<string | null>(null)
  const handled = useRef(false)

  const guard = useUnsavedChanges()
  const validation = useFieldValidation({
    schema: expenseSchema,
    read: readValues,
    ownCodes: OWN_CODES,
  })

  useEffect(() => {
    if (!state.ok || handled.current) return
    handled.current = true
    guard.release()
    toast.success(t(mode === "create" ? "createdToast" : "savedToast"))
    router.push(state.id ? `/expenses/${state.id}` : cancelHref)
  }, [state, mode, cancelHref, router, t, guard])

  useErrorFocus(state.fieldErrors)

  const onSubmit = (event: FormEvent<HTMLFormElement>) => {
    if (!validation.check(event.currentTarget)) event.preventDefault()
  }

  // A building-level expense has no unit; only that building's units are offered.
  const unitOptions = useMemo(
    () => units.filter((u) => u.building_id === buildingId),
    [units, buildingId]
  )

  /* Moving the building drops a unit that no longer belongs to it. The old
     markup did this by remounting the <select> on a `key`; a held value has to
     say it out loud. */
  const onBuildingChange = (next: string) => {
    guard.markDirty()
    setBuildingId(next)
    setUnitId("")
  }

  const fieldError = (key: keyof ExpenseDefaults | "invoice") => {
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
      <FormSection title={t("sectionWhat")}>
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
              onValueChange={onBuildingChange}
              options={buildings.map((b) => ({ value: b.id, label: b.name }))}
              placeholder={t("buildingPlaceholder")}
              searchable
            />
          </FormField>
        )}

        {lockedUnitId ? (
          <input type="hidden" name="unit_id" value={lockedUnitId} />
        ) : (
          <FormField
            id="unit_id"
            label={t("unit")}
            hint={t("unitHint")}
            error={fieldError("unit_id")}
          >
            {/* "No unit" is a real option carrying the empty value the action
                already reads as a building-level expense — the searchable
                control keeps its label visible, where a Radix Select would
                render an empty value as its placeholder. */}
            <SelectMenu
              id="unit_id"
              name="unit_id"
              value={unitId}
              onValueChange={guard.track(setUnitId)}
              options={[
                { value: "", label: t("noUnit") },
                ...unitOptions.map((u) => ({ value: u.id, label: u.label })),
              ]}
              placeholder={t("noUnit")}
              disabled={!buildingId}
              searchable
            />
          </FormField>
        )}

        <FormField id="category" label={t("category")} error={fieldError("category")}>
          <SelectMenu
            id="category"
            name="category"
            value={category}
            onValueChange={guard.track(setCategory)}
            options={expenseCategories.map((value) => ({
              value,
              label: tCategory(value),
            }))}
          />
        </FormField>
      </FormSection>

      <FormSection title={t("sectionMoney")}>
        <FormField id="expense_date" label={t("date")} required error={fieldError("expense_date")}>
          {/* Typed as well as clicked: the field takes dd/mm/yyyy from the
              keyboard and normalises on blur, and still posts the ISO string
              `<input type="date">` posted. */}
          <DatePicker
            id="expense_date"
            name="expense_date"
            value={expenseDate}
            onValueChange={guard.track(setExpenseDate)}
            required
            wrapperClassName="max-w-56"
            aria-invalid={fieldError("expense_date") ? true : undefined}
          />
        </FormField>

        {/* How often it comes back (0056). A repeat is written on its date by
            the daily job, an ordinary expense from then on. One repeat of a
            series cannot itself repeat, so its form says where it came from. */}
        {isOccurrence ? (
          <>
            <input type="hidden" name="recurrence" value="none" />
            <p className="text-sm text-muted-foreground">{t("occurrenceNote")}</p>
          </>
        ) : (
          <FieldPair>
            <FormField id="recurrence" label={t("repeats")} hint={t("repeatsHint")}>
              <SelectMenu
                id="recurrence"
                name="recurrence"
                value={recurrence}
                onValueChange={guard.track(setRecurrence)}
                options={expenseRecurrences.map((value) => ({
                  value,
                  label: tRecurrence(value),
                }))}
              />
            </FormField>
            {recurrence !== "none" && (
              <FormField
                id="recurs_until"
                label={t("until")}
                hint={t("untilHint")}
                error={fieldError("recurs_until")}
              >
                <DatePicker
                  id="recurs_until"
                  name="recurs_until"
                  value={recursUntil}
                  onValueChange={guard.track(setRecursUntil)}
                  wrapperClassName="max-w-56"
                  aria-invalid={fieldError("recurs_until") ? true : undefined}
                />
              </FormField>
            )}
          </FieldPair>
        )}

        {/* A figure and its tax: one amount, stated twice. */}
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

        {/* The hint is the box's own description now, not a stray paragraph
            pulled back under it with a negative margin. */}
        <CheckboxField
          id="billable_to_owner"
          name="billable_to_owner"
          label={t("billable")}
          description={t("billableHint")}
          defaultChecked={values.billable_to_owner}
          onCheckedChange={guard.markDirty}
        />
      </FormSection>

      <FormSection title={t("sectionInvoice")}>
        <FieldPair>
          <FormField id="vendor" label={t("vendor")} error={fieldError("vendor")}>
            <Input
              id="vendor"
              name="vendor"
              defaultValue={values.vendor}
              maxLength={200}
              aria-invalid={fieldError("vendor") ? true : undefined}
            />
          </FormField>
          <FormField
            id="invoice_number"
            label={t("invoiceNumber")}
            error={fieldError("invoice_number")}
          >
            <Input
              id="invoice_number"
              name="invoice_number"
              defaultValue={values.invoice_number}
              maxLength={100}
              className="numeric"
              dir="ltr"
              aria-invalid={fieldError("invoice_number") ? true : undefined}
            />
          </FormField>
        </FieldPair>

        <FormField
          id="invoice"
          label={t("invoice")}
          hint={t("invoiceHint")}
          error={fieldError("invoice")}
        >
          {currentInvoiceName && (
            <p className="text-xs text-muted-foreground">
              {t("currentInvoice", { name: currentInvoiceName })}
            </p>
          )}
          {/* The native input paints its OWN "Choose File / No file chosen" in
              the BROWSER's language, not the page's (§5) — English chrome in an
              Arabic office, and the one string on this form that never went
              through next-intl. So it keeps its place in the tab order and its
              picker, and goes visually hidden behind a translated label and our
              own filename readout. Exactly what LogoField and AvatarField
              already do; the posted field is unchanged. */}
          <input
            id="invoice"
            name="invoice"
            type="file"
            accept="image/jpeg,application/pdf"
            onChange={(e) => setInvoiceName(e.target.files?.[0]?.name ?? null)}
            className="sr-only"
          />
          <div className="flex flex-wrap items-center gap-3">
            <Label
              htmlFor="invoice"
              className="cursor-pointer rounded-md border border-input bg-card px-2.5 py-1 text-sm font-medium hover:bg-brand-wash/60 pointer-coarse:min-h-11 pointer-coarse:py-2.5"
            >
              {t("chooseFile")}
            </Label>
            <span className="min-w-0 truncate text-sm text-muted-foreground">
              {invoiceName ?? t("noFileChosen")}
            </span>
          </div>
        </FormField>
      </FormSection>

      <FormSection title={t("sectionInternal")}>
        <FormField id="notes" label={t("notes")} error={fieldError("notes")}>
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
