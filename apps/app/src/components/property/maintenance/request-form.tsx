"use client"

import { useActionState, useEffect, useMemo, useRef, useState, type FormEvent } from "react"
import { useRouter } from "next/navigation"
import { useLocale, useTranslations } from "next-intl"
import { ArrowLeftIcon, CheckIcon, ChevronRightIcon } from "lucide-react"
import { RadioGroup as RadioGroupPrimitive } from "radix-ui"
import { toast } from "sonner"

import { FieldPair, FormActions, FormSection } from "@/components/property/form-shell"
import { FormField } from "@/components/property/form-field"
import { useErrorFocus } from "@/components/property/use-error-focus"
import { useFieldValidation } from "@/components/property/use-field-validation"
import { useUnsavedChanges } from "@/components/property/use-unsaved-changes"
import { Input } from "@/components/ui/input"
import { SelectMenu } from "@/components/ui/select-menu"
import { Textarea } from "@/components/ui/textarea"
import { cn } from "@/lib/utils"

import { createMaintenanceRequest, type CreateState } from "./actions"
import { createSchema, maintenancePriorities } from "./schema"

type UnitOption = { id: string; label: string }

/** The action's own reader, mirrored so blur, submit and the server all judge
 *  the same values (§14 rule 5). */
const readValues = (fd: FormData) => ({
  unit_id: String(fd.get("unit_id") ?? ""),
  title: String(fd.get("title") ?? ""),
  description: String(fd.get("description") ?? ""),
  category: String(fd.get("category") ?? ""),
  priority: String(fd.get("priority") ?? "normal"),
})

/* ── the unit picker ─────────────────────────────────────────────────────────
 *
 * Founder notes 23 and 25: choosing the unit for a fault should read the way
 * the office thinks about its portfolio — building first, then the unit — and
 * it should organise units the one way the rest of the product does (named
 * under their building, in unit-number order), so this form and the other
 * create screens feel like one product. The searchable select this replaces
 * flattened "Al Noor · 402" strings into one long menu; with several buildings
 * the reader did the grouping in their head, and the search field existed only
 * to compensate for that flatness.
 *
 * So the picker is TWO STEPS IN ONE PLACE. With more than one building the
 * panel first lists the buildings — clean rows: name and unit count — and
 * tapping one swaps the SAME panel to that building's units behind a quiet
 * back arrow. With exactly one building there is nothing to choose first and
 * its units appear immediately. The rows wear the select popover's own grammar
 * (brand wash on the active row, a tick in a reserved end lane), so the panel
 * reads as the select opened flat on the page rather than as a new invention;
 * behind a building the list is short enough to scan, and past a dozen rows
 * the panel scrolls inside itself.
 *
 * The submitted contract is untouched: one hidden input still posts `unit_id`
 * with the same unit id the select posted, so the schema and the server action
 * never hear about the redesign. Building identity is read back out of the
 * labels the page already composes ("building · unit"): the LAST separator
 * splits them, because a building's display name is free text that could carry
 * the mark itself while a unit number never does — and a label with no mark at
 * all (a unit whose building row is gone) falls into a quiet "other units"
 * bucket at the end rather than vanishing.
 */
const GROUP_MARK = " · "

type UnitRow = { id: string; unitLabel: string }
type BuildingGroup = { key: string; name: string | null; units: UnitRow[] }

const buildGroups = (units: UnitOption[], locale: string): BuildingGroup[] => {
  const map = new Map<string, BuildingGroup>()
  for (const unit of units) {
    const at = unit.label.lastIndexOf(GROUP_MARK)
    const name = at === -1 ? null : unit.label.slice(0, at)
    const key = name ?? ""
    const group = map.get(key) ?? { key, name, units: [] }
    group.units.push({
      id: unit.id,
      unitLabel: at === -1 ? unit.label : unit.label.slice(at + GROUP_MARK.length),
    })
    map.set(key, group)
  }
  // Buildings in the office's own alphabet; units keep the page's order
  // (unit number, ascending), the same order the grouped selects show.
  return [...map.values()].sort((a, b) => {
    if (a.name == null) return 1
    if (b.name == null) return -1
    return a.name.localeCompare(b.name, locale)
  })
}

/** One row's geometry, shared by every row the panel draws so a building row
 *  and a unit row cannot drift apart; the states are the select popover's own
 *  pair (the measured brand wash and its ink), keyboard and pointer alike. */
const PICKER_ROW =
  /* ps/pe rather than px, so the unit rows can widen ONLY the end side for the
     tick's lane without the merge dropping the start padding with it. */
  "flex w-full cursor-pointer items-center gap-2 rounded-md ps-2.5 pe-2.5 py-2 text-sm text-start outline-none select-none pointer-coarse:min-h-11"
const PICKER_ROW_STATE =
  "hover:bg-brand-wash hover:text-brand-ink focus-visible:bg-brand-wash focus-visible:text-brand-ink"

