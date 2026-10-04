"use client"

import { useRef, useState, useTransition, type ReactNode } from "react"
import { useRouter } from "next/navigation"
import { useTranslations } from "next-intl"

import { Button } from "@/components/ui/button"
import {
  PLAN_PRICES_BAISA,
  REFERENCE_FLOOR_ANNUAL_BAISA,
  type BillingCycle,
  type Plan,
} from "@/lib/billing/pricing"
import { cn } from "@/lib/utils"

import { extendTrial, setCustomPrice, setDecisionCall, setPlan, type ActionResult } from "./actions"

/**
 * The founder's controls over one office's subscription (0071): its plan and
 * cycle, a negotiated price, more days for a free week, and the decision call.
 * Every one is a native <dialog> like ReasonDialog — the browser's focus trap
 * and Escape, no motion of its own — except the decision call, which is one
 * date and sits inline wherever a trial is listed. The database checks each
 * value again; these forms only say the refusals in words.
 */

const field = cn(
  "w-full rounded-md border border-input bg-card px-2.5 py-2 text-sm",
  "outline-none transition-colors placeholder:text-muted-foreground",
  "focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/30",
  "aria-invalid:border-destructive aria-invalid:ring-2 aria-invalid:ring-destructive/20"
)

type T = ReturnType<typeof useTranslations>

const errorText = (t: T, error: string | undefined): string => {
  switch (error) {
    case "twoFactor":
    case "reason":
    case "price":
    case "plan":
    case "cycle":
    case "days":
    case "date":
    case "paid":
      return t(`errors.${error}`)
    default:
      return t("errors.failed")
  }
}

/** A trigger button and its dialog, sharing one open/close and one save. */
function SubscriptionDialog({
  triggerLabel,
  triggerVariant = "outline",
  title,
  body,
  onOpen,
  onSave,
  clear,
  children,
}: {
  triggerLabel: string
  triggerVariant?: "outline" | "default" | "ghost"
  title: string
  body: string
  onOpen?: () => void
  onSave: () => Promise<ActionResult>
  /** A second, quieter way out of the dialog: "remove the agreed price". */
  clear?: { label: string; run: () => Promise<ActionResult> }
  children: ReactNode
}) {
  const t = useTranslations("admin.plan")
  const router = useRouter()
  const dialogRef = useRef<HTMLDialogElement>(null)
  const [error, setError] = useState<string | null>(null)
  const [pending, startTransition] = useTransition()

  const close = () => dialogRef.current?.close()
  const run = (act: () => Promise<ActionResult>) =>
    startTransition(async () => {
      const result = await act()
      if (!result.ok) {
        setError(errorText(t, result.error))
        return
      }
      close()
      router.refresh()
    })

  return (
    <>
      <Button
        type="button"
        variant={triggerVariant}
        size="sm"
        onClick={() => {
          setError(null)
          onOpen?.()
          dialogRef.current?.showModal()
        }}
      >
        {triggerLabel}
      </Button>

      <dialog
        ref={dialogRef}
        className={cn(
          "m-auto w-[min(32rem,92vw)] rounded-lg border border-border bg-card p-0",
          "text-start text-card-foreground shadow-lg backdrop:bg-foreground/40"
        )}
      >
        <form
          method="dialog"
          className="flex flex-col gap-4 p-5"
          onSubmit={(event) => {
            event.preventDefault()
            run(onSave)
          }}
        >
          <div className="flex flex-col gap-1.5">
            <h2 className="heading text-base">{title}</h2>
            <p className="text-sm text-muted-foreground">{body}</p>
          </div>

          {children}

          {error && (
            <p role="alert" className="text-xs text-destructive-ink">
              {error}
            </p>
          )}

          <div className="flex flex-wrap items-center justify-between gap-2">
            {clear ? (
              <Button type="button" variant="ghost" size="sm" onClick={() => run(clear.run)} disabled={pending}>
                {clear.label}
              </Button>
            ) : (
              <span />
            )}
            <div className="flex items-center gap-2">
              <Button type="button" variant="ghost" size="sm" onClick={close} disabled={pending}>
                {t("cancel")}
              </Button>
              <Button type="submit" size="sm" disabled={pending}>
                {pending ? t("saving") : t("save")}
              </Button>
            </div>
          </div>
        </form>
      </dialog>
    </>
  )
}

function ReasonField({
  id,
  value,
  onChange,
  placeholder,
}: {
  id: string
  value: string
  onChange: (value: string) => void
  placeholder: string
}) {
  const t = useTranslations("admin.plan")
  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={id} className="text-sm font-medium">
        {t("reasonLabel")}
      </label>
      <textarea
        id={id}
        value={value}
        rows={2}
        maxLength={500}
        placeholder={placeholder}
        onChange={(event) => onChange(event.target.value)}
        className={cn(field, "resize-y")}
        required
      />
    </div>
  )
}

