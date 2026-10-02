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
import { fieldsFor, WATER_SOURCES, ZONINGS } from "@/lib/sales/attributes"
import { SALE_TYPES } from "@/lib/sales/vocab"
import { cn } from "@/lib/utils"

import type { SalesResult } from "./actions"

export type ListingDefaults = {
  asking_price_omr: string
  commission_percent: string
  listing_share_percent: string
  agent_user_id: string
  title_en: string
  title_ar: string
  description_en: string
  description_ar: string
  published: boolean
  notes: string
}

type Option = { id: string; label: string }

type AnyResult = SalesResult<{ id: string }> | SalesResult

type Props = {
  mode: "create" | "edit"
  action: (state: AnyResult | null, fd: FormData) => Promise<AnyResult>
  /** The units the office can list (create mode). */
  units?: Option[]
  /** Colleagues a manager may name as the agent; empty for staff. */
  colleagues: Option[]
  defaults?: Partial<ListingDefaults>
  /** A unit to start from (the unit page's "list for sale"). */
  presetUnitId?: string
  cancelHref: string
  doneHref?: (id: string) => string
}

const EMPTY: ListingDefaults = {
  asking_price_omr: "",
  commission_percent: "",
  listing_share_percent: "50",
  agent_user_id: "",
  title_en: "",
  title_ar: "",
  description_en: "",
  description_ar: "",
  published: false,
  notes: "",
}

/**
 * Listing a property for sale, or changing a listing's terms. Two kinds of
 * property: a unit the office already holds, or one on its own — a villa, a
 * plot, a farm, a whole building — whose own fields (zoning, plot area, water
 * source…) depend on its type. The public title and description are what the
 * listings site shows; nothing else about the owner ever leaves.
 */
