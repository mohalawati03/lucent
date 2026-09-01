"use client"

import * as React from "react"
import { useTranslations } from "next-intl"
import { CircleAlertIcon, Loader2Icon, TriangleAlertIcon } from "lucide-react"
import { toast } from "sonner"

import { Button } from "@/components/ui/button"
import { Checkbox, CheckboxField } from "@/components/ui/checkbox"
import { DatePicker } from "@/components/ui/date-picker"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Radio, RadioField, RadioGroup } from "@/components/ui/radio"
import { SearchInput } from "@/components/ui/search-input"
import { Select } from "@/components/ui/select"
import { Combobox, SelectMenu } from "@/components/ui/select-menu"
import { Textarea } from "@/components/ui/textarea"
import { Toggle, ToggleField } from "@/components/ui/toggle"

import { buildings, pick } from "./data"
import { Block, GroupLabel, Note, Panel, Rail, Spec } from "./kit"

/**
 * FORMS — every control P1 delivered, in every size and every state the office
 * can put it in, including the ones a happy-path demo never shows: disabled,
 * read-only, invalid, indeterminate, empty and pending.
 *
 * A client island because most of these controls are controlled by definition
 * (a SelectMenu, a DatePicker, a Combobox and a Toggle all hold a value), and
 * because the two behaviours worth SEEING rather than reading about — the
 * SearchInput's debounce and the pending submit — need a running page.
 *
 * The island is the whole section rather than one island per control: a reader
 * comparing a select against a date field against a text box wants them in one
 * form, and eleven hydration roots on one page would cost more than one.
 */

/** Label + control + hint or error — the field row the workspace's forms use. */
const Field = ({
  label,
  htmlFor,
  required,
  hint,
  error,
  children,
  className,
}: {
  label: string
  htmlFor?: string
  required?: boolean
  hint?: string
  error?: string
  children: React.ReactNode
  className?: string
}) => (
  <div className={className}>
    <div className="flex flex-col gap-1.5">
      <Label htmlFor={htmlFor} required={required}>
        {label}
      </Label>
      {children}
      {error ? (
        /* The message is text AND an icon, matching the mark inside the field:
           the border is the third signal, never the only one (§3). The id is
           derived from the control's, so the call site can point the control's
           aria-describedby at it — which the erroring fields below do. No
           role="alert" here: these messages are present on first paint, and an
           alert that fires on mount announces itself for nothing. */
        <p
          id={htmlFor && `${htmlFor}-error`}
          className="flex items-start gap-1.5 text-sm text-destructive-ink"
        >
          <CircleAlertIcon aria-hidden className="mt-0.5 size-4 shrink-0" />
          <span>{error}</span>
        </p>
      ) : hint ? (
        <p
          id={htmlFor && `${htmlFor}-hint`}
          className="text-sm text-muted-foreground"
        >
          {hint}
        </p>
      ) : null}
    </div>
  </div>
)

