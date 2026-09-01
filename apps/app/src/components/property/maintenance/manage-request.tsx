"use client"

import { useActionState, useEffect, useRef } from "react"
import { useRouter } from "next/navigation"
import { useTranslations } from "next-intl"
import { toast } from "sonner"

import { FormField } from "@/components/property/form-field"
import { Button } from "@/components/ui/button"
import { Input, inputVariants } from "@/components/ui/input"
import { selectClass } from "@/components/ui/select"
import { cn } from "@/lib/utils"

import { updateWorkflow, type WorkflowState } from "./actions"
import {
  maintenanceBillableTo,
  maintenanceStatuses,
  type MaintenanceBillableTo,
  type MaintenanceStatus,
} from "./schema"

export type WorkflowDefaults = {
  status: MaintenanceStatus
  vendor_name: string
  vendor_phone: string
  assigned_to: string
  billable_to: MaintenanceBillableTo
  cost_omr: string
  resolution_note: string
}

/**
 * The office workflow panel (§8.8): assign a vendor, move the status through its
 * lifecycle, price the job, decide who is billed, and write a resolution note —
 * one form, one save, so a partial step (assign now, price on resolve) is a valid
 * write. Assign/status/cost are staff data entry (§2); the money AGGREGATE stays
 * off this surface, this is a single request's own cost, not a total. The linked
 * owner expense is a manager step, offered separately when the cost is billed to
 * the owner.
 */
export const ManageRequest = ({
  id,
  defaults,
  staff,
  readOnly,
}: {
  id: string
  defaults: WorkflowDefaults
  staff: { id: string; name: string }[]
  readOnly: boolean
}) => {
  const t = useTranslations("property.maintenance.manage")
  const tStatus = useTranslations("property.maintenance.status")
  const tBillable = useTranslations("property.maintenance.billable")
  const router = useRouter()
  const action = updateWorkflow.bind(null, id)
  const [state, formAction, pending] = useActionState<WorkflowState, FormData>(action, {
    ok: false,
  })
  const handled = useRef<WorkflowState | null>(null)

  useEffect(() => {
    if (!state.ok || handled.current === state) return
    handled.current = state
    toast.success(t("savedToast"))
    router.refresh()
  }, [state, router, t])

  const fieldError = (key: string) => {
    const code = state.fieldErrors?.[key as keyof NonNullable<WorkflowState["fieldErrors"]>]
    return code ? t(`errors.${code}`) : undefined
  }

  const topError =
    state.message === "readOnly"
      ? t("errors.readOnly")
      : state.message === "server"
        ? t("errors.server")
        : undefined

  return (
    <form action={formAction} className="flex flex-col gap-5">
      <fieldset disabled={readOnly || pending} className="flex flex-col gap-5">
        <FormField id="status" label={t("status")} error={fieldError("status")}>
          <select
            id="status"
            name="status"
            defaultValue={defaults.status}
            className={selectClass}
          >
            {maintenanceStatuses.map((value) => (
              <option key={value} value={value}>
                {tStatus(value)}
              </option>
            ))}
          </select>
        </FormField>

        <section className="grid gap-4 sm:grid-cols-2">
          <FormField id="vendor_name" label={t("vendorName")} error={fieldError("vendor_name")}>
            <Input
              id="vendor_name"
              name="vendor_name"
              defaultValue={defaults.vendor_name}
              maxLength={200}
              autoComplete="off"
            />
          </FormField>
          <FormField id="vendor_phone" label={t("vendorPhone")} error={fieldError("vendor_phone")}>
            <Input
              id="vendor_phone"
              name="vendor_phone"
              defaultValue={defaults.vendor_phone}
              maxLength={40}
              dir="ltr"
              className="numeric"
              autoComplete="off"
            />
          </FormField>
        </section>

        <FormField id="assigned_to" label={t("assignedTo")} error={fieldError("assigned_to")} hint={t("assignedToHint")}>
          <select
            id="assigned_to"
            name="assigned_to"
            defaultValue={defaults.assigned_to}
            className={selectClass}
          >
            <option value="">{t("assignedNone")}</option>
            {staff.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </select>
        </FormField>

        <section className="grid gap-4 sm:grid-cols-2">
          <FormField id="cost_omr" label={t("cost")} error={fieldError("cost_omr")} hint={t("costHint")}>
            <Input
              id="cost_omr"
              name="cost_omr"
              inputMode="decimal"
              defaultValue={defaults.cost_omr}
              dir="ltr"
              className="numeric"
              aria-invalid={fieldError("cost_omr") ? true : undefined}
            />
          </FormField>
          <FormField id="billable_to" label={t("billableTo")} error={fieldError("billable_to")}>
            <select
              id="billable_to"
              name="billable_to"
              defaultValue={defaults.billable_to}
              className={selectClass}
            >
              {maintenanceBillableTo.map((value) => (
                <option key={value} value={value}>
                  {tBillable(value)}
                </option>
              ))}
            </select>
          </FormField>
        </section>

        <FormField id="resolution_note" label={t("resolutionNote")} error={fieldError("resolution_note")}>
          <textarea
            id="resolution_note"
            name="resolution_note"
            rows={3}
            maxLength={2000}
            defaultValue={defaults.resolution_note}
            className={cn(inputVariants(), "h-auto py-2")}
          />
        </FormField>

        {topError && (
          <p role="alert" className="text-sm text-destructive-ink">
            {topError}
          </p>
        )}

        <div>
          <Button type="submit" disabled={pending}>
            {pending ? t("saving") : t("save")}
          </Button>
        </div>
      </fieldset>
    </form>
  )
}