const omr = (baisa: number) => (baisa / 1000).toFixed(baisa % 1000 === 0 ? 0 : 3)

/** The plan, its cycle, and whether Lucent arranged both modules. */
export function PlanDialog({
  orgId,
  plan,
  cycle,
  bothModules,
}: {
  orgId: string
  plan: Plan
  cycle: BillingCycle
  bothModules: boolean
}) {
  const t = useTranslations("admin.plan")
  const [nextPlan, setNextPlan] = useState<Plan>(plan)
  const [nextCycle, setNextCycle] = useState<BillingCycle>(cycle)
  const [both, setBoth] = useState(bothModules)
  const [reason, setReason] = useState("")

  const option = (value: Plan) => (
    <label
      key={value}
      className={cn(
        "flex flex-1 cursor-pointer flex-col gap-0.5 rounded-md border px-3 py-2 text-sm transition-colors",
        nextPlan === value ? "border-primary bg-brand-wash" : "border-border hover:bg-accent/40"
      )}
    >
      <span className="flex items-center gap-2 font-medium">
        <input
          type="radio"
          name={`plan-${orgId}`}
          value={value}
          checked={nextPlan === value}
          onChange={() => setNextPlan(value)}
        />
        {t(value === "sales" ? "planSales" : "planRental")}
      </span>
      <span className="numeric text-xs text-muted-foreground">
        {t("planPrices", {
          month: omr(PLAN_PRICES_BAISA[value].monthly),
          year: omr(PLAN_PRICES_BAISA[value].annual),
        })}
      </span>
    </label>
  )

  return (
    <SubscriptionDialog
      triggerLabel={t("change")}
      title={t("planTitle")}
      body={t("planBody")}
      onOpen={() => {
        setNextPlan(plan)
        setNextCycle(cycle)
        setBoth(bothModules)
        setReason("")
      }}
      onSave={() => setPlan(orgId, nextPlan, nextCycle, both, reason)}
    >
      <fieldset className="flex flex-col gap-1.5">
        <legend className="pb-1.5 text-sm font-medium">{t("planLabel")}</legend>
        <div className="flex flex-col gap-2 sm:flex-row">{(["sales", "rental"] as const).map(option)}</div>
      </fieldset>

      <fieldset className="flex flex-col gap-1.5">
        <legend className="pb-1 text-sm font-medium">{t("cycleLabel")}</legend>
        <div className="flex gap-4 text-sm">
          {(["monthly", "annual"] as const).map((value) => (
            <label key={value} className="flex items-center gap-2">
              <input
                type="radio"
                name={`cycle-${orgId}`}
                value={value}
                checked={nextCycle === value}
                onChange={() => setNextCycle(value)}
              />
              {t(value === "annual" ? "cycleAnnual" : "cycleMonthly")}
            </label>
          ))}
        </div>
      </fieldset>

      <label className="flex items-start gap-2 text-sm">
        <input type="checkbox" checked={both} onChange={(event) => setBoth(event.target.checked)} className="mt-1" />
        <span className="flex flex-col gap-0.5">
          <span className="font-medium">{t("bothModules")}</span>
          <span className="text-xs text-muted-foreground">{t("bothModulesHint")}</span>
        </span>
      </label>

      <ReasonField
        id={`plan-reason-${orgId}`}
        value={reason}
        onChange={setReason}
        placeholder={t("planReasonPlaceholder")}
      />
    </SubscriptionDialog>
  )
}

/** "29", "390.5" → baisa; null when the text is not an amount. */
const parseOmr = (raw: string): number | null => {
  const value = raw.trim()
  if (!/^\d+(\.\d{1,3})?$/.test(value)) return null
  const [whole, fraction = ""] = value.split(".")
  return Number(whole) * 1000 + Number(fraction.padEnd(3, "0"))
}

/**
 * A negotiated price for one period of the office's cycle, never without its
 * reason. Below the internal floor — 390 OMR a year, for the first three
 * reference clients — the dialog says so before it is saved; the floor is
 * Lucent's own rule and is never shown to a client.
 */
