"use client"

import { useActionState, useEffect, useMemo, useRef, useState } from "react"
import { useRouter } from "next/navigation"
import Link from "next/link"
import { useTranslations } from "next-intl"
import { toast } from "sonner"

import { Modal } from "@/components/ui/modal"
import { Button } from "@/components/ui/button"
import { Select } from "@/components/ui/select"
import { DatePicker } from "@/components/ui/date-picker"
import { Input } from "@/components/ui/input"
import { RadioField, RadioGroup } from "@/components/ui/radio"
import { Textarea } from "@/components/ui/textarea"
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table"
import { FormField } from "@/components/property/form-field"
import { FieldPair } from "@/components/property/form-shell"
import { baisaToOmrInput, formatDate, formatMoney, omrToBaisa } from "@/lib/format"
import { generateInstallmentPlan } from "@/lib/sales/pricing"
import type { Locale } from "@/i18n/config"
import {
  completeUnitSale,
  listUnitForSale,
  logOffer,
  recordInstallmentPayment,
  saveInstallmentPlan,
  updateListingTerms,
  type SalesActionResult,
} from "@/app/(workspace)/(staff)/units/[id]/sales-actions"

/**
 * The unit-sales dialogs (step: unit sales, Phase 2). Each is self-contained —
 * its own trigger, its own Modal, its own useActionState — in the shape the
 * bounce dialog established: the form carries its own action row (the Modal's
 * footer prop sits outside the <form>, so a submit button belongs in the body
 * with the fields), the idle state is `null` so no error line shows before a
 * first submit, and a success closes the dialog, refreshes the route and toasts.
 *
 * The action result's `error` is the ONLY thing crossing back; every dialog maps
 * it through the shared `property.sales.errors.*` sentences, so `unavailable`
 * (the pre-0044 "not deployed yet" outcome) reads as a calm note rather than a
 * failure.
 */

type SaleState = SalesActionResult | null

const useErrorLine = (namespace: string) => {
  const t = useTranslations(namespace)
  return (state: SaleState): string | undefined =>
    !state || state.ok ? undefined : t(`errors.${state.error}`)
}

const today = () => new Date().toISOString().slice(0, 10)

// ── list a unit for sale (manager) ────────────────────────────────────────────

export const ListForSaleDialog = ({ unitId }: { unitId: string }) => {
  const t = useTranslations("property.sales.list")
  const errorFor = useErrorLine("property.sales")
  const router = useRouter()
  const [open, setOpen] = useState(false)
  const action = useMemo(() => listUnitForSale.bind(null, unitId), [unitId])
  const [state, formAction, pending] = useActionState<SaleState, FormData>(action, null)
  const handled = useRef<SaleState>(null)

  useEffect(() => {
    if (!state?.ok || handled.current === state) return
    handled.current = state
    setOpen(false)
    toast.success(t("savedToast"))
    router.refresh()
  }, [state, router, t])

  return (
    <>
      <Button type="button" onClick={() => setOpen(true)}>
        {t("trigger")}
      </Button>
      <Modal open={open} onOpenChange={setOpen} title={t("title")} description={t("subtitle")}>
        <form action={formAction} className="flex flex-col gap-4">
          <FormField id="asking_price" label={t("askingPrice")} required hint={t("askingPriceHint")}>
            <Input
              id="asking_price"
              name="asking_price"
              inputMode="decimal"
              dir="ltr"
              className="numeric"
              autoComplete="off"
              aria-required
            />
          </FormField>
          <FieldPair>
            <FormField id="agent_name" label={t("agentName")}>
              <Input id="agent_name" name="agent_name" maxLength={200} autoComplete="off" />
            </FormField>
            <FormField id="agent_phone" label={t("agentPhone")}>
              <Input
                id="agent_phone"
                name="agent_phone"
                maxLength={40}
                dir="ltr"
                className="numeric"
                autoComplete="off"
              />
            </FormField>
          </FieldPair>
          <FormField id="commission_percent" label={t("commission")} hint={t("commissionHint")}>
            <Input
              id="commission_percent"
              name="commission_percent"
              inputMode="decimal"
              dir="ltr"
              className="numeric"
              wrapperClassName="max-w-40"
              autoComplete="off"
            />
          </FormField>
          <FormActionRow
            pending={pending}
            error={errorFor(state)}
            submitLabel={t("submit")}
            onCancel={() => setOpen(false)}
          />
        </form>
      </Modal>
    </>
  )
}