export const ShowcaseForms = ({ locale }: { locale: "en" | "ar" }) => {
  const t = useTranslations("ui.showcase.forms")

  /* ── controlled state, one per control that needs it ───────────────────── */
  const [checkAll, setCheckAll] = React.useState<boolean | "indeterminate">(
    "indeterminate"
  )
  const [radio, setRadio] = React.useState("cheque")
  const [radioInline, setRadioInline] = React.useState("month")
  const [toggleOn, setToggleOn] = React.useState(true)
  const [toggleOff, setToggleOff] = React.useState(false)
  const [portalOn, setPortalOn] = React.useState(true)
  const [remindersOn, setRemindersOn] = React.useState(false)
  const [dateFilled, setDateFilled] = React.useState("2026-08-17")
  const [dateEmpty, setDateEmpty] = React.useState("")
  const [dateFrom, setDateFrom] = React.useState("2026-08-01")
  const [dateTo, setDateTo] = React.useState("2027-07-31")
  const [dateInvalid, setDateInvalid] = React.useState("")
  const [search, setSearch] = React.useState("")
  const [searchFilled, setSearchFilled] = React.useState("100484")
  const [selectFlat, setSelectFlat] = React.useState("")
  const [selectValue, setSelectValue] = React.useState("cleared")
  const [selectHints, setSelectHints] = React.useState("402")
  const [selectGrouped, setSelectGrouped] = React.useState("manager")
  const [combo, setCombo] = React.useState(buildings[0].en)
  const [nativeSelect, setNativeSelect] = React.useState("omr")
  const [pending, setPending] = React.useState(false)

  const buildingOptions = React.useMemo(
    () => buildings.map((b) => ({ value: b.en, label: pick(b, locale) })),
    [locale]
  )

  const submit = (event: React.FormEvent) => {
    event.preventDefault()
    setPending(true)
    // A real pending state rather than a spinner that turns forever: the page
    // is quiet at rest (§5, §6) and the motion only exists while something is
    // genuinely in flight.
    window.setTimeout(() => {
      setPending(false)
      toast.success(t("form.saved"))
    }, 1200)
  }

  return (
    <div className="flex flex-col gap-10">
      {/* ── label ───────────────────────────────────────────────────────────── */}
      <Block id="label" title={t("label.title")} note={t("label.description")}>
        <Panel>
          <Rail>
            <Spec code="<Label>">
              <Label htmlFor="showcase-label-plain">{t("label.plain")}</Label>
            </Spec>
            <Spec code="<Label required>" caption={t("label.requiredCaption")}>
              <Label htmlFor="showcase-label-required" required>
                {t("label.required")}
              </Label>
            </Spec>
            <Spec code="peer-disabled" caption={t("label.disabledCaption")}>
              <div className="flex items-center gap-2">
                <input
                  id="showcase-label-disabled"
                  type="checkbox"
                  disabled
                  className="peer sr-only"
                />
                <Label htmlFor="showcase-label-disabled">
                  {t("label.disabled")}
                </Label>
              </div>
            </Spec>
          </Rail>
        </Panel>
      </Block>

      {/* ── input ───────────────────────────────────────────────────────────── */}
      <Block id="input" title={t("input.title")} note={t("input.description")}>
        <div className="flex flex-col gap-6">
          <div className="flex flex-col gap-4">
            <GroupLabel>{t("sizes")}</GroupLabel>
            <Panel className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
              <Spec code='inputSize="sm"' caption={t("input.sizes.sm")}>
                <Input
                  inputSize="sm"
                  aria-label={t("input.sizes.sm")}
                  defaultValue="402"
                  className="numeric"
                />
              </Spec>
              <Spec code='inputSize="md"' caption={t("input.sizes.md")}>
                <Input
                  inputSize="md"
                  aria-label={t("input.sizes.md")}
                  defaultValue={pick(buildings[0], locale)}
                />
              </Spec>
              <Spec code='inputSize="default"' caption={t("input.sizes.default")}>
                <Input
                  inputSize="default"
                  aria-label={t("input.sizes.default")}
                  defaultValue={pick(buildings[0], locale)}
                />
              </Spec>
              <Spec code='inputSize="xl"' caption={t("input.sizes.xl")}>
                <Input
                  inputSize="xl"
                  aria-label={t("input.sizes.xl")}
                  defaultValue="manager@almanara.om"
                />
              </Spec>
            </Panel>
          </div>

          <div className="flex flex-col gap-4">
            <GroupLabel>{t("states")}</GroupLabel>
            <Panel className="grid gap-5 sm:grid-cols-2 xl:grid-cols-3">
              <Field label={t("input.fields.tenant")} htmlFor="sc-in-empty">
                <Input
                  id="sc-in-empty"
                  placeholder={t("input.placeholder")}
                />
              </Field>
              <Field
                label={t("input.fields.building")}
                htmlFor="sc-in-filled"
                hint={t("input.hint")}
              >
                <Input
                  id="sc-in-filled"
                  defaultValue={pick(buildings[2], locale)}
                />
              </Field>
              <Field
                label={t("input.fields.unit")}
                htmlFor="sc-in-required"
                required
              >
                <Input id="sc-in-required" required defaultValue="7B" />
              </Field>
              <Field label={t("input.fields.disabled")} htmlFor="sc-in-disabled">
                <Input
                  id="sc-in-disabled"
                  disabled
                  defaultValue={pick(buildings[1], locale)}
                />
              </Field>
              <Field
                label={t("input.fields.readOnly")}
                htmlFor="sc-in-readonly"
                hint={t("input.readOnlyHint")}
              >
                <Input id="sc-in-readonly" readOnly defaultValue="100484" className="numeric" />
              </Field>
              <Field
                label={t("input.fields.rent")}
                htmlFor="sc-in-error"
                error={t("input.error")}
              >
                {/* aria-invalid is what lights the border, the ring AND the icon
                    inside the box; the message below is the fourth signal. */}
                <Input
                  id="sc-in-error"
                  aria-invalid
                  aria-describedby="sc-in-error-error"
                  defaultValue="12,50"
                  className="numeric text-end"
                />
              </Field>
              <Field
                label={t("input.fields.money")}
                htmlFor="sc-in-money"
                hint={t("input.moneyHint")}
              >
                {/* Money is tabular and reads to the inline end, in a field as
                    much as in a column, so the decimal points line up between a
                    form and the table it writes into. */}
                <Input
                  id="sc-in-money"
                  inputMode="decimal"
                  defaultValue="1250.000"
                  className="numeric text-end"
                />
              </Field>
              <Field
                label={t("input.fields.document")}
                htmlFor="sc-in-file"
                hint={t("input.fileHint")}
              >
                <Input id="sc-in-file" type="file" className="file:me-2" />
              </Field>
              <Field
                label={t("input.fields.narrow")}
                htmlFor="sc-in-narrow"
                hint={t("input.narrowHint")}
              >
                <Input
                  id="sc-in-narrow"
                  wrapperClassName="max-w-24"
                  defaultValue="24"
                  className="numeric"
                />
              </Field>
            </Panel>
          </div>
        </div>
      </Block>

      {/* ── textarea ────────────────────────────────────────────────────────── */}
      <Block
        id="textarea"
        title={t("textarea.title")}
        note={t("textarea.description")}
      >
        <Panel className="grid gap-5 md:grid-cols-2 xl:grid-cols-4">
          <Field label={t("textarea.fields.note")} htmlFor="sc-ta-sm">
            <Textarea
              id="sc-ta-sm"
              textareaSize="sm"
              rows={2}
              placeholder={t("textarea.placeholder")}
            />
          </Field>
          <Field
            label={t("textarea.fields.reason")}
            htmlFor="sc-ta-md"
            hint={t("textarea.hint")}
          >
            <Textarea
              id="sc-ta-md"
              rows={3}
              defaultValue={t("textarea.filled")}
            />
          </Field>
          <Field label={t("textarea.fields.disabled")} htmlFor="sc-ta-disabled">
            <Textarea
              id="sc-ta-disabled"
              rows={3}
              disabled
              defaultValue={t("textarea.filled")}
            />
          </Field>
          <Field
            label={t("textarea.fields.error")}
            htmlFor="sc-ta-error"
            error={t("textarea.error")}
          >
            <Textarea
              id="sc-ta-error"
              rows={3}
              aria-invalid
              aria-describedby="sc-ta-error-error"
              defaultValue=""
            />
          </Field>
        </Panel>
      </Block>

      {/* ── checkbox ────────────────────────────────────────────────────────── */}
      <Block
        id="checkbox"
        title={t("checkbox.title")}
        note={t("checkbox.description")}
      >
        <div className="flex flex-col gap-6">
          <Panel className="flex flex-col gap-5">
            <GroupLabel>{t("states")}</GroupLabel>
            <Rail className="items-start gap-y-5">
              {/* Uncontrolled where the state is the whole point of the
                  specimen: every box here is genuinely clickable, so the
                  founder can feel the 20px target and the focus ring rather
                  than look at a frozen picture of one. */}
              <Spec code="<Checkbox />" caption={t("checkbox.unchecked")}>
                <Checkbox aria-label={t("checkbox.unchecked")} />
              </Spec>
              <Spec code="defaultChecked" caption={t("checkbox.checked")}>
                <Checkbox defaultChecked aria-label={t("checkbox.checked")} />
              </Spec>
              <Spec
                code='checked="indeterminate"'
                caption={t("checkbox.indeterminate")}
              >
                <Checkbox
                  checked={checkAll}
                  onCheckedChange={(value) => setCheckAll(value === true)}
                  aria-label={t("checkbox.indeterminate")}
                />
              </Spec>
              <Spec code="disabled" caption={t("checkbox.disabled")}>
                <Checkbox disabled aria-label={t("checkbox.disabled")} />
              </Spec>
              <Spec code="disabled checked" caption={t("checkbox.disabledChecked")}>
                <Checkbox
                  disabled
                  checked
                  aria-label={t("checkbox.disabledChecked")}
                />
              </Spec>
              <Spec code="aria-invalid" caption={t("checkbox.invalid")}>
                <Checkbox aria-invalid aria-label={t("checkbox.invalid")} />
              </Spec>
            </Rail>
            <Note>{t("checkbox.hitAreaNote")}</Note>
          </Panel>

          <Panel className="flex flex-col gap-4">
            <GroupLabel>{t("checkbox.fieldTitle")}</GroupLabel>
            <div className="flex flex-col gap-4">
              <CheckboxField
                label={t("checkbox.field1")}
                defaultChecked
              />
              <CheckboxField
                label={t("checkbox.field2")}
                description={t("checkbox.field2Description")}
              />
              <CheckboxField label={t("checkbox.field3")} disabled />
            </div>
          </Panel>
        </div>
      </Block>

      {/* ── radio ───────────────────────────────────────────────────────────── */}
      <Block id="radio" title={t("radio.title")} note={t("radio.description")}>
        <div className="grid gap-4 xl:grid-cols-2">
          <Panel className="flex flex-col gap-4">
            <GroupLabel>{t("radio.fieldTitle")}</GroupLabel>
            <RadioGroup
              value={radio}
              onValueChange={setRadio}
              aria-label={t("radio.groupLabel")}
            >
              <RadioField
                value="cheque"
                label={t("radio.cheque")}
                description={t("radio.chequeDescription")}
              />
              <RadioField
                value="transfer"
                label={t("radio.transfer")}
                description={t("radio.transferDescription")}
              />
              <RadioField value="cash" label={t("radio.cash")} />
              <RadioField
                value="online"
                label={t("radio.online")}
                description={t("radio.onlineDescription")}
                disabled
              />
            </RadioGroup>
          </Panel>
          <Panel className="flex flex-col gap-4">
            <GroupLabel>{t("radio.inlineTitle")}</GroupLabel>
            {/* The bare Radio, laid out inline by the caller: one tab stop, the
                arrows moving between choices, mirrored in Arabic by Radix's own
                direction context. */}
            <RadioGroup
              value={radioInline}
              onValueChange={setRadioInline}
              aria-label={t("radio.inlineLabel")}
              orientation="horizontal"
              className="flex-row flex-wrap gap-x-6 gap-y-3"
            >
              {(
                [
                  ["month", t("radio.month")],
                  ["quarter", t("radio.quarter")],
                  ["year", t("radio.year")],
                ] as const
              ).map(([value, label]) => (
                <div key={value} className="flex items-center gap-2.5">
                  <Radio value={value} id={`sc-radio-${value}`} />
                  <Label htmlFor={`sc-radio-${value}`} className="font-medium">
                    {label}
                  </Label>
                </div>
              ))}
            </RadioGroup>
            <Note>{t("radio.keyboardNote")}</Note>
          </Panel>
        </div>
      </Block>

      {/* ── toggle ──────────────────────────────────────────────────────────── */}
      <Block id="toggle" title={t("toggle.title")} note={t("toggle.description")}>
        <div className="grid gap-4 xl:grid-cols-2">
          <Panel className="flex flex-col gap-5">
            <GroupLabel>{t("states")}</GroupLabel>
            <Rail className="items-start gap-y-5">
              <Spec code="checked={false}" caption={t("toggle.off")}>
                <Toggle
                  checked={toggleOff}
                  onCheckedChange={setToggleOff}
                  aria-label={t("toggle.off")}
                />
              </Spec>
              <Spec code="checked" caption={t("toggle.on")}>
                <Toggle
                  checked={toggleOn}
                  onCheckedChange={setToggleOn}
                  aria-label={t("toggle.on")}
                />
              </Spec>
              <Spec code="disabled" caption={t("toggle.disabledOff")}>
                <Toggle disabled aria-label={t("toggle.disabledOff")} />
              </Spec>
              <Spec code="disabled checked" caption={t("toggle.disabledOn")}>
                <Toggle
                  disabled
                  checked
                  aria-label={t("toggle.disabledOn")}
                />
              </Spec>
            </Rail>
            <Note>{t("toggle.signalsNote")}</Note>
          </Panel>
          <Panel className="flex flex-col gap-5">
            <GroupLabel>{t("toggle.fieldTitle")}</GroupLabel>
            <div className="flex flex-col gap-4">
              <ToggleField
                label={t("toggle.portal")}
                description={t("toggle.portalDescription")}
                checked={portalOn}
                onCheckedChange={setPortalOn}
              />
              <hr className="ledger-rule" />
              <ToggleField
                label={t("toggle.reminders")}
                description={t("toggle.remindersDescription")}
                checked={remindersOn}
                onCheckedChange={setRemindersOn}
              />
              <hr className="ledger-rule" />
              <ToggleField
                label={t("toggle.noWords")}
                checked={toggleOn}
                onCheckedChange={setToggleOn}
                showState={false}
              />
            </div>
          </Panel>
        </div>
      </Block>

      {/* ── select ──────────────────────────────────────────────────────────── */}
      <Block id="select" title={t("select.title")} note={t("select.description")}>
        <div className="flex flex-col gap-6">
          <Panel className="grid gap-5 sm:grid-cols-2 xl:grid-cols-3">
            <Field
              label={t("select.fields.empty")}
              htmlFor="sc-sel-empty"
              hint={t("select.emptyHint")}
            >
              <SelectMenu
                id="sc-sel-empty"
                value={selectFlat}
                onValueChange={setSelectFlat}
                placeholder={t("select.placeholder")}
                options={[
                  { value: "cheque", label: t("radio.cheque") },
                  { value: "transfer", label: t("radio.transfer") },
                  { value: "cash", label: t("radio.cash") },
                ]}
              />
            </Field>
            <Field label={t("select.fields.status")} htmlFor="sc-sel-value">
              <SelectMenu
                id="sc-sel-value"
                value={selectValue}
                onValueChange={setSelectValue}
                options={[
                  { value: "cleared", label: t("select.status.cleared") },
                  { value: "pending", label: t("select.status.pending") },
                  { value: "overdue", label: t("select.status.overdue") },
                  {
                    value: "bounced",
                    label: t("select.status.bounced"),
                    disabled: true,
                  },
                ]}
              />
            </Field>
            <Field
              label={t("select.fields.unit")}
              htmlFor="sc-sel-hints"
              hint={t("select.hintsHint")}
            >
              <SelectMenu
                id="sc-sel-hints"
                value={selectHints}
                onValueChange={setSelectHints}
                options={[
                  { value: "402", label: "402", hint: "1,250.000" },
                  { value: "118", label: "118", hint: "375.500" },
                  { value: "7B", label: "7B", hint: "12,400.000" },
                  { value: "G2", label: "G2", hint: "850.000" },
                ]}
              />
            </Field>
            <Field label={t("select.fields.role")} htmlFor="sc-sel-grouped">
              <SelectMenu
                id="sc-sel-grouped"
                value={selectGrouped}
                onValueChange={setSelectGrouped}
                groups={[
                  {
                    label: t("select.groups.office"),
                    options: [
                      { value: "manager", label: t("select.roles.manager") },
                      { value: "staff", label: t("select.roles.staff") },
                    ],
                  },
                  {
                    label: t("select.groups.outside"),
                    options: [
                      { value: "owner", label: t("select.roles.owner") },
                      { value: "tenant", label: t("select.roles.tenant") },
                    ],
                  },
                ]}
              />
            </Field>
            <Field label={t("select.fields.disabled")} htmlFor="sc-sel-disabled">
              <SelectMenu
                id="sc-sel-disabled"
                value="cleared"
                onValueChange={() => undefined}
                disabled
                options={[
                  { value: "cleared", label: t("select.status.cleared") },
                ]}
              />
            </Field>
            <Field
              label={t("select.fields.narrow")}
              htmlFor="sc-sel-narrow"
              hint={t("select.narrowHint")}
            >
              {/* `w-fit`, NOT the `w-auto` the primitive's own docstring names:
                  the trigger is a block-level flex box, so `width: auto` fills
                  its containing block exactly as the default `w-full` does and
                  the override is inert. Measured on this page. */}
              <SelectMenu
                id="sc-sel-narrow"
                value={selectValue}
                onValueChange={setSelectValue}
                className="w-fit"
                options={[
                  { value: "cleared", label: t("select.status.cleared") },
                  { value: "pending", label: t("select.status.pending") },
                  { value: "overdue", label: t("select.status.overdue") },
                ]}
              />
            </Field>
          </Panel>

          <div className="flex flex-col gap-4">
            <GroupLabel>{t("select.comboTitle")}</GroupLabel>
            <Panel className="grid gap-5 sm:grid-cols-2 xl:grid-cols-3">
              <Field
                label={t("select.fields.building")}
                htmlFor="sc-combo"
                hint={t("select.comboHint")}
              >
                <Combobox
                  id="sc-combo"
                  value={combo}
                  onValueChange={setCombo}
                  options={buildingOptions}
                  placeholder={t("select.placeholder")}
                />
              </Field>
              <Field
                label={t("select.fields.buildingSearchable")}
                htmlFor="sc-combo-alias"
                hint={t("select.searchableHint")}
              >
                <SelectMenu
                  searchable
                  id="sc-combo-alias"
                  value={combo}
                  onValueChange={setCombo}
                  options={buildingOptions}
                  placeholder={t("select.placeholder")}
                />
              </Field>
              <Field
                label={t("select.fields.comboEmpty")}
                htmlFor="sc-combo-empty"
                hint={t("select.comboEmptyHint")}
              >
                <Combobox
                  id="sc-combo-empty"
                  value=""
                  onValueChange={() => undefined}
                  options={[]}
                  placeholder={t("select.placeholder")}
                />
              </Field>
            </Panel>
          </div>

          <div className="flex flex-col gap-4">
            <div className="flex flex-wrap items-center gap-3">
              <GroupLabel>{t("select.nativeTitle")}</GroupLabel>
            </div>
            <Note tone="warning" icon={<TriangleAlertIcon aria-hidden />}>
              {t("select.deprecated")}
            </Note>
            <Panel className="grid gap-5 sm:grid-cols-2 xl:grid-cols-3">
              <Field
                label={t("select.fields.currency")}
                htmlFor="sc-native"
                hint={t("select.nativeHint")}
              >
                <Select
                  id="sc-native"
                  value={nativeSelect}
                  onChange={(event) => setNativeSelect(event.target.value)}
                >
                  <option value="omr">OMR</option>
                  <option value="aed">AED</option>
                  <option value="usd">USD</option>
                </Select>
              </Field>
            </Panel>
          </div>
        </div>
      </Block>

      {/* ── date picker ─────────────────────────────────────────────────────── */}
      <Block id="date" title={t("date.title")} note={t("date.description")}>
        <div className="flex flex-col gap-6">
          <Panel className="grid gap-5 sm:grid-cols-2 xl:grid-cols-3">
            <Field
              label={t("date.fields.empty")}
              htmlFor="sc-date-empty"
              hint={t("date.formatHint")}
            >
              <DatePicker
                id="sc-date-empty"
                value={dateEmpty}
                onValueChange={setDateEmpty}
              />
            </Field>
            <Field label={t("date.fields.due")} htmlFor="sc-date-filled">
              <DatePicker
                id="sc-date-filled"
                value={dateFilled}
                onValueChange={setDateFilled}
              />
            </Field>
            <Field
              label={t("date.fields.disabled")}
              htmlFor="sc-date-disabled"
            >
              <DatePicker
                id="sc-date-disabled"
                value="2026-08-05"
                onValueChange={() => undefined}
                disabled
              />
            </Field>
            <Field
              label={t("date.fields.start")}
              htmlFor="sc-date-from"
              hint={t("date.rangeHint")}
            >
              <DatePicker
                id="sc-date-from"
                value={dateFrom}
                onValueChange={setDateFrom}
                max={dateTo}
              />
            </Field>
            <Field label={t("date.fields.end")} htmlFor="sc-date-to">
              <DatePicker
                id="sc-date-to"
                value={dateTo}
                onValueChange={setDateTo}
                min={dateFrom}
              />
            </Field>
            <Field
              label={t("date.fields.error")}
              htmlFor="sc-date-error"
              error={t("date.error")}
            >
              <DatePicker
                id="sc-date-error"
                value={dateInvalid}
                onValueChange={setDateInvalid}
                aria-invalid
                aria-describedby="sc-date-error-error"
                required
              />
            </Field>
          </Panel>
          <Panel className="flex flex-col gap-4">
            <GroupLabel>{t("sizes")}</GroupLabel>
            <Rail>
              <Spec code='inputSize="sm"'>
                <DatePicker
                  inputSize="sm"
                  aria-label={t("date.fields.due")}
                  value={dateFilled}
                  onValueChange={setDateFilled}
                  wrapperClassName="w-44"
                />
              </Spec>
              <Spec code='inputSize="default"'>
                <DatePicker
                  aria-label={t("date.fields.due")}
                  value={dateFilled}
                  onValueChange={setDateFilled}
                  wrapperClassName="w-44"
                />
              </Spec>
              <Spec code='inputSize="xl"'>
                <DatePicker
                  inputSize="xl"
                  aria-label={t("date.fields.due")}
                  value={dateFilled}
                  onValueChange={setDateFilled}
                  wrapperClassName="w-44"
                />
              </Spec>
            </Rail>
            <Note>{t("date.calendarNote")}</Note>
          </Panel>
        </div>
      </Block>

      {/* ── search ──────────────────────────────────────────────────────────── */}
      <Block id="search" title={t("search.title")} note={t("search.description")}>
        <Panel className="flex flex-col gap-6">
          <div className="grid gap-5 sm:grid-cols-2 xl:grid-cols-3">
            <Spec code="<SearchInput />" caption={t("search.emptyCaption")}>
              <SearchInput
                aria-label={t("search.label")}
                placeholder={t("search.placeholder")}
                value={search}
                onValueChange={setSearch}
              />
            </Spec>
            <Spec code="value + clear" caption={t("search.filledCaption")}>
              <SearchInput
                aria-label={t("search.label")}
                placeholder={t("search.placeholder")}
                value={searchFilled}
                onValueChange={setSearchFilled}
              />
            </Spec>
            <Spec code='inputSize="sm"' caption={t("search.smCaption")}>
              <SearchInput
                inputSize="sm"
                aria-label={t("search.label")}
                placeholder={t("search.placeholder")}
                value={search}
                onValueChange={setSearch}
              />
            </Spec>
          </div>
          {/* The debounce, visible. Type into the first box: the committed value
              below changes once per pause, not once per keystroke. */}
          <div className="flex flex-wrap items-baseline gap-x-2 gap-y-1 rounded-md border border-border bg-muted/60 px-3 py-2">
            <span className="text-sm text-muted-foreground">
              {t("search.committed")}
            </span>
            <code className="numeric font-mono text-2xs text-foreground">
              {search === "" ? t("search.none") : search}
            </code>
          </div>
          <Note>{t("search.debounceNote")}</Note>
        </Panel>
      </Block>

      {/* ── a real form ─────────────────────────────────────────────────────── */}
      <Block
        id="form"
        title={t("form.title")}
        note={t("form.description")}
      >
        <Panel className="flex flex-col gap-5" padded={false}>
          <div className="flex flex-col gap-1 px-4 pt-4">
            <h4 className="heading text-base">{t("form.cardTitle")}</h4>
            <p className="text-sm text-muted-foreground">
              {t("form.cardDescription")}
            </p>
          </div>
          {/* The signature under a card title. */}
          <hr className="ledger-rule" />
          <form onSubmit={submit} className="flex flex-col gap-5 px-4 pb-4">
            <div className="grid gap-5 md:grid-cols-2">
              <Field
                label={t("form.fields.tenant")}
                htmlFor="sc-form-tenant"
                required
              >
                <Input
                  id="sc-form-tenant"
                  required
                  defaultValue="سالم الحبسي"
                />
              </Field>
              <Field
                label={t("form.fields.building")}
                htmlFor="sc-form-building"
                required
              >
                <Combobox
                  id="sc-form-building"
                  value={combo}
                  onValueChange={setCombo}
                  options={buildingOptions}
                  placeholder={t("select.placeholder")}
                />
              </Field>
              <Field
                label={t("form.fields.due")}
                htmlFor="sc-form-due"
                required
              >
                <DatePicker
                  id="sc-form-due"
                  value={dateFilled}
                  onValueChange={setDateFilled}
                  required
                />
              </Field>
              <Field
                label={t("form.fields.amount")}
                htmlFor="sc-form-amount"
                required
                hint={t("form.amountHint")}
              >
                <Input
                  id="sc-form-amount"
                  required
                  inputMode="decimal"
                  defaultValue="1250.000"
                  className="numeric text-end"
                />
              </Field>
              <Field
                label={t("form.fields.method")}
                htmlFor="sc-form-method"
              >
                <SelectMenu
                  id="sc-form-method"
                  value={selectFlat === "" ? "cheque" : selectFlat}
                  onValueChange={setSelectFlat}
                  options={[
                    { value: "cheque", label: t("radio.cheque") },
                    { value: "transfer", label: t("radio.transfer") },
                    { value: "cash", label: t("radio.cash") },
                  ]}
                />
              </Field>
              <Field
                label={t("form.fields.reference")}
                htmlFor="sc-form-ref"
              >
                <Input
                  id="sc-form-ref"
                  defaultValue="100487"
                  className="numeric"
                />
              </Field>
            </div>
            <Field label={t("form.fields.note")} htmlFor="sc-form-note">
              <Textarea
                id="sc-form-note"
                rows={3}
                placeholder={t("textarea.placeholder")}
              />
            </Field>
            <CheckboxField
              label={t("form.receipt")}
              description={t("form.receiptDescription")}
              defaultChecked
            />
            <hr className="ledger-rule" />
            {/* The actions sit at the inline END of the row, so in Arabic they
                move to the left with the reading order and the primary stays
                the last thing the eye reaches. */}
            <div className="flex flex-wrap items-center justify-end gap-2">
              <Button type="button" variant="ghost">
                {t("form.cancel")}
              </Button>
              <Button type="submit" disabled={pending}>
                {pending && <Loader2Icon aria-hidden className="animate-spin" />}
                {pending ? t("form.saving") : t("form.save")}
              </Button>
            </div>
          </form>
        </Panel>
      </Block>
    </div>
  )
}
