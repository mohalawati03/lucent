"use client"

import { useActionState, useEffect, useMemo, useRef, useState } from "react"
import { useRouter } from "next/navigation"
import { useTranslations } from "next-intl"
import { toast } from "sonner"

import { FormField } from "@/components/property/form-field"
import { Button } from "@/components/ui/button"
import { DatePicker } from "@/components/ui/date-picker"
import { Modal } from "@/components/ui/modal"
import { SelectMenu } from "@/components/ui/select-menu"
import type { Locale } from "@/i18n/config"

import { setUnitOwner, type UnitOwnerResult } from "./unit-owner-actions"

type Owner = { id: string; nameEn: string; nameAr: string | null }

/** The choice that hands the unit back to its building's owners. */
const BACK_TO_BUILDING = "building"

/**
 * "Record a new owner" (0057), manager only. The unit's current holder ends on
 * the chosen day and the new one holds it from then; "the building's owners"
 * hands it back to the building. The rent from that day reaches the new
 * holder's statement; the tenancy and its cheques are not touched.
 */
export const UnitOwnerDialog = ({
  unitId,
  owners,
  locale,
  heldApart,
}: {
  unitId: string
  owners: Owner[]
  locale: Locale
  /** The unit is held in someone's own name now, so "back to the building" is offered. */
  heldApart: boolean
}) => {
  const t = useTranslations("property.units.ownerDialog")
  const router = useRouter()
  const [open, setOpen] = useState(false)
  const [ownerId, setOwnerId] = useState("")
  const [from, setFrom] = useState(() => new Date().toISOString().slice(0, 10))
  const action = useMemo(() => setUnitOwner.bind(null, unitId), [unitId])
  const [state, formAction, pending] = useActionState<UnitOwnerResult | null, FormData>(action, null)
  const handled = useRef<UnitOwnerResult | null>(null)

  useEffect(() => {
    if (!state?.ok || handled.current === state) return
    handled.current = state
    setOpen(false)
    toast.success(t("savedToast"))
    router.refresh()
  }, [state, router, t])

  const label = (o: Owner) => (locale === "ar" ? o.nameAr || o.nameEn : o.nameEn)
  const options = [
    ...(heldApart ? [{ value: BACK_TO_BUILDING, label: t("backToBuilding") }] : []),
    ...owners.map((o) => ({ value: o.id, label: label(o) })),
  ]
  const error = state && !state.ok ? t(`errors.${state.error}`) : undefined

  return (
    <>
      <Button type="button" variant="outline" size="sm" onClick={() => setOpen(true)}>
        {t("trigger")}
      </Button>
      <Modal open={open} onOpenChange={setOpen} title={t("title")} description={t("subtitle")}>
        <form action={formAction} className="flex flex-col gap-4">
          <FormField id="owner_id" label={t("owner")} required>
            <SelectMenu
              id="owner_id"
              name="owner_id"
              value={ownerId}
              onValueChange={setOwnerId}
              options={options}
              placeholder={t("ownerPlaceholder")}
              searchable
            />
          </FormField>
          <FormField id="from" label={t("from")} hint={t("fromHint")}>
            <DatePicker id="from" name="from" value={from} onValueChange={setFrom} wrapperClassName="max-w-56" />
          </FormField>
          {error && (
            <p role="alert" className="text-sm text-destructive-ink">
              {error}
            </p>
          )}
          <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
            <Button type="button" variant="outline" onClick={() => setOpen(false)} disabled={pending}>
              {t("cancel")}
            </Button>
            <Button type="submit" loading={pending} disabled={ownerId === ""}>
              {t("submit")}
            </Button>
          </div>
        </form>
      </Modal>
    </>
  )
}
