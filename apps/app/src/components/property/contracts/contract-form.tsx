"use client"

import { useActionState, useEffect, useMemo, useRef, useState, type FormEvent } from "react"
import Link from "next/link"
import { useRouter } from "next/navigation"
import { useLocale, useTranslations } from "next-intl"
import { PlusIcon } from "lucide-react"
import { toast } from "sonner"

import { FieldPair, FormActions, FormSection } from "@/components/property/form-shell"
import { FormField } from "@/components/property/form-field"
import { useErrorFocus } from "@/components/property/use-error-focus"
import { useFieldValidation } from "@/components/property/use-field-validation"
import { useUnsavedChanges } from "@/components/property/use-unsaved-changes"
import { CheckboxField } from "@/components/ui/checkbox"
import { CONTROL_TRIGGER } from "@/components/ui/control"
import { DatePicker } from "@/components/ui/date-picker"
import { Input } from "@/components/ui/input"
import { SelectMenu } from "@/components/ui/select-menu"
import { Textarea } from "@/components/ui/textarea"
import type { Locale } from "@/i18n/config"
import { formatDate, omrToBaisa } from "@/lib/format"
import { cn } from "@/lib/utils"
import {
  isShortTermFrequency,
  previewSchedule,
  rentStartDate,
  type GeneratedSchedule,
  type PaymentFrequency,
  type ShortTermSchedule,
} from "@/lib/contracts"

import type { ContractFormState } from "./actions"
import { SchedulePreviewPanel } from "./schedule-preview"
import { contractSchema, paymentFrequencies, shortTermFrequencies } from "./schema"

/** commercial: a shop, office, warehouse or whole building; its lease opens
 *  with the commercial terms showing (0056). */
export type UnitOption = { id: string; label: string; commercial?: boolean }
export type TenantOption = { id: string; label: string }

export type ContractDefaults = {
  unit_id: string
  tenant_id: string
  start_date: string
  end_date: string
  rent_omr: string
  payment_frequency: string
  term_count: string
  term_start_time: string
  deposit_omr: string
  municipality_attested: boolean
  attestation_number: string
  attested_at: string
  pay_by_cheque: boolean
  bank_name: string
  account_name: string
  first_cheque_number: string
  licence_number: string
  licence_expiry_date: string
  permitted_activity: string
  signage_rights: string
  fit_out_until: string
  notes: string
}

const EMPTY: ContractDefaults = {
  unit_id: "",
  tenant_id: "",
  start_date: "",
  end_date: "",
  rent_omr: "",
  payment_frequency: "monthly",
  term_count: "",
  term_start_time: "",
  deposit_omr: "",
  municipality_attested: false,
  attestation_number: "",
  attested_at: "",
  pay_by_cheque: false,
  bank_name: "",
  account_name: "",
  first_cheque_number: "",
  licence_number: "",
  licence_expiry_date: "",
  permitted_activity: "",
  signage_rights: "",
  fit_out_until: "",
  notes: "",
}

type Props = {
  action: (state: ContractFormState, formData: FormData) => Promise<ContractFormState>
  mode: "create" | "renew"
  units: UnitOption[]
  tenants: TenantOption[]
  defaults?: Partial<ContractDefaults>
  /** When adding from a unit page, or renewing, the unit is fixed and shown read-only. */
  lockedUnit?: UnitOption
  lockedTenant?: TenantOption
  cancelHref: string
}

const isDate = (value: string) => /^\d{4}-\d{2}-\d{2}$/.test(value)

/** The codes `form.errors` has its own words for; everything else falls back to
 *  the shared validation wording. */
const OWN_ERROR_CODES = new Set([
  "required",
  "invalid",
  "endBeforeStart",
  "chequeNumberRequired",
  "countRequired",
  "timeRequired",
  "fitOutOutsideTerm",
])

/** FormData → the schema's input shape, mirroring the server action's reader
 *  so the client-side parse sees exactly what the action will. */