// ── edit the listing's terms (manager) ────────────────────────────────────────

export const EditTermsDialog = ({
  listingId,
  unitId,
  defaults,
}: {
  listingId: string
  unitId: string
  defaults: {
    askingPriceBaisa: number
    agentName: string | null
    agentPhone: string | null
    commissionPercent: number | null
    notes: string | null
  }
}) => {
  const t = useTranslations("property.sales.terms")
  const errorFor = useErrorLine("property.sales")
  const router = useRouter()
  const [open, setOpen] = useState(false)
  const action = useMemo(
    () => updateListingTerms.bind(null, listingId, unitId),
    [listingId, unitId]
  )
  const [state, formAction, pending] = useActionState<SaleState, FormData>(action, null)
  const handled = useRef<SaleState>(null)

  useEffect(() => {
    if (!state?.ok || handled.current === state) return
    handled.current = state
    setOpen(false)
    toast.success(t("savedToast"))
    router.refresh()
  }, [state, router, t])

  return (
    <>
      <Button type="button" variant="outline" size="sm" onClick={() => setOpen(true)}>
        {t("trigger")}
      </Button>
      <Modal open={open} onOpenChange={setOpen} title={t("title")} description={t("subtitle")}>
        <form action={formAction} className="flex flex-col gap-4">
          <FormField id="asking_price" label={t("askingPrice")} required>
            <Input
              id="asking_price"
              name="asking_price"
              inputMode="decimal"
              dir="ltr"
              className="numeric"
              defaultValue={baisaToOmrInput(defaults.askingPriceBaisa)}
              autoComplete="off"
              aria-required
            />
          </FormField>
          <FieldPair>
            <FormField id="agent_name" label={t("agentName")}>
              <Input
                id="agent_name"
                name="agent_name"
                maxLength={200}
                defaultValue={defaults.agentName ?? ""}
                autoComplete="off"
              />
            </FormField>
            <FormField id="agent_phone" label={t("agentPhone")}>
              <Input
                id="agent_phone"
                name="agent_phone"
                maxLength={40}
                dir="ltr"
                className="numeric"
                defaultValue={defaults.agentPhone ?? ""}
                autoComplete="off"
              />
            </FormField>
          </FieldPair>
          <FormField id="commission_percent" label={t("commission")} hint={t("commissionHint")}>
            <Input
              id="commission_percent"
              name="commission_percent"
              inputMode="decimal"
              dir="ltr"
              className="numeric"
              wrapperClassName="max-w-40"
              defaultValue={
                defaults.commissionPercent == null ? "" : String(defaults.commissionPercent)
              }
              autoComplete="off"
            />
          </FormField>
          <FormField id="notes" label={t("notes")}>
            <Textarea
              id="notes"
              name="notes"
              rows={2}
              maxLength={4000}
              defaultValue={defaults.notes ?? ""}
            />
          </FormField>
          <FormActionRow
            pending={pending}
            error={errorFor(state)}
            submitLabel={t("submit")}
            onCancel={() => setOpen(false)}
          />
        </form>
      </Modal>
    </>
  )
}

// ── log an offer (staff) ──────────────────────────────────────────────────────