const UnitPicker = ({
  groups,
  value,
  onValueChange,
  invalid,
}: {
  groups: BuildingGroup[]
  value: string
  onValueChange: (next: string) => void
  invalid: boolean
}) => {
  const t = useTranslations("property.maintenance.form")
  const single = groups.length === 1
  const [openKey, setOpenKey] = useState<string | null>(single ? groups[0].key : null)
  const open = openKey == null ? null : (groups.find((group) => group.key === openKey) ?? null)

  return (
    <div
      /* The panel IS the field: it carries the id the label points at and the
         one a refused save focuses (tabIndex -1, the same landing an errored
         input offers). The hairline is the schedule preview's inset-panel
         device — the one edge allowed inside a form section, because a white
         panel on the white card has no other edge at all — and it turns
         destructive only while the field actually carries a message, the same
         rule the required mark follows. */
      id="unit_id"
      tabIndex={-1}
      role="group"
      aria-label={t("unit")}
      aria-describedby={invalid ? "unit_id-error" : undefined}
      className={cn(
        "flex flex-col rounded-lg border bg-card p-1.5 outline-none",
        invalid ? "border-destructive" : "border-border"
      )}
    >
      {groups.length === 0 ? (
        <p className="px-2.5 py-2 text-sm text-muted-foreground">{t("noUnits")}</p>
      ) : open == null ? (
        /* Step one: the buildings. The keyed remount replays a plain fade on
           each swap — the panel breathes to its next view, nothing travels —
           and motion-reduce stills it. The building holding the current choice
           shows that unit in the brand ink where the count would sit, so a
           reader browsing other buildings never loses sight of what is chosen
           (the hidden input keeps posting it, exactly as a closed select keeps
           its value while its popover is being browsed). */
        <div
          key="buildings"
          className="flex max-h-72 flex-col overflow-y-auto animate-in fade-in-0 motion-reduce:animate-none"
        >
          {groups.map((group) => {
            const chosen = group.units.find((unit) => unit.id === value)
            return (
              <button
                key={group.key}
                type="button"
                onClick={() => setOpenKey(group.key)}
                className={cn(PICKER_ROW, PICKER_ROW_STATE)}
              >
                <span className="truncate">{group.name ?? t("otherUnits")}</span>
                {chosen ? (
                  <span className="numeric ms-auto shrink-0 text-xs font-medium text-brand-ink">
                    {chosen.unitLabel}
                  </span>
                ) : (
                  <span className="numeric ms-auto shrink-0 text-xs text-muted-foreground">
                    {t("unitCount", { count: group.units.length })}
                  </span>
                )}
                <ChevronRightIcon
                  className="size-4 shrink-0 text-muted-foreground rtl:-scale-x-100"
                  aria-hidden
                />
              </button>
            )
          })}
        </div>
      ) : (
        /* Step two: one building's units. Radix's RadioGroup rather than a
           hand-rolled listbox: one tab stop, arrows that move AND choose the
           way native radios do, and direction from the app's
           DirectionProvider so they run the right way in Arabic. The group
           does not post itself — the hidden input above the picker does —
           which is what lets the choice survive a wander back through the
           buildings list. */
        <div
          key={open.key}
          className="flex max-h-72 flex-col overflow-y-auto animate-in fade-in-0 motion-reduce:animate-none"
        >
          {single ? (
            /* One building: nothing to go back to, so its name is a quiet
               group label — the same caps the grouped selects use. */
            <p className="label-caps px-2.5 pt-1 pb-0.5 text-muted-foreground">
              {open.name ?? t("otherUnits")}
            </p>
          ) : (
            <button
              type="button"
              onClick={() => setOpenKey(null)}
              aria-label={t("backToBuildings")}
              className={cn(PICKER_ROW, PICKER_ROW_STATE, "font-medium")}
            >
              <ArrowLeftIcon
                className="size-4 shrink-0 text-muted-foreground rtl:-scale-x-100"
                aria-hidden
              />
              <span className="truncate">{open.name ?? t("otherUnits")}</span>
            </button>
          )}
          <RadioGroupPrimitive.Root
            value={value}
            onValueChange={onValueChange}
            aria-label={t("unit")}
            aria-required
            aria-invalid={invalid || undefined}
            className="flex flex-col"
          >
            {open.units.map((unit) => (
              <RadioGroupPrimitive.Item
                key={unit.id}
                value={unit.id}
                /* pe-9 reserves the tick's end lane so a label never shifts
                   when the choice moves — the select rows' rule. */
                className={cn(
                  PICKER_ROW,
                  PICKER_ROW_STATE,
                  "relative pe-9 data-[state=checked]:font-medium"
                )}
              >
                <span className="numeric truncate">{unit.unitLabel}</span>
                <RadioGroupPrimitive.Indicator className="absolute end-2.5 flex items-center">
                  <CheckIcon className="size-4 text-brand-ink" aria-hidden />
                </RadioGroupPrimitive.Indicator>
              </RadioGroupPrimitive.Item>
            ))}
          </RadioGroupPrimitive.Root>
        </div>
      )}
    </div>
  )
}