const readValues = (fd: FormData) => ({
  unit_id: String(fd.get("unit_id") ?? ""),
  tenant_id: String(fd.get("tenant_id") ?? ""),
  start_date: String(fd.get("start_date") ?? ""),
  end_date: String(fd.get("end_date") ?? ""),
  rent_omr: String(fd.get("rent_omr") ?? ""),
  payment_frequency: String(fd.get("payment_frequency") ?? "monthly"),
  term_count: String(fd.get("term_count") ?? ""),
  term_start_time: String(fd.get("term_start_time") ?? ""),
  deposit_omr: String(fd.get("deposit_omr") ?? ""),
  municipality_attested: String(fd.get("municipality_attested") ?? ""),
  attestation_number: String(fd.get("attestation_number") ?? ""),
  attested_at: String(fd.get("attested_at") ?? ""),
  pay_by_cheque: String(fd.get("pay_by_cheque") ?? ""),
  bank_name: String(fd.get("bank_name") ?? ""),
  account_name: String(fd.get("account_name") ?? ""),
  first_cheque_number: String(fd.get("first_cheque_number") ?? ""),
  licence_number: String(fd.get("licence_number") ?? ""),
  licence_expiry_date: String(fd.get("licence_expiry_date") ?? ""),
  permitted_activity: String(fd.get("permitted_activity") ?? ""),
  signage_rights: String(fd.get("signage_rights") ?? ""),
  fit_out_until: String(fd.get("fit_out_until") ?? ""),
  notes: String(fd.get("notes") ?? ""),
})

