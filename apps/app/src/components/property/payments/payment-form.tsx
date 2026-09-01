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
import { DatePicker } from "@/components/ui/date-picker"
import { Input } from "@/components/ui/input"
import { SelectMenu } from "@/components/ui/select-menu"
import { Textarea } from "@/components/ui/textarea"
import { baisaToOmrInput } from "@/lib/format"

import { recordPaymentAction } from "./actions"
import {
  methodsWithReference,
  paymentMethods,
  paymentSchema,
  type PaymentFormState,
  type PaymentMethod,
} from "./schema"

export type ContractOption = { id: string; label: string }

/** An open rent charge the payment can be applied to. Manager-only: staff hold
 *  no SELECT on rent_charges, so this list is empty for them and the charge
 *  selector never renders. */
export type ChargeOption = {
  id: string
  label: string
  outstandingBaisa: number
}

/** The message codes `form.errors` translates itself; anything else degrades to
 *  the shared validation wording. */
const OWN_ERROR_CODES = new Set(["required", "invalid", "tooLong", "contractRequired"])

/** FormData → the schema's input shape, mirroring the server action's reader
 *  so the client-side parse sees exactly what the action will. */
const readValues = (fd: FormData) => ({
  contract_id: String(fd.get("contract_id") ?? ""),
  rent_charge_id: String(fd.get("rent_charge_id") ?? ""),
  method: String(fd.get("method") ?? "cash"),
  amount_omr: String(fd.get("amount_omr") ?? ""),
  reference: String(fd.get("reference") ?? ""),
  received_at: String(fd.get("received_at") ?? ""),
  notes: String(fd.get("notes") ?? ""),
})

type Props = {
  /** The contract, fixed when recording from a contract, unit or charge. */
  lockedContract?: ContractOption
  /** Selectable contracts for the quick-add, when no contract is fixed. */
  contracts?: ContractOption[]
  /** Open charges for the fixed contract (manager only); empty otherwise. */
  charges?: ChargeOption[]
  /** Charge to preselect, arriving from a ledger row (§8.4.2). */
  preselectedChargeId?: string | null
  /** The rent, prefilled when no specific charge is chosen. */
  defaultAmountBaisa?: number | null
  defaultReceivedAt: string
  cancelHref: string
}

/**
 * The record-payment form (§8.5). It posts to the record-payment server action,
 * which validates on the server too (§14 rule 5), turns OMR into baisa (§7), and
 * calls the money engine's race-safe RPC (public.record_payment, migration 0014)
 * that inserts the payment (receipt number assigned by trigger) and applies it to
 * the charge(s). On success a toast names the issued receipt and the office lands
 * on the payment, where the numbered PDF downloads.
 */