export const ListingForm = ({ mode, action, units = [], colleagues, defaults, presetUnitId, cancelHref, doneHref }: Props) => {
  const t = useTranslations("sales.form")
  const tType = useTranslations("property.units.type")
  const tAttr = useTranslations("sales.attributes")
  const router = useRouter()
  const [state, formAction, pending] = useActionState<AnyResult | null, FormData>(action, null)
  const values = { ...EMPTY, ...defaults }
  const guard = useUnsavedChanges()
  const handled = useRef(false)

  const [kind, setKind] = useState<"unit" | "standalone">(presetUnitId || units.length > 0 ? "unit" : "standalone")
  const [unitId, setUnitId] = useState(presetUnitId ?? "")
  const [type, setType] = useState<string>("villa")
  const [agent, setAgent] = useState(values.agent_user_id)

  useEffect(() => {
    if (!state?.ok || handled.current) return
    handled.current = true
    guard.release()
    toast.success(t(mode === "create" ? "createdToast" : "savedToast"))
    const id = "data" in state && state.data ? (state.data as { id: string }).id : null
    router.push(id && doneHref ? doneHref(id) : cancelHref)
    router.refresh()
  }, [state, mode, router, t, guard, cancelHref, doneHref])

  const invalid = new Set(state && !state.ok ? state.fields ?? [] : [])
  const err = (name: string) => (invalid.has(name) ? t("errors.invalid") : undefined)
  const topError =
    state && !state.ok
      ? state.error === "readOnly"
        ? t("errors.readOnly")
        : state.error === "notYours"
          ? t("errors.notYours")
          : state.error === "server"
            ? t("errors.server")
            : state.error === "forbidden"
              ? t("errors.forbidden")
              : t("errors.check")
      : undefined

  const segment = (active: boolean) =>
    cn(
      "flex-1 rounded-full px-4 py-2 text-sm font-medium transition-colors",
      active ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:bg-brand-wash"
    )

  return (
    <form action={formAction} noValidate className="flex flex-col gap-4" {...guard.formProps}>
      {mode === "create" && (
        <FormSection title={t("sectionProperty")}>
          <input type="hidden" name="mode" value={kind} />
          {!presetUnitId && (
            <div className="flex gap-1 rounded-full bg-card p-1" role="radiogroup" aria-label={t("whichKind")}>
              <button type="button" role="radio" aria-checked={kind === "unit"} className={segment(kind === "unit")} onClick={() => setKind("unit")}>
                {t("kindUnit")}
              </button>
              <button
                type="button"
                role="radio"
                aria-checked={kind === "standalone"}
                className={segment(kind === "standalone")}
                onClick={() => setKind("standalone")}
              >
                {t("kindStandalone")}
              </button>
            </div>
          )}

          {kind === "unit" ? (
            presetUnitId ? (
              <input type="hidden" name="unit_id" value={presetUnitId} />
            ) : (
              <FormField id="unit_id" label={t("unit")} required error={err("unit_id")} hint={t("unitHint")}>
                <SelectMenu
                  id="unit_id"
                  name="unit_id"
                  value={unitId}
                  onValueChange={guard.track(setUnitId)}
                  options={units.map((u) => ({ value: u.id, label: u.label }))}
                  placeholder={t("unitPlaceholder")}
                  searchable
                />
              </FormField>
            )
          ) : (
            <>
              <FieldPair>
                <FormField id="type" label={t("type")} required error={err("type")}>
                  <SelectMenu
                    id="type"
                    name="type"
                    value={type}
                    onValueChange={guard.track(setType)}
                    options={SALE_TYPES.map((value) => ({ value, label: tType(value) }))}
                  />
                </FormField>
                <FormField id="area" label={t("area")} required error={err("area")} hint={t("areaHint")}>
                  <Input id="area" name="area" maxLength={120} aria-required />
                </FormField>
              </FieldPair>
              <FieldPair>
                <FormField id="property_name" label={t("propertyName")} required error={err("property_name")} hint={t("propertyNameHint")}>
                  <Input id="property_name" name="property_name" maxLength={200} aria-required />
                </FormField>
                <FormField id="property_name_ar" label={t("propertyNameAr")}>
                  <Input id="property_name_ar" name="property_name_ar" maxLength={200} dir="rtl" />
                </FormField>
              </FieldPair>
              <FieldPair>
                <FormField id="governorate" label={t("governorate")}>
                  <Input id="governorate" name="governorate" maxLength={120} />
                </FormField>
                <FormField id="area_sqm" label={t("areaSqm")}>
                  <Input id="area_sqm" name="area_sqm" inputMode="decimal" className="numeric" dir="ltr" />
                </FormField>
              </FieldPair>
              {["apartment", "villa", "building"].includes(type) && (
                <FieldPair>
                  <FormField id="bedrooms" label={t("bedrooms")}>
                    <Input id="bedrooms" name="bedrooms" inputMode="numeric" className="numeric" dir="ltr" />
                  </FormField>
                  <FormField id="bathrooms" label={t("bathrooms")}>
                    <Input id="bathrooms" name="bathrooms" inputMode="numeric" className="numeric" dir="ltr" />
                  </FormField>
                </FieldPair>
              )}
              {fieldsFor(type).length > 0 && (
                <div className="grid gap-x-4 gap-y-3 sm:grid-cols-2">
                  {fieldsFor(type).map((field) => {
                    const id = `attr_${field.key}`
                    if (field.kind === "bool") {
                      return <CheckboxField key={id} id={id} name={id} label={tAttr(field.key)} onCheckedChange={guard.markDirty} />
                    }
                    if (field.kind === "choice") {
                      const choices = field.key === "zoning" ? ZONINGS : WATER_SOURCES
                      return (
                        <FormField key={id} id={id} label={tAttr(field.key)} error={err(id)}>
                          <select
                            id={id}
                            name={id}
                            defaultValue=""
                            className="h-9 w-full rounded-md border border-input bg-card px-2 text-sm"
                          >
                            <option value="">{t("choose")}</option>
                            {choices.map((c) => (
                              <option key={c} value={c}>
                                {tAttr(`${field.key}_${c}`)}
                              </option>
                            ))}
                          </select>
                        </FormField>
                      )
                    }
                    return (
                      <FormField key={id} id={id} label={tAttr(field.key)} error={err(id)}>
                        <Input
                          id={id}
                          name={id}
                          inputMode={field.kind === "text" ? undefined : "decimal"}
                          className={field.kind === "text" ? undefined : "numeric"}
                          dir={field.kind === "text" ? undefined : "ltr"}
                          maxLength={200}
                        />
                      </FormField>
                    )
                  })}
                </div>
              )}
            </>
          )}
        </FormSection>
      )}

      <FormSection title={t("sectionTerms")}>
        <FieldPair>
          <FormField id="asking_price_omr" label={t("askingPrice")} required error={err("asking_price_omr")} hint={t("askingPriceHint")}>
            <Input
              id="asking_price_omr"
              name="asking_price_omr"
              inputMode="decimal"
              defaultValue={values.asking_price_omr}
              className="numeric"
              dir="ltr"
              aria-required
            />
          </FormField>
          {colleagues.length > 0 ? (
            <FormField id="agent_user_id" label={t("agent")} hint={t("agentHint")}>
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
          ) : (
            <FormField id="agent_note" label={t("agent")}>
              <p className="flex min-h-9 items-center text-sm text-muted-foreground">{t("agentYou")}</p>
            </FormField>
          )}
        </FieldPair>
        <FieldPair>
          <FormField id="commission_percent" label={t("commission")} error={err("commission_percent")} hint={t("commissionHint")}>
            <Input
              id="commission_percent"
              name="commission_percent"
              inputMode="decimal"
              defaultValue={values.commission_percent}
              className="numeric"
              dir="ltr"
            />
          </FormField>
          <FormField
            id="listing_share_percent"
            label={t("listingShare")}
            error={err("listing_share_percent")}
            hint={t("listingShareHint")}
          >
            <Input
              id="listing_share_percent"
              name="listing_share_percent"
              inputMode="decimal"
              defaultValue={values.listing_share_percent}
              className="numeric"
              dir="ltr"
            />
          </FormField>
        </FieldPair>
      </FormSection>

      <FormSection title={t("sectionPublic")}>
        <p className="text-sm text-muted-foreground">{t("publicHint")}</p>
        <FieldPair>
          <FormField id="title_ar" label={t("titleAr")}>
            <Input id="title_ar" name="title_ar" maxLength={140} defaultValue={values.title_ar} dir="rtl" />
          </FormField>
          <FormField id="title_en" label={t("titleEn")}>
            <Input id="title_en" name="title_en" maxLength={140} defaultValue={values.title_en} dir="ltr" />
          </FormField>
        </FieldPair>
        <FormField id="description_ar" label={t("descriptionAr")}>
          <Textarea id="description_ar" name="description_ar" rows={4} maxLength={4000} defaultValue={values.description_ar} dir="rtl" />
        </FormField>
        <FormField id="description_en" label={t("descriptionEn")}>
          <Textarea id="description_en" name="description_en" rows={4} maxLength={4000} defaultValue={values.description_en} dir="ltr" />
        </FormField>
        <CheckboxField
          id="published"
          name="published"
          label={t("publish")}
          description={t("publishHint")}
          defaultChecked={values.published}
          onCheckedChange={guard.markDirty}
        />
      </FormSection>

      <FormSection title={t("sectionInternal")}>
        <FormField id="notes" label={t("notes")} hint={t("notesHint")}>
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