export const ContractForm = ({
  action,
  mode,
  units,
  tenants,
  defaults,
  lockedUnit,
  lockedTenant,
  cancelHref,
}: Props) => {
  const t = useTranslations("property.contracts.form")
  const tFreq = useTranslations("property.paymentFrequency")
  const tv = useTranslations("ui.form.validation")
  const locale = useLocale() as Locale
  const router = useRouter()
  const [state, formAction, pending] = useActionState<ContractFormState, FormData>(action, {
    ok: false,
  })
  const values = { ...EMPTY, ...defaults }
  const handled = useRef(false)

  // Preview-driving fields are controlled so the schedule recomputes as they
  // change; the rest stay uncontrolled (defaultValue) to keep the form light.
  const [unitId, setUnitId] = useState(values.unit_id)
  const [tenantId, setTenantId] = useState(values.tenant_id)
  const [startDate, setStartDate] = useState(values.start_date)
  const [endDate, setEndDate] = useState(values.end_date)
  const [rent, setRent] = useState(values.rent_omr)
  const [frequency, setFrequency] = useState(values.payment_frequency)
  const [termCount, setTermCount] = useState(values.term_count)
  const [startTime, setStartTime] = useState(values.term_start_time)
  const [payByCheque, setPayByCheque] = useState(values.pay_by_cheque)
  const [attested, setAttested] = useState(values.municipality_attested)
  const [attestedAt, setAttestedAt] = useState(values.attested_at)
  const [bankName, setBankName] = useState(values.bank_name)
  const [accountName, setAccountName] = useState(values.account_name)
  const [firstCheque, setFirstCheque] = useState(values.first_cheque_number)
  const [licenceExpiry, setLicenceExpiry] = useState(values.licence_expiry_date)
  const [fitOutUntil, setFitOutUntil] = useState(values.fit_out_until)
  // The commercial terms open on their own for a shop or office (or when a
  // renewal already carries them); any lease may switch them on.
  const hasCommercialDefaults = Boolean(
    values.licence_number ||
      values.licence_expiry_date ||
      values.permitted_activity ||
      values.signage_rights ||
      values.fit_out_until
  )
  const [commercial, setCommercial] = useState(
    hasCommercialDefaults || Boolean(lockedUnit?.commercial)
  )

  const guard = useUnsavedChanges()
  /* The SAME zod schema the server action runs, on blur and again on submit
     (§14 rule 5). The form is noValidate — the browser's native bubbles are
     painted in the BROWSER's language, English bubbles in an Arabic office —
     and this refuses a doomed round trip without ever widening what the action
     would accept. The server remains the authority. */
  const validation = useFieldValidation({
    schema: contractSchema,
    read: readValues,
    ownCodes: OWN_ERROR_CODES,
  })

  const onSubmit = (event: FormEvent<HTMLFormElement>) => {
    if (!validation.check(event.currentTarget)) event.preventDefault()
  }

  useEffect(() => {
    if (!state.ok || handled.current) return
    handled.current = true
    guard.release()
    toast.success(t(mode === "renew" ? "renewedToastPlain" : "createdToastPlain"))
    router.push(state.id ? `/contracts/${state.id}` : cancelHref)
  }, [state, mode, cancelHref, router, t, guard])

  // A failed validation — client-side parse or server action alike — moves
  // focus to the first errored field in DOM order (ids equal the error-map
  // keys via FormField), so a term-count error lands on term_count rather
  // than the top Unit select.
  /* submitIssues, never `issues`: a blur that reports an empty field must not
     drag the caret back out of the field the reader just moved to. Focus is
     moved only when a SAVE was refused. */
  useErrorFocus(validation.submitIssues ?? state.fieldErrors)

  const isShort = isShortTermFrequency(frequency)

  const onUnitChange = (next: string) => {
    guard.markDirty()
    setUnitId(next)
    if (units.find((u) => u.id === next)?.commercial) setCommercial(true)
  }

  const schedule: GeneratedSchedule | ShortTermSchedule | null = useMemo(() => {
    if (!isDate(startDate)) return null
    const rentBaisa = omrToBaisa(rent)
    if (rentBaisa == null || rentBaisa <= 0) return null
    if (isShortTermFrequency(frequency)) {
      const count = Number(termCount)
      if (!(termCount.trim() !== "" && Number.isInteger(count) && count > 0)) return null
      if (frequency === "hourly" && !/^\d{2}:\d{2}$/.test(startTime)) return null
      return previewSchedule({
        kind: "short_term",
        startDate,
        rateBaisa: rentBaisa,
        frequency,
        count,
        startTime: startTime || null,
      })
    }
    if (!isDate(endDate) || endDate <= startDate) return null
    return previewSchedule({
      kind: "recurring",
      // The same rule the action applies: rent starts after a rent-free fit-out.
      startDate: rentStartDate(startDate, commercial && isDate(fitOutUntil) ? fitOutUntil : null),
      endDate,
      rentBaisa,
      paymentFrequency: frequency as PaymentFrequency,
      chequePlan:
        payByCheque && firstCheque.trim()
          ? {
              bankName: bankName.trim() || null,
              accountName: accountName.trim() || null,
              firstChequeNumber: firstCheque.trim(),
            }
          : null,
    })
  }, [startDate, endDate, rent, frequency, termCount, startTime, payByCheque, firstCheque, bankName, accountName, commercial, fitOutUntil])

  // The derived checkout of a short stay, shown live beside the count: the
  // engine's own end date (and, for hourly, the computed check-out time).
  const shortPreview: ShortTermSchedule | null =
    isShort && schedule && "endDate" in schedule ? (schedule as ShortTermSchedule) : null

  const fieldError = (key: keyof ContractDefaults) => {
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
      : state.message === "chequeExists"
        ? t("errors.chequeExists")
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
      {/* Unit and tenant. Locked when the contract is anchored to a unit (added
          from the unit page) or renewed (both carried from the prior contract).
          A lease is one agreement between these two, so they are a real pair. */}
      <FormSection title={t("sectionParties")}>
        <FieldPair>
          {lockedUnit ? (
            <FormField id="unit_label" label={t("unit")}>
              <input type="hidden" name="unit_id" value={lockedUnit.id} />
              <p className="numeric flex min-h-8 items-center text-sm">{lockedUnit.label}</p>
            </FormField>
          ) : (
            <FormField id="unit_id" label={t("unit")} required error={fieldError("unit_id")}>
              <SelectMenu
                id="unit_id"
                name="unit_id"
                value={unitId}
                onValueChange={onUnitChange}
                options={units.map((u) => ({ value: u.id, label: u.label }))}
                placeholder={t("unitPlaceholder")}
                searchable
              />
            </FormField>
          )}

          {lockedTenant ? (
            <FormField id="tenant_label" label={t("tenant")}>
              <input type="hidden" name="tenant_id" value={lockedTenant.id} />
              <p className="flex min-h-8 items-center text-sm">{lockedTenant.label}</p>
            </FormField>
          ) : (
            <FormField id="tenant_id" label={t("tenant")} required error={fieldError("tenant_id")}>
              <div className="flex flex-wrap items-center gap-1.5">
                <div className="min-w-40 flex-1">
                  <SelectMenu
                    id="tenant_id"
                    name="tenant_id"
                    value={tenantId}
                    onValueChange={guard.track(setTenantId)}
                    options={tenants.map((tenant) => ({ value: tenant.id, label: tenant.label }))}
                    placeholder={t("tenantPlaceholder")}
                    searchable
                  />
                </div>
                {/* "Add the tenant if they do not exist" (founder note 26). A
                    contract is often typed for a person the office has never
                    recorded, and discovering that mid-form should not mean
                    hunting for the Tenants page. The affordance is a quiet
                    link-pill in the one control dress (control.ts) — invisible
                    on the card until hovered, its words in the brand ink — and
                    it is a NAVIGATION on purpose, not a dialog: the tenant
                    form is a long, validated screen of its own, and cloning it
                    into a popover would fork it. The unsaved-changes guard
                    catches the click while this form is dirty, and after
                    saving the new tenant the office lands back here via the
                    browser. */}
                <Link
                  href="/tenants/new"
                  className={cn(
                    CONTROL_TRIGGER,
                    "inline-flex shrink-0 items-center gap-1 font-medium text-brand-ink",
                    "transition-colors hover:bg-brand-wash motion-reduce:transition-none",
                    "focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background focus-visible:outline-none"
                  )}
                >
                  <PlusIcon className="size-3.5" aria-hidden />
                  {t("newTenant")}
                </Link>
              </div>
            </FormField>
          )}
        </FieldPair>
      </FormSection>

      <FormSection title={t("sectionTerm")}>
        <FormField
          id="payment_frequency"
          label={t("frequency")}
          error={fieldError("payment_frequency")}
        >
          {/* The two families the engine actually generates — a recurring lease
              and a short stay — kept as headed groups, exactly as the optgroups
              did, because choosing between them changes the rest of the form. */}
          <SelectMenu
            id="payment_frequency"
            name="payment_frequency"
            value={frequency}
            onValueChange={guard.track(setFrequency)}
            groups={[
              {
                label: t("recurringGroup"),
                options: paymentFrequencies.map((value) => ({ value, label: tFreq(value) })),
              },
              {
                label: t("shortStayGroup"),
                options: shortTermFrequencies.map((value) => ({ value, label: tFreq(value) })),
              },
            ]}
          />
        </FormField>

        {isShort ? (
          <FieldPair>
            <FormField
              id="start_date"
              label={t("startDate")}
              required
              error={fieldError("start_date")}
            >
              <DatePicker
                id="start_date"
                name="start_date"
                value={startDate}
                onValueChange={guard.track(setStartDate)}
                required
                aria-invalid={fieldError("start_date") ? true : undefined}
              />
            </FormField>
            <FormField
              id="term_count"
              label={t(`countLabel.${frequency}`)}
              required
              error={fieldError("term_count")}
              hint={
                shortPreview
                  ? t("checkoutHint", { date: formatDate(shortPreview.endDate, locale) })
                  : undefined
              }
            >
              <Input
                id="term_count"
                name="term_count"
                inputMode="numeric"
                value={termCount}
                onChange={(e) => setTermCount(e.target.value)}
                aria-required
                className="numeric"
                dir="ltr"
                aria-invalid={fieldError("term_count") ? true : undefined}
              />
            </FormField>
          </FieldPair>
        ) : (
          /* The two ends of one term. */
          <FieldPair>
            <FormField
              id="start_date"
              label={t("startDate")}
              required
              error={fieldError("start_date")}
            >
              <DatePicker
                id="start_date"
                name="start_date"
                value={startDate}
                onValueChange={guard.track(setStartDate)}
                required
                aria-invalid={fieldError("start_date") ? true : undefined}
              />
            </FormField>
            <FormField
              id="end_date"
              label={t("endDate")}
              required
              error={fieldError("end_date")}
            >
              <DatePicker
                id="end_date"
                name="end_date"
                value={endDate}
                onValueChange={guard.track(setEndDate)}
                required
                /* The schema refuses an end on or before the start; the
                   calendar refuses to offer one. */
                min={startDate || undefined}
                aria-invalid={fieldError("end_date") ? true : undefined}
              />
            </FormField>
          </FieldPair>
        )}

        {frequency === "hourly" && (
          <FormField
            id="term_start_time"
            label={t("startTime")}
            required
            error={fieldError("term_start_time")}
            hint={
              shortPreview?.endTime ? t("endTimeHint", { time: shortPreview.endTime }) : undefined
            }
          >
            {/* A clock, not a calendar: there is no time primitive in the kit
                and the OS picker is the right instrument for hh:mm. */}
            <Input
              id="term_start_time"
              name="term_start_time"
              type="time"
              value={startTime}
              onChange={(e) => setStartTime(e.target.value)}
              aria-required
              className="numeric"
              wrapperClassName="max-w-40"
              dir="ltr"
              aria-invalid={fieldError("term_start_time") ? true : undefined}
            />
          </FormField>
        )}
      </FormSection>

      <FormSection title={t("sectionRent")}>
        {/* The rent and the deposit are quoted together on every Omani lease. */}
        <FieldPair>
          <FormField
            id="rent_omr"
            label={isShort ? t("rate") : t("rent")}
            required
            error={fieldError("rent_omr")}
            hint={isShort ? t(`rateHint.${frequency}`) : t("rentHint")}
          >
            <Input
              id="rent_omr"
              name="rent_omr"
              inputMode="decimal"
              value={rent}
              onChange={(e) => setRent(e.target.value)}
              aria-required
              className="numeric"
              dir="ltr"
              aria-invalid={fieldError("rent_omr") ? true : undefined}
            />
          </FormField>
          <FormField
            id="deposit_omr"
            label={t("deposit")}
            error={fieldError("deposit_omr")}
            hint={t("depositHint")}
          >
            <Input
              id="deposit_omr"
              name="deposit_omr"
              inputMode="decimal"
              defaultValue={values.deposit_omr}
              className="numeric"
              dir="ltr"
              aria-invalid={fieldError("deposit_omr") ? true : undefined}
            />
          </FormField>
        </FieldPair>
      </FormSection>

      {/* Municipality attestation (§8.3): Omani tenancy contracts are registered
          with the municipality, and offices track that. */}
      <FormSection title={t("sectionAttestation")}>
        <CheckboxField
          id="municipality_attested"
          name="municipality_attested"
          label={t("attested")}
          description={t("attestedHint")}
          checked={attested}
          onCheckedChange={(next) => {
            guard.markDirty()
            setAttested(next === true)
          }}
        />
        {attested && (
          <FieldPair>
            <FormField
              id="attestation_number"
              label={t("attestationNumber")}
              error={fieldError("attestation_number")}
            >
              <Input
                id="attestation_number"
                name="attestation_number"
                defaultValue={values.attestation_number}
                className="numeric"
                dir="ltr"
                aria-invalid={fieldError("attestation_number") ? true : undefined}
              />
            </FormField>
            <FormField id="attested_at" label={t("attestedAt")} error={fieldError("attested_at")}>
              <DatePicker
                id="attested_at"
                name="attested_at"
                value={attestedAt}
                onValueChange={guard.track(setAttestedAt)}
                aria-invalid={fieldError("attested_at") ? true : undefined}
              />
            </FormField>
          </FieldPair>
        )}
      </FormSection>

      {/* A commercial lease (0056): the municipality licence for the activity
          at this address and its expiry (Lucent alerts at 60 and 30 days), what
          the tenant may trade, the sign they may put up, and a rent-free
          fit-out. A short stay is never a shop lease. */}
      {!isShort && (
        <FormSection title={t("sectionCommercial")}>
          <CheckboxField
            id="commercial_lease"
            label={t("commercialLease")}
            description={t("commercialLeaseHint")}
            checked={commercial}
            onCheckedChange={(next) => {
              guard.markDirty()
              setCommercial(next === true)
            }}
          />
          {commercial && (
            <>
              <FieldPair>
                <FormField
                  id="licence_number"
                  label={t("licenceNumber")}
                  error={fieldError("licence_number")}
                >
                  <Input
                    id="licence_number"
                    name="licence_number"
                    defaultValue={values.licence_number}
                    maxLength={60}
                    className="numeric"
                    dir="ltr"
                    aria-invalid={fieldError("licence_number") ? true : undefined}
                  />
                </FormField>
                <FormField
                  id="licence_expiry_date"
                  label={t("licenceExpiry")}
                  hint={t("licenceExpiryHint")}
                  error={fieldError("licence_expiry_date")}
                >
                  <DatePicker
                    id="licence_expiry_date"
                    name="licence_expiry_date"
                    value={licenceExpiry}
                    onValueChange={guard.track(setLicenceExpiry)}
                    aria-invalid={fieldError("licence_expiry_date") ? true : undefined}
                  />
                </FormField>
              </FieldPair>
              <FormField
                id="permitted_activity"
                label={t("permittedActivity")}
                hint={t("permittedActivityHint")}
                error={fieldError("permitted_activity")}
              >
                <Input
                  id="permitted_activity"
                  name="permitted_activity"
                  defaultValue={values.permitted_activity}
                  maxLength={300}
                  aria-invalid={fieldError("permitted_activity") ? true : undefined}
                />
              </FormField>
              <FormField
                id="signage_rights"
                label={t("signageRights")}
                hint={t("signageRightsHint")}
                error={fieldError("signage_rights")}
              >
                <Textarea
                  id="signage_rights"
                  name="signage_rights"
                  defaultValue={values.signage_rights}
                  rows={2}
                  maxLength={500}
                  aria-invalid={fieldError("signage_rights") ? true : undefined}
                />
              </FormField>
              <FormField
                id="fit_out_until"
                label={t("fitOutUntil")}
                hint={
                  isDate(fitOutUntil)
                    ? t("fitOutRentStarts", {
                        date: formatDate(rentStartDate(startDate || fitOutUntil, fitOutUntil), locale),
                      })
                    : t("fitOutHint")
                }
                error={fieldError("fit_out_until")}
              >
                <DatePicker
                  id="fit_out_until"
                  name="fit_out_until"
                  value={fitOutUntil}
                  onValueChange={guard.track(setFitOutUntil)}
                  min={startDate || undefined}
                  wrapperClassName="max-w-56"
                  aria-invalid={fieldError("fit_out_until") ? true : undefined}
                />
              </FormField>
            </>
          )}
        </FormSection>
      )}

      {/* Post-dated cheques (§8.2): when the tenant pays by cheque, one cheque
          per period is generated with numbers running from the first. A short
          stay is paid upfront and never carries a cheque book (#9). */}
      {!isShort && (
        <FormSection title={t("sectionCheques")}>
          <CheckboxField
            id="pay_by_cheque"
            name="pay_by_cheque"
            label={t("payByCheque")}
            description={t("payByChequeHint")}
            checked={payByCheque}
            onCheckedChange={(next) => {
              guard.markDirty()
              setPayByCheque(next === true)
            }}
          />
          {payByCheque && (
            <>
              <FormField
                id="first_cheque_number"
                label={t("firstChequeNumber")}
                required
                error={fieldError("first_cheque_number")}
                hint={t("firstChequeHint")}
              >
                <Input
                  id="first_cheque_number"
                  name="first_cheque_number"
                  value={firstCheque}
                  onChange={(e) => setFirstCheque(e.target.value)}
                  aria-required
                  className="numeric"
                  wrapperClassName="max-w-56"
                  dir="ltr"
                  aria-invalid={fieldError("first_cheque_number") ? true : undefined}
                />
              </FormField>
              {/* The bank and the name on the cheque: one chequebook. */}
              <FieldPair>
                <FormField id="bank_name" label={t("bankName")} error={fieldError("bank_name")}>
                  <Input
                    id="bank_name"
                    name="bank_name"
                    value={bankName}
                    onChange={(e) => setBankName(e.target.value)}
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
                    value={accountName}
                    onChange={(e) => setAccountName(e.target.value)}
                    aria-invalid={fieldError("account_name") ? true : undefined}
                  />
                </FormField>
              </FieldPair>
            </>
          )}
        </FormSection>
      )}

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

      {/* The preview before commit (§8.3). */}
      <FormSection title={t("scheduleTitle")}>
        <SchedulePreviewPanel schedule={schedule} locale={locale} shortTerm={shortPreview} />
      </FormSection>

      <FormActions
        submitLabel={t(mode === "renew" ? "renewSubmit" : "createSubmit")}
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