export const PaymentForm = ({
  lockedContract,
  contracts = [],
  charges = [],
  preselectedChargeId = null,
  defaultAmountBaisa = null,
  defaultReceivedAt,
  cancelHref,
}: Props) => {
  const t = useTranslations("property.payments.form")
  const tMethod = useTranslations("property.payments.method")
  const tv = useTranslations("ui.form.validation")
  const router = useRouter()
  const [state, formAction, pending] = useActionState<PaymentFormState, FormData>(
    recordPaymentAction,
    { ok: false }
  )
  const handled = useRef(false)

  const initialCharge =
    preselectedChargeId && charges.some((c) => c.id === preselectedChargeId)
      ? preselectedChargeId
      : charges.length > 0
        ? charges[0].id
        : ""

  const amountFor = (chargeId: string): string => {
    if (chargeId) {
      const charge = charges.find((c) => c.id === chargeId)
      if (charge) return baisaToOmrInput(charge.outstandingBaisa)
    }
    return defaultAmountBaisa != null ? baisaToOmrInput(defaultAmountBaisa) : ""
  }

  const [contractId, setContractId] = useState(lockedContract?.id ?? "")
  const [chargeId, setChargeId] = useState(initialCharge)
  const [method, setMethod] = useState<PaymentMethod>("cash")
  const [amount, setAmount] = useState(amountFor(initialCharge))
  const [receivedAt, setReceivedAt] = useState(defaultReceivedAt)

  const guard = useUnsavedChanges()
  /* The SAME zod schema the server action runs, on blur and again on submit
     (§14 rule 5). The form is noValidate — no native bubbles painted in the
     browser's own language, English in an Arabic office — and this refuses a
     doomed round trip without ever widening what the action accepts. */
  const validation = useFieldValidation({
    schema: paymentSchema,
    read: readValues,
    ownCodes: OWN_ERROR_CODES,
  })

  const onSubmit = (event: FormEvent<HTMLFormElement>) => {
    if (!validation.check(event.currentTarget)) event.preventDefault()
  }

  // A failed validation — client parse or server action alike — moves focus
  // to the first errored field in DOM order (ids equal the error-map keys).
  /* submitIssues, never `issues`: a blur that reports an empty field must not
     drag the caret back out of the field the reader just moved to. Focus is
     moved only when a SAVE was refused. */
  useErrorFocus(validation.submitIssues ?? state.fieldErrors)

  useEffect(() => {
    if (!state.ok || handled.current) return
    handled.current = true
    guard.release()
    toast.success(t("recordedToast"), {
      description: state.receiptNumber
        ? t("receiptIssued", { number: state.receiptNumber })
        : undefined,
    })
    router.push(state.id ? `/payments/${state.id}` : cancelHref)
  }, [state, cancelHref, router, t, guard])

  const onChargeChange = (value: string) => {
    guard.markDirty()
    setChargeId(value)
    setAmount(amountFor(value))
  }

  // The engine's field errors are keyed by form field; received_at and notes
  // carry none, so an unknown key simply reads clear.
  const fieldError = (key: string): string | undefined => {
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
      : state.message === "overpaid"
        ? t("errors.overpaid")
        : state.message === "notEligible"
          ? t("errors.notEligible")
          : state.message === "server"
            ? t("errors.server")
            : undefined

  const showReference = methodsWithReference.includes(method)

  return (
    <form
      action={formAction}
      onSubmit={onSubmit}
      noValidate
      className="flex flex-col gap-4"
      {...guard.formProps}
      {...validation.formProps}
    >
      <FormSection title={t("sectionApplyTo")}>
        {/* Contract: fixed when recording against one, otherwise chosen. */}
        {lockedContract ? (
          <FormField id="contract_label" label={t("contract")}>
            <input type="hidden" name="contract_id" value={lockedContract.id} />
            <p className="numeric flex min-h-8 items-center text-sm">
              {lockedContract.label}
            </p>
          </FormField>
        ) : (
          <FormField
            id="contract_id"
            label={t("contract")}
            required
            error={fieldError("contract_id")}
          >
            <SelectMenu
              id="contract_id"
              name="contract_id"
              value={contractId}
              onValueChange={guard.track(setContractId)}
              options={contracts.map((c) => ({ value: c.id, label: c.label }))}
              placeholder={t("contractPlaceholder")}
              searchable
            />
          </FormField>
        )}

        {/* Charge to settle. Manager-only; the amount defaults to its outstanding,
            and "no specific charge" lets the engine allocate oldest-first across
            the contract's outstanding charges. */}
        {charges.length > 0 && (
          <FormField id="rent_charge_id" label={t("charge")} hint={t("chargeHint")}>
            <SelectMenu
              id="rent_charge_id"
              name="rent_charge_id"
              value={chargeId}
              onValueChange={onChargeChange}
              options={[
                { value: "", label: t("noCharge") },
                ...charges.map((c) => ({ value: c.id, label: c.label })),
              ]}
              placeholder={t("noCharge")}
              searchable
            />
          </FormField>
        )}
      </FormSection>

      <FormSection title={t("sectionPayment")}>
        {/* How it arrived and when: the two facts about the transfer itself. */}
        <FieldPair>
          <FormField id="method" label={t("method")} error={fieldError("method")}>
            <SelectMenu
              id="method"
              name="method"
              value={method}
              onValueChange={guard.track((value: string) => setMethod(value as PaymentMethod))}
              options={paymentMethods.map((value) => ({ value, label: tMethod(value) }))}
            />
          </FormField>
          <FormField id="received_at" label={t("receivedAt")} error={fieldError("received_at")}>
            <DatePicker
              id="received_at"
              name="received_at"
              value={receivedAt}
              onValueChange={guard.track(setReceivedAt)}
              required
              aria-invalid={fieldError("received_at") ? true : undefined}
            />
          </FormField>
        </FieldPair>

        {/* The figure the receipt is issued for takes its own row. */}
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
            value={amount}
            onChange={(e) => setAmount(e.target.value)}
            aria-required
            className="numeric"
            wrapperClassName="max-w-56"
            dir="ltr"
            aria-invalid={fieldError("amount_omr") ? true : undefined}
          />
        </FormField>

        {/* Bank transfer is a first-class method with a reference field (§8.5);
            card and online carry an authorisation reference. Kept in the DOM but
            hidden for cash and cheque so the value clears when it does not apply. */}
        <FormField
          id="reference"
          label={t("reference")}
          error={fieldError("reference")}
          hint={t("referenceHint")}
          className={showReference ? undefined : "hidden"}
        >
          <Input
            id="reference"
            name="reference"
            defaultValue=""
            disabled={!showReference}
            aria-invalid={fieldError("reference") ? true : undefined}
          />
        </FormField>
      </FormSection>

      <FormSection title={t("sectionInternal")}>
        <FormField id="notes" label={t("notes")} error={fieldError("notes")}>
          <Textarea id="notes" name="notes" defaultValue="" rows={2} maxLength={2000} />
        </FormField>
      </FormSection>

      <FormActions
        submitLabel={t("submit")}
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
