"use client"

import { useEffect, useRef, useState, useTransition } from "react"
import Link from "next/link"
import { useTranslations } from "next-intl"

import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import type { Plan } from "@/lib/billing/pricing"
import { cn } from "@/lib/utils"

import {
  checkSubdomainAvailability,
  provisionRequest,
  type ProvisionRequestResult,
  type SlugAvailability,
} from "./actions"

/**
 * Turn a checkout request into a live organisation, by hand (§11). The
 * create-org-dialog shape — native <dialog>, server action does the truth-
 * telling — with two additions this act needs: everything arrives PREFILLED
 * from the request (the customer already said what they want; the admin
 * corrects, not re-types), and the subdomain field carries a live availability
 * hint through the same subdomain_is_available() the checkout form asks, so
 * the admin rarely meets the RPC's refusal. The dialog stays open on success
 * and becomes the receipt: the new organisation's link and whether the
 * owner's invitation email actually left.
 *
 * 0071: the request names a plan and whether it asked for the free week; the
 * admin can change either. A request from before the flat plans names no plan
 * and the admin picks one — nothing is preselected for it.
 */
export function ProvisionRequestDialog({
  requestId,
  requestedSlug,
  officeName,
  ownerEmail,
  plan,
  cycle,
  trial,
}: {
  requestId: string
  requestedSlug: string | null
  officeName: string | null
  ownerEmail: string | null
  plan: Plan | null
  cycle: "monthly" | "annual"
  trial: boolean
}) {
  const t = useTranslations("admin.provision")
  const dialogRef = useRef<HTMLDialogElement>(null)
  const formRef = useRef<HTMLFormElement>(null)
  const [slug, setSlug] = useState(requestedSlug ?? "")
  const [isOpen, setIsOpen] = useState(false)
  const [availability, setAvailability] = useState<SlugAvailability | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [done, setDone] = useState<Extract<ProvisionRequestResult, { ok: true }> | null>(null)
  const [pending, startTransition] = useTransition()

  // The availability hint, debounced: the RPC costs a round-trip and the admin
  // is typing. An unknown answer (pre-0041, transport blip) renders nothing —
  // the server action still validates for real on submit. Gated on the dialog
  // being OPEN: a queue page renders one of these per request, and probing
  // every prefilled slug at mount would fire N server actions nobody asked
  // for. Opening still probes the prefill once, because isOpen flipping true
  // re-runs the effect.
  useEffect(() => {
    if (!isOpen) return
    const candidate = slug.trim().toLowerCase()
    // Too short to probe. The stale-verdict reset happens in the change
    // handler (an event, where setState belongs), never here — an effect
    // that sets state synchronously re-renders in a cascade for nothing.
    if (candidate.length < 2) return
    let stale = false
    const timer = setTimeout(async () => {
      const result = await checkSubdomainAvailability(candidate)
      if (!stale) setAvailability(result)
    }, 350)
    return () => {
      stale = true
      clearTimeout(timer)
    }
  }, [slug, isOpen])

  const open = () => {
    setError(null)
    setIsOpen(true)
    dialogRef.current?.showModal()
  }
  const close = () => dialogRef.current?.close()

  const submit = () => {
    const form = formRef.current
    if (!form) return
    const data = new FormData(form)
    setError(null)
    startTransition(async () => {
      const result = await provisionRequest(data)
      if (result.ok) {
        setDone(result)
        return
      }
      setError(
        result.error === "slugTaken"
          ? t("errorSlugTaken")
          : result.error === "slugInvalid"
            ? t("errorSlugInvalid")
            : result.error === "fields"
              ? t("fieldsRequired")
              : result.error === "unavailable"
                ? t("errorUnavailable")
                : result.error === "notRequested"
                  ? t("errorNotRequested")
                  : result.error === "trialUsed"
                    ? t("errorTrialUsed")
                    : t("error")
      )
    })
  }

  const fieldClass = "flex flex-col gap-1.5"
  const labelClass = "text-sm font-medium"

  const hint =
    availability === null || availability.state === "unknown" ? null : (
      <p
        className={cn(
          "text-xs",
          availability.state === "available" ? "text-cleared" : "text-destructive-ink"
        )}
      >
        {availability.state === "available"
          ? t("slugAvailable")
          : availability.state === "taken"
            ? t("slugTakenHint")
            : availability.state === "reserved"
              ? t("slugReservedHint")
              : t("slugFormatHint")}
      </p>
    )

  return (
    <>
      <Button type="button" variant="default" size="sm" onClick={open}>
        {t("trigger")}
      </Button>

      <dialog
        ref={dialogRef}
        className={cn(
          "m-auto w-[min(34rem,92vw)] rounded-lg border border-border bg-card p-0",
          "text-card-foreground shadow-lg backdrop:bg-foreground/40"
        )}
        onClose={() => {
          setIsOpen(false)
          setError(null)
        }}
      >
        {done ? (
          /* The receipt. The dialog is not reset on close: a provisioned
             request stays provisioned, and reopening shows the same truth. */
          <div className="flex flex-col gap-4 p-5">
            <div className="flex flex-col gap-1.5">
              <h2 className="heading text-base">{t("successTitle")}</h2>
              <p className="text-sm text-muted-foreground">
                {done.already ? (
                  t("successAlready")
                ) : (
                  <span>
                    {t("successBody")}{" "}
                    <span className="numeric" dir="ltr">
                      {done.slug}
                    </span>
                  </span>
                )}
              </p>
            </div>
            {!done.already && (
              <p className="text-sm text-foreground">
                {done.emailed ? t("emailedLine") : t("notEmailedLine")}
              </p>
            )}
            <div className="flex items-center justify-end gap-2">
              <Button type="button" variant="ghost" size="sm" onClick={close}>
                {t("close")}
              </Button>
              <Button asChild variant="default" size="sm">
                <Link href={`/admin/organizations/${done.orgId}`}>{t("openOrg")}</Link>
              </Button>
            </div>
          </div>
        ) : (
          <form
            ref={formRef}
            method="dialog"
            className="flex flex-col gap-4 p-5"
            onSubmit={(event) => {
              event.preventDefault()
              submit()
            }}
          >
            <div className="flex flex-col gap-1.5">
              <h2 className="heading text-base">{t("title")}</h2>
              <p className="text-sm text-muted-foreground">{t("description")}</p>
            </div>

            <input type="hidden" name="requestId" value={requestId} />

            <div className="grid gap-4 sm:grid-cols-2">
              <div className={fieldClass}>
                <label htmlFor={`prov-office-${requestId}`} className={labelClass}>
                  {t("office")}
                </label>
                <Input
                  id={`prov-office-${requestId}`}
                  name="officeName"
                  required
                  defaultValue={officeName ?? ""}
                />
              </div>
              <div className={fieldClass}>
                <label htmlFor={`prov-email-${requestId}`} className={labelClass}>
                  {t("ownerEmail")}
                </label>
                <Input
                  id={`prov-email-${requestId}`}
                  name="ownerEmail"
                  type="email"
                  required
                  dir="ltr"
                  defaultValue={ownerEmail ?? ""}
                />
              </div>
            </div>

            <div className={fieldClass}>
              <label htmlFor={`prov-slug-${requestId}`} className={labelClass}>
                {t("slug")}
              </label>
              <Input
                id={`prov-slug-${requestId}`}
                name="slug"
                required
                dir="ltr"
                inputMode="url"
                pattern="[a-z0-9]([a-z0-9-]*[a-z0-9])?"
                autoComplete="off"
                spellCheck={false}
                value={slug}
                onChange={(event) => {
                  setSlug(event.target.value)
                  // any standing verdict spoke about the PREVIOUS text
                  setAvailability(null)
                }}
              />
              {hint ?? <p className="text-xs text-muted-foreground">{t("slugHint")}</p>}
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              <fieldset className={fieldClass}>
                <legend className={labelClass}>{t("plan")}</legend>
                <div className="flex flex-wrap gap-x-4 gap-y-1 pt-1 text-sm">
                  <label className="flex items-center gap-2">
                    <input
                      type="radio"
                      name="plan"
                      value="sales"
                      required
                      defaultChecked={plan === "sales"}
                    />
                    {t("planSales")}
                  </label>
                  <label className="flex items-center gap-2">
                    <input type="radio" name="plan" value="rental" defaultChecked={plan === "rental"} />
                    {t("planRental")}
                  </label>
                </div>
              </fieldset>
              <fieldset className={fieldClass}>
                <legend className={labelClass}>{t("cycle")}</legend>
                <div className="flex gap-4 pt-1 text-sm">
                  <label className="flex items-center gap-2">
                    <input
                      type="radio"
                      name="cycle"
                      value="monthly"
                      defaultChecked={cycle === "monthly"}
                    />
                    {t("cycleMonthly")}
                  </label>
                  <label className="flex items-center gap-2">
                    <input
                      type="radio"
                      name="cycle"
                      value="annual"
                      defaultChecked={cycle === "annual"}
                    />
                    {t("cycleAnnual")}
                  </label>
                </div>
              </fieldset>
            </div>

            <label className="flex items-start gap-2 text-sm">
              <input type="checkbox" name="trial" defaultChecked={trial} className="mt-1" />
              <span className="flex flex-col gap-0.5">
                <span className="font-medium">{t("trial")}</span>
                <span className="text-xs text-muted-foreground">{t("trialHint")}</span>
              </span>
            </label>

            {error && (
              <p role="alert" className="text-xs text-destructive-ink">
                {error}
              </p>
            )}

            <div className="flex items-center justify-end gap-2">
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={close}
                disabled={pending}
              >
                {t("cancel")}
              </Button>
              <Button type="submit" variant="default" size="sm" disabled={pending}>
                {pending ? t("provisioning") : t("submit")}
              </Button>
            </div>
          </form>
        )}
      </dialog>
    </>
  )
}