export const LogOfferDialog = ({
  listingId,
  unitId,
}: {
  listingId: string
  unitId: string
}) => {
  const t = useTranslations("property.sales.offer")
  const errorFor = useErrorLine("property.sales")
  const router = useRouter()
  const [open, setOpen] = useState(false)
  const [offeredAt, setOfferedAt] = useState(today())
  const action = useMemo(() => logOffer.bind(null, listingId, unitId), [listingId, unitId])
  const [state, formAction, pending] = useActionState<SaleState, FormData>(action, null)
  const handled = useRef<SaleState>(null)

  useEffect(() => {
    if (!state?.ok || handled.current === state) return
    handled.current = state
    setOpen(false)
    toast.success(t("savedToast"))
    router.refresh()
  }, [state, router, t])

  return (
    <>
      <Button type="button" variant="outline" size="sm" onClick={() => setOpen(true)}>
        {t("trigger")}
      </Button>
      <Modal open={open} onOpenChange={setOpen} title={t("title")} description={t("subtitle")}>
        <form action={formAction} className="flex flex-col gap-4">
          <FieldPair>
            <FormField id="offer_amount" label={t("amount")} required>
              <Input
                id="offer_amount"
                name="offer_amount"
                inputMode="decimal"
                dir="ltr"
                className="numeric"
                autoComplete="off"
                aria-required
              />
            </FormField>
            <FormField id="offered_at" label={t("offeredAt")} required>
              <DatePicker
                id="offered_at"
                name="offered_at"
                value={offeredAt}
                onValueChange={setOfferedAt}
                required
              />
            </FormField>
          </FieldPair>
          <FieldPair>
            <FormField id="buyer_name" label={t("buyerName")}>
              <Input id="buyer_name" name="buyer_name" maxLength={200} autoComplete="off" />
            </FormField>
            <FormField id="buyer_phone" label={t("buyerPhone")}>
              <Input
                id="buyer_phone"
                name="buyer_phone"
                maxLength={40}
                dir="ltr"
                className="numeric"
                autoComplete="off"
              />
            </FormField>
          </FieldPair>
          <FormActionRow
            pending={pending}
            error={errorFor(state)}
            submitLabel={t("submit")}
            onCancel={() => setOpen(false)}
          />
        </form>
      </Modal>
    </>
  )
}

// ── the instalment plan builder (manager) ─────────────────────────────────────

