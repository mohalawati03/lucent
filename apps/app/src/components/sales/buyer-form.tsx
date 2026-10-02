"use client"

import { useActionState, useEffect, useRef, useState } from "react"
import { useRouter } from "next/navigation"
import { useTranslations } from "next-intl"
import { toast } from "sonner"

import { FieldPair, FormActions, FormSection } from "@/components/property/form-shell"
import { FormField } from "@/components/property/form-field"
import { useUnsavedChanges } from "@/components/property/use-unsaved-changes"
import { CheckboxField } from "@/components/ui/checkbox"
import { Input } from "@/components/ui/input"
import { SelectMenu } from "@/components/ui/select-menu"
import { Textarea } from "@/components/ui/textarea"
import { BUYER_SOURCES, BUYER_STATUSES, SALE_TYPES } from "@/lib/sales/vocab"

import type { BuyerResult } from "./buyer-actions"

export type BuyerDefaults = {
  name: string
  phone: string
  email: string
  purpose: string
  wants_types: string[]
  areas: string
  budget_min_omr: string
  budget_max_omr: string
  bedrooms_min: string
  source: string
  agent_user_id: string
  status: string
  notes: string
}

const EMPTY: BuyerDefaults = {
  name: "",
  phone: "",
  email: "",
  purpose: "live",
  wants_types: [],
  areas: "",
  budget_min_omr: "",
  budget_max_omr: "",
  bedrooms_min: "",
  source: "office",
  agent_user_id: "",
  status: "active",
  notes: "",
}

/**
 * A customer's record: who they are, what they want — types, areas, budget,
 * bedrooms — and who looks after them. A want left blank matches anything, so
 * the office writes down only what the customer actually said.
 */