export function CustomPriceDialog({
  orgId,
  plan,
  cycle,
  currentBaisa,
  currentReason,
}: {
  orgId: string
  plan: Plan
  cycle: BillingCycle
  currentBaisa: number | null
  currentReason: string
}) {
  const t = useTranslations("admin.plan")
  const initial = currentBaisa === null ? "" : (currentBaisa / 1000).toFixed(3)
  const [price, setPrice] = useState(initial)
  const [reason, setReason] = useState(currentReason)

  const baisa = parseOmr(price)
  const list = PLAN_PRICES_BAISA[plan][cycle]
  // a year's worth: an annual price as it stands, a month's twelve times
  const yearly = baisa === null ? null : cycle === "annual" ? baisa : baisa * 12
  const belowFloor = baisa !== null && baisa < list && yearly !== null && yearly < REFERENCE_FLOOR_ANNUAL_BAISA

  return (
    <SubscriptionDialog
      triggerLabel={currentBaisa === null ? t("priceSet") : t("priceChange")}
      title={t("priceTitle")}
      body={t("priceBody", { cycle, list: omr(list) })}
      onOpen={() => {
        setPrice(initial)
        setReason(currentReason)
      }}
      onSave={() => setCustomPrice(orgId, price, reason)}
      clear={
        currentBaisa === null
          ? undefined
          : { label: t("clearPrice"), run: () => setCustomPrice(orgId, "", "") }
      }
    >
      <div className="flex flex-col gap-1.5">
        <label htmlFor={`custom-price-${orgId}`} className="text-sm font-medium">
          {t("priceLabel", { cycle })}
        </label>
        <input
          id={`custom-price-${orgId}`}
          inputMode="decimal"
          dir="ltr"
          value={price}
          placeholder={omr(list)}
          onChange={(event) => setPrice(event.target.value)}
          className={cn(field, "numeric")}
          aria-invalid={price.trim() !== "" && baisa === null}
          required
        />
        {belowFloor && (
          <p role="status" className="rounded-md bg-overdue-surface px-2.5 py-1.5 text-xs text-overdue">
            {t("belowFloor", { floor: omr(REFERENCE_FLOOR_ANNUAL_BAISA) })}
          </p>
        )}
      </div>

      <ReasonField
        id={`custom-price-reason-${orgId}`}
        value={reason}
        onChange={setReason}
        placeholder={t("priceReasonPlaceholder")}
      />
    </SubscriptionDialog>
  )
}

/** More days for a free week — and a run-out one back to life. */
export function ExtendTrialDialog({ orgId }: { orgId: string }) {
  const t = useTranslations("admin.plan")
  const [days, setDays] = useState("7")
  const [reason, setReason] = useState("")

  return (
    <SubscriptionDialog
      triggerLabel={t("extend")}
      title={t("extendTitle")}
      body={t("extendBody")}
      onOpen={() => {
        setDays("7")
        setReason("")
      }}
      onSave={() => extendTrial(orgId, Number(days), reason)}
    >
      <div className="flex flex-col gap-1.5">
        <label htmlFor={`extend-days-${orgId}`} className="text-sm font-medium">
          {t("daysLabel")}
        </label>
        <input
          id={`extend-days-${orgId}`}
          type="number"
          min={1}
          max={60}
          step={1}
          dir="ltr"
          value={days}
          onChange={(event) => setDays(event.target.value)}
          className={cn(field, "numeric w-28")}
          required
        />
      </div>
      <ReasonField
        id={`extend-reason-${orgId}`}
        value={reason}
        onChange={setReason}
        placeholder={t("extendReasonPlaceholder")}
      />
    </SubscriptionDialog>
  )
}

/**
 * The decision call's date, inline: one field and a save, for the trials
 * table and the office's page alike. Empty and saved clears it.
 */
export function DecisionCallField({ orgId, current }: { orgId: string; current: string | null }) {
  const t = useTranslations("admin.plan")
  const router = useRouter()
  const [day, setDay] = useState(current ?? "")
  const [state, setState] = useState<"idle" | "saved" | string>("idle")
  const [pending, startTransition] = useTransition()
  const dirty = day !== (current ?? "")

  return (
    <form
      className="flex flex-wrap items-center gap-2"
      onSubmit={(event) => {
        event.preventDefault()
        startTransition(async () => {
          const result = await setDecisionCall(orgId, day)
          if (!result.ok) {
            setState(errorText(t, result.error))
            return
          }
          setState("saved")
          router.refresh()
        })
      }}
    >
      <label className="sr-only" htmlFor={`call-${orgId}`}>
        {t("callLabel")}
      </label>
      <input
        id={`call-${orgId}`}
        type="date"
        dir="ltr"
        value={day}
        onChange={(event) => {
          setDay(event.target.value)
          setState("idle")
        }}
        className={cn(field, "numeric w-auto py-1.5")}
      />
      <Button type="submit" variant="outline" size="sm" disabled={pending || !dirty}>
        {pending ? t("saving") : t("callSave")}
      </Button>
      {state === "saved" && !dirty ? (
        <span role="status" className="text-xs text-cleared">
          {t("callSaved")}
        </span>
      ) : state !== "idle" && state !== "saved" ? (
        <span role="alert" className="text-xs text-destructive-ink">
          {state}
        </span>
      ) : null}
    </form>
  )
}