export const InstallmentBuilderDialog = ({
  listingId,
  unitId,
  askingPriceBaisa,
  locale,
  hasPlan,
}: {
  listingId: string
  unitId: string
  askingPriceBaisa: number
  locale: Locale
  hasPlan: boolean
}) => {
  const t = useTranslations("property.sales.plan")
  const errorFor = useErrorLine("property.sales")
  const router = useRouter()
  const [open, setOpen] = useState(false)
  const [downPayment, setDownPayment] = useState("")
  const [months, setMonths] = useState("12")
  const start = useMemo(() => today(), [])
  const action = useMemo(
    () => saveInstallmentPlan.bind(null, listingId, unitId),
    [listingId, unitId]
  )
  const [state, formAction, pending] = useActionState<SaleState, FormData>(action, null)
  const handled = useRef<SaleState>(null)

  useEffect(() => {
    if (!state?.ok || handled.current === state) return
    handled.current = state
    setOpen(false)
    toast.success(t("savedToast"))
    router.refresh()
  }, [state, router, t])

  // The live preview: the SAME pure math the server recomputes on save, so what
  // the reader sees is what is written. A plan that cannot be minted (a down
  // payment at or above the price, too many months for the financed amount)
  // throws, and the preview shows the note instead of a table.
  const preview = useMemo(() => {
    const downBaisa = omrToBaisa(downPayment) ?? 0
    const m = Number(months)
    if (!Number.isInteger(m) || m <= 0) return null
    try {
      return generateInstallmentPlan({
        salePriceBaisa: askingPriceBaisa,
        downPaymentBaisa: downBaisa,
        months: m,
        startDate: start,
      })
    } catch {
      return null
    }
  }, [downPayment, months, askingPriceBaisa, start])

  // Mirror the server bound (saveInstallmentPlan rejects months > 600) so the
  // preview and the disabled Submit agree — a plan that renders must be savable.
  const monthsValid =
    Number.isInteger(Number(months)) && Number(months) > 0 && Number(months) <= 600

  return (
    <>
      <Button type="button" variant="outline" size="sm" onClick={() => setOpen(true)}>
        {hasPlan ? t("triggerRebuild") : t("trigger")}
      </Button>
      <Modal
        open={open}
        onOpenChange={setOpen}
        size="lg"
        title={t("title")}
        description={t("subtitle")}
      >
        <form action={formAction} className="flex flex-col gap-4">
          <input type="hidden" name="start_date" value={start} />
          <div className="rounded-md border border-hairline bg-card px-3 py-2 text-sm">
            <span className="text-tertiary-foreground">{t("salePrice")}</span>{" "}
            <span className="numeric font-medium" dir="ltr">
              {formatMoney(askingPriceBaisa, locale)}
            </span>
          </div>
          <FieldPair>
            <FormField id="down_payment" label={t("downPayment")} hint={t("downPaymentHint")}>
              <Input
                id="down_payment"
                name="down_payment"
                inputMode="decimal"
                dir="ltr"
                className="numeric"
                value={downPayment}
                onChange={(e) => setDownPayment(e.target.value)}
                autoComplete="off"
              />
            </FormField>
            <FormField id="months" label={t("months")} required>
              <Input
                id="months"
                name="months"
                inputMode="numeric"
                dir="ltr"
                className="numeric"
                wrapperClassName="max-w-40"
                value={months}
                onChange={(e) => setMonths(e.target.value)}
                aria-required
              />
            </FormField>
          </FieldPair>

          {preview ? (
            <div className="flex flex-col gap-2">
              <p className="text-sm text-tertiary-foreground">
                {t("monthlyFigure")}{" "}
                <span className="numeric font-medium text-foreground" dir="ltr">
                  {formatMoney(preview.monthlyBaisa, locale)}
                </span>
              </p>
              <Table label={t("previewTitle")} minWidth="20rem" surface="plane">
                <TableHeader>
                  <TableRow interactive={false}>
                    <TableHead>{t("seq")}</TableHead>
                    <TableHead>{t("dueDate")}</TableHead>
                    <TableHead money>{t("amount")}</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {preview.rows.map((r) => (
                    <TableRow key={r.seq} interactive={false}>
                      <TableCell numeric>{r.seq}</TableCell>
                      <TableCell numeric>{formatDate(r.dueDate, locale)}</TableCell>
                      <TableCell money>{formatMoney(r.amountBaisa, locale)}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          ) : (
            <p className="text-sm text-muted-foreground">{t("previewUnavailable")}</p>
          )}

          <FormActionRow
            pending={pending}
            error={errorFor(state)}
            submitLabel={t("submit")}
            submitDisabled={!preview || !monthsValid}
            onCancel={() => setOpen(false)}
          />
        </form>
      </Modal>
    </>
  )
}

// ── record a payment on one instalment (staff) ────────────────────────────────

export const RecordPaymentDialog = ({
  installmentId,
  unitId,
  outstandingBaisa,
}: {
  installmentId: string
  unitId: string
  outstandingBaisa: number
}) => {
  const t = useTranslations("property.sales.payment")
  const errorFor = useErrorLine("property.sales")
  const router = useRouter()
  const [open, setOpen] = useState(false)
  const action = useMemo(
    () => recordInstallmentPayment.bind(null, installmentId, unitId),
    [installmentId, unitId]
  )
  const [state, formAction, pending] = useActionState<SaleState, FormData>(action, null)
  const handled = useRef<SaleState>(null)

  useEffect(() => {
    if (!state?.ok || handled.current === state) return
    handled.current = state
    setOpen(false)
    toast.success(t("savedToast"))
    router.refresh()
  }, [state, router, t])

  return (
    <>
      <Button type="button" variant="outline" size="sm" onClick={() => setOpen(true)}>
        {t("trigger")}
      </Button>
      <Modal open={open} onOpenChange={setOpen} title={t("title")} description={t("subtitle")}>
        <form action={formAction} className="flex flex-col gap-4">
          <FormField id="amount" label={t("amount")} required hint={t("amountHint")}>
            <Input
              id="amount"
              name="amount"
              inputMode="decimal"
              dir="ltr"
              className="numeric"
              defaultValue={baisaToOmrInput(outstandingBaisa)}
              autoComplete="off"
              aria-required
            />
          </FormField>
          <FormActionRow
            pending={pending}
            error={errorFor(state)}
            submitLabel={t("submit")}
            onCancel={() => setOpen(false)}
          />
        </form>
      </Modal>
    </>
  )
}

// ── complete the sale (manager) ───────────────────────────────────────────────

export const CompleteSaleDialog = ({
  listingId,
  unitId,
  askingPriceBaisa,
  owners,
  colleagues,
  askKeepManaging = false,
  locale,
}: {
  listingId: string
  unitId: string
  askingPriceBaisa: number
  owners: { id: string; nameEn: string; nameAr: string | null }[]
  /** 0059: who closed it. Blank means the listing's own agent. */
  colleagues?: { id: string; label: string }[]
  /**
   * 0064: a RENTAL unit (one the office has let) is asked whether the office
   * keeps managing it for its new owner — yes keeps it active and billed; no
   * archives it from the 1st of next month. A unit only ever for sale is not
   * asked: its archive follows the sale itself.
   */
  askKeepManaging?: boolean
  locale: Locale
}) => {
  const t = useTranslations("property.sales.complete")
  const errorFor = useErrorLine("property.sales")
  const router = useRouter()
  const [open, setOpen] = useState(false)
  const action = useMemo(
    () => completeUnitSale.bind(null, listingId, unitId),
    [listingId, unitId]
  )
  const [state, formAction, pending] = useActionState<SaleState, FormData>(action, null)
  const handled = useRef<SaleState>(null)

  useEffect(() => {
    if (!state?.ok || handled.current === state) return
    handled.current = state
    setOpen(false)
    toast.success(t("savedToast"))
    router.refresh()
  }, [state, router, t])

  const ownerLabel = (o: { nameEn: string; nameAr: string | null }) =>
    (locale === "ar" ? o.nameAr || o.nameEn : o.nameEn).trim()

  return (
    <>
      <Button type="button" onClick={() => setOpen(true)}>
        {t("trigger")}
      </Button>
      <Modal open={open} onOpenChange={setOpen} title={t("title")} description={t("subtitle")}>
        <form action={formAction} className="flex flex-col gap-4">
          <FormField id="sold_price" label={t("soldPrice")} required>
            <Input
              id="sold_price"
              name="sold_price"
              inputMode="decimal"
              dir="ltr"
              className="numeric"
              defaultValue={baisaToOmrInput(askingPriceBaisa)}
              autoComplete="off"
              aria-required
            />
          </FormField>
          <FormField id="buyer_owner_id" label={t("buyer")} hint={t("buyerHint")}>
            <Select id="buyer_owner_id" name="buyer_owner_id" defaultValue="">
              <option value="">{t("buyerNone")}</option>
              {owners.map((o) => (
                <option key={o.id} value={o.id}>
                  {ownerLabel(o)}
                </option>
              ))}
            </Select>
          </FormField>
          {colleagues && colleagues.length > 0 && (
            <FormField id="closing_agent_id" label={t("closingAgent")} hint={t("closingAgentHint")}>
              <Select id="closing_agent_id" name="closing_agent_id" defaultValue="">
                <option value="">{t("closingAgentListing")}</option>
                {colleagues.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.label}
                  </option>
                ))}
              </Select>
            </FormField>
          )}
          <p className="text-sm text-muted-foreground">
            {t("createOwnerHint")}{" "}
            <Link href="/owners/new" className="text-brand-ink hover:underline">
              {t("createOwnerLink")}
            </Link>
          </p>
          {askKeepManaging && (
            <div className="flex flex-col gap-2.5">
              <input type="hidden" name="ask_keep_managing" value="1" />
              <p id="keep-managing-label" className="text-sm font-medium">
                {t("keepManaging.question")}
              </p>
              <RadioGroup name="keep_managing" required aria-labelledby="keep-managing-label">
                <RadioField
                  value="yes"
                  label={t("keepManaging.yes")}
                  description={t("keepManaging.yesHint")}
                  labelClassName="font-normal"
                />
                <RadioField
                  value="no"
                  label={t("keepManaging.no")}
                  description={t("keepManaging.noHint")}
                  labelClassName="font-normal"
                />
              </RadioGroup>
            </div>
          )}
          <p className="rounded-md border border-hairline bg-card px-3 py-2 text-sm text-tertiary-foreground">
            {t("noCascadeNote")}
          </p>
          <FormActionRow
            pending={pending}
            error={errorFor(state)}
            submitLabel={t("submit")}
            onCancel={() => setOpen(false)}
          />
        </form>
      </Modal>
    </>
  )
}

// ── the shared action row ─────────────────────────────────────────────────────

const FormActionRow = ({
  pending,
  error,
  submitLabel,
  submitDisabled,
  onCancel,
}: {
  pending: boolean
  error?: string
  submitLabel: string
  submitDisabled?: boolean
  onCancel: () => void
}) => {
  const t = useTranslations("property.sales")
  return (
    <>
      {error && (
        <p role="alert" className="text-sm text-destructive-ink">
          {error}
        </p>
      )}
      <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
        <Button type="button" variant="outline" onClick={onCancel} disabled={pending}>
          {t("cancel")}
        </Button>
        <Button type="submit" loading={pending} disabled={submitDisabled}>
          {submitLabel}
        </Button>
      </div>
    </>
  )
}