export const BuyerForm = ({
  mode,
  action,
  colleagues,
  defaults,
  cancelHref,
}: {
  mode: "create" | "edit"
  action: (state: BuyerResult | null, fd: FormData) => Promise<BuyerResult>
  colleagues: { id: string; label: string }[]
  defaults?: Partial<BuyerDefaults>
  cancelHref: string
}) => {
  const t = useTranslations("sales.buyerForm")
  const tType = useTranslations("property.units.type")
  const tSource = useTranslations("sales.sources")
  const tStatus = useTranslations("sales.buyerStatus")
  const router = useRouter()
  const [state, formAction, pending] = useActionState<BuyerResult | null, FormData>(action, null)
  const values = { ...EMPTY, ...defaults }
  const guard = useUnsavedChanges()
  const handled = useRef(false)
  const [purpose, setPurpose] = useState(values.purpose)
  const [source, setSource] = useState(values.source)
  const [agent, setAgent] = useState(values.agent_user_id)
  const [status, setStatus] = useState(values.status)

  useEffect(() => {
    if (!state?.ok || handled.current) return
    handled.current = true
    guard.release()
    toast.success(t(mode === "create" ? "createdToast" : "savedToast"))
    router.push(state.id ? `/buyers/${state.id}` : cancelHref)
    router.refresh()
  }, [state, mode, router, t, guard, cancelHref])

  const invalid = new Set(state && !state.ok ? state.fields ?? [] : [])
  const err = (name: string) => (invalid.has(name) ? t("errors.invalid") : undefined)

  return (
    <form action={formAction} noValidate className="flex flex-col gap-4" {...guard.formProps}>
      <FormSection title={t("sectionWho")}>
        <FormField id="name" label={t("name")} required error={err("name")}>
          <Input id="name" name="name" defaultValue={values.name} maxLength={200} aria-required />
        </FormField>
        <FieldPair>
          <FormField id="phone" label={t("phone")} hint={t("phoneHint")}>
            <Input id="phone" name="phone" defaultValue={values.phone} maxLength={40} inputMode="tel" className="numeric" dir="ltr" />
          </FormField>
          <FormField id="email" label={t("email")}>
            <Input id="email" name="email" type="email" defaultValue={values.email} maxLength={200} dir="ltr" />
          </FormField>
        </FieldPair>
        <FieldPair>
          <FormField id="source" label={t("source")}>
            <SelectMenu
              id="source"
              name="source"
              value={source}
              onValueChange={guard.track(setSource)}
              options={BUYER_SOURCES.map((s) => ({ value: s, label: tSource(s) }))}
            />
          </FormField>
          {colleagues.length > 0 && (
            <FormField id="agent_user_id" label={t("agent")}>
              <SelectMenu
                id="agent_user_id"
                name="agent_user_id"
                value={agent}
                onValueChange={guard.track(setAgent)}
                options={colleagues.map((c) => ({ value: c.id, label: c.label }))}
                placeholder={t("agentMe")}
                searchable
              />
            </FormField>
          )}
        </FieldPair>
        {mode === "edit" && (
          <FormField id="status" label={t("status")}>
            <SelectMenu
              id="status"
              name="status"
              value={status}
              onValueChange={guard.track(setStatus)}
              options={BUYER_STATUSES.map((s) => ({ value: s, label: tStatus(s) }))}
            />
          </FormField>
        )}
      </FormSection>

      <FormSection title={t("sectionWants")}>
        <p className="text-sm text-muted-foreground">{t("wantsHint")}</p>
        <FormField id="purpose" label={t("purpose")}>
          <SelectMenu
            id="purpose"
            name="purpose"
            value={purpose}
            onValueChange={guard.track(setPurpose)}
            options={[
              { value: "live", label: t("purposeLive") },
              { value: "invest", label: t("purposeInvest") },
            ]}
          />
        </FormField>
        <fieldset className="flex flex-col gap-2">
          <legend className="mb-1 text-sm font-medium">{t("types")}</legend>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
            {SALE_TYPES.map((type) => (
              <CheckboxField
                key={type}
                id={`wants_${type}`}
                name="wants_types"
                value={type}
                label={tType(type)}
                defaultChecked={values.wants_types.includes(type)}
                onCheckedChange={guard.markDirty}
              />
            ))}
          </div>
        </fieldset>
        <FormField id="areas" label={t("areas")} hint={t("areasHint")}>
          <Input id="areas" name="areas" defaultValue={values.areas} maxLength={600} />
        </FormField>
        <FieldPair>
          <FormField id="budget_min_omr" label={t("budgetMin")} error={err("budget_min_omr")}>
            <Input id="budget_min_omr" name="budget_min_omr" defaultValue={values.budget_min_omr} inputMode="decimal" className="numeric" dir="ltr" />
          </FormField>
          <FormField id="budget_max_omr" label={t("budgetMax")} error={err("budget_max_omr")}>
            <Input id="budget_max_omr" name="budget_max_omr" defaultValue={values.budget_max_omr} inputMode="decimal" className="numeric" dir="ltr" />
          </FormField>
        </FieldPair>
        <FormField id="bedrooms_min" label={t("bedroomsMin")} error={err("bedrooms_min")}>
          <Input
            id="bedrooms_min"
            name="bedrooms_min"
            defaultValue={values.bedrooms_min}
            inputMode="numeric"
            className="numeric"
            wrapperClassName="max-w-40"
            dir="ltr"
          />
        </FormField>
      </FormSection>

      <FormSection title={t("sectionNotes")}>
        <FormField id="notes" label={t("notes")}>
          <Textarea id="notes" name="notes" rows={3} maxLength={4000} defaultValue={values.notes} />
        </FormField>
      </FormSection>

      <FormActions
        submitLabel={t(mode === "create" ? "create" : "save")}
        savingLabel={t("saving")}
        pending={pending}
        cancelLabel={t("cancel")}
        onCancel={() => guard.leave(cancelHref)}
      >
        {state && !state.ok && (
          <p role="alert" className="text-sm text-destructive-ink">
            {state.error === "readOnly" ? t("errors.readOnly") : state.error === "invalid" ? t("errors.check") : t("errors.server")}
          </p>
        )}
      </FormActions>
      {guard.dialog}
    </form>
  )
}