/**
 * The office "raise a request" form (§8.8): staff report a fault for a unit,
 * whether or not it has a tenant. The unit is chosen here (or fixed when the
 * form is opened from a unit page); the tenant is resolved server-side from the
 * unit's live lease, never entered. Mirrors the unit-form pattern.
 */
export const RequestForm = ({
  units,
  lockedUnit,
  cancelHref,
}: {
  units: UnitOption[]
  lockedUnit?: UnitOption
  cancelHref: string
}) => {
  const t = useTranslations("property.maintenance.form")
  const tPriority = useTranslations("property.maintenance.priority")
  const tv = useTranslations("ui.form.validation")
  const locale = useLocale()
  const router = useRouter()
  const [state, formAction, pending] = useActionState<CreateState, FormData>(
    createMaintenanceRequest,
    { ok: false }
  )
  const handled = useRef(false)
  const formRef = useRef<HTMLFormElement>(null)

  // Both controls post through a hidden input under the same name as before,
  // so their value lives here: the unit behind the two-step picker, the
  // priority behind its closed popover.
  const [unitId, setUnitId] = useState(lockedUnit?.id ?? "")
  const [priority, setPriority] = useState<string>("normal")

  const groups = useMemo(() => buildGroups(units, locale), [units, locale])

  const guard = useUnsavedChanges()
  const validation = useFieldValidation({ schema: createSchema, read: readValues })
  const { revalidate } = validation

  useEffect(() => {
    if (!state.ok || handled.current) return
    handled.current = true
    // Released BEFORE the push: the record it saved is not an unsaved change.
    guard.release()
    toast.success(t("createdToast"))
    router.push(state.id ? `/maintenance/${state.id}` : cancelHref)
  }, [state, cancelHref, router, t, guard])

  /* The picker commits by click, never by blur, so a "required" left over from
     a refused save is cleared here the moment a unit is chosen — after the
     commit, so the FormData the schema re-reads already holds the new id. */
  useEffect(() => {
    if (formRef.current) revalidate(formRef.current)
  }, [unitId, revalidate])

  /* submitIssues, never `issues`: a blur that reports an empty field must not
     drag the caret back out of the field the reader just moved to. Focus is
     moved only when a SAVE was refused. */
  useErrorFocus(validation.submitIssues ?? state.fieldErrors)

  const onSubmit = (event: FormEvent<HTMLFormElement>) => {
    if (!validation.check(event.currentTarget)) event.preventDefault()
  }

  const fieldError = (key: string) => {
    const issue = validation.issues[key]
    if (issue) {
      return issue.own ? t(`errors.${issue.code}`) : tv(issue.code, { max: issue.max ?? "" })
    }
    const code = state.fieldErrors?.[key as keyof NonNullable<CreateState["fieldErrors"]>]
    return code ? t(`errors.${code}`) : undefined
  }

  const topError =
    state.message === "readOnly"
      ? t("errors.readOnly")
      : state.message === "server"
        ? t("errors.server")
        : undefined

  return (
    /* noValidate: the browser's own required bubble is painted in the BROWSER's
       language, not the office's (§5), and a hidden input cannot legally host
       one at all. The same schema does the job below. */
    <form
      ref={formRef}
      action={formAction}
      onSubmit={onSubmit}
      noValidate
      className="flex flex-col gap-4"
      {...guard.formProps}
      {...validation.formProps}
    >
      <FormSection title={t("sectionUnit")}>
        {lockedUnit ? (
          <>
            <input type="hidden" name="unit_id" value={lockedUnit.id} />
            <p className="text-sm text-muted-foreground">
              {t("unitFixed", { unit: lockedUnit.label })}
            </p>
          </>
        ) : (
          <FormField id="unit_id" label={t("unit")} required error={fieldError("unit_id")}>
            <input type="hidden" name="unit_id" value={unitId} />
            <UnitPicker
              groups={groups}
              value={unitId}
              onValueChange={guard.track(setUnitId)}
              invalid={Boolean(fieldError("unit_id"))}
            />
          </FormField>
        )}
      </FormSection>

      <FormSection title={t("sectionFault")}>
        <FormField id="title" label={t("title")} required error={fieldError("title")}>
          <Input
            id="title"
            name="title"
            maxLength={200}
            autoComplete="off"
            aria-required
            aria-invalid={fieldError("title") ? true : undefined}
          />
        </FormField>

        {/* Genuinely paired: two short classifiers of the same fault. */}
        <FieldPair>
          <FormField
            id="category"
            label={t("category")}
            error={fieldError("category")}
            hint={t("categoryHint")}
          >
            <Input id="category" name="category" maxLength={100} autoComplete="off" />
          </FormField>
          <FormField id="priority" label={t("priority")} error={fieldError("priority")}>
            <SelectMenu
              id="priority"
              name="priority"
              value={priority}
              onValueChange={guard.track(setPriority)}
              options={maintenancePriorities.map((value) => ({
                value,
                label: tPriority(value),
              }))}
            />
          </FormField>
        </FieldPair>

        <FormField id="description" label={t("description")} error={fieldError("description")}>
          <Textarea id="description" name="description" rows={4} maxLength={2000} />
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
