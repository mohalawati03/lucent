"use client"

import { useActionState, useEffect, useRef, useState, useTransition } from "react"
import { useRouter } from "next/navigation"
import { useTranslations } from "next-intl"
import { toast } from "sonner"

import { Button } from "@/components/ui/button"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { SelectMenu } from "@/components/ui/select-menu"

import { saveBuildingPayee, saveCollectionAccount, type PayeeState } from "./actions"

export type CollectionAccount = {
  bankName: string
  accountName: string
  accountNumber: string
  iban: string
}

export type BuildingPayee = {
  id: string
  name: string
  payeeOwnerId: string | null
  owners: { id: string; name: string }[]
}

const initial: PayeeState = { ok: false }

/** Radix refuses an item whose value is the empty string, so the org-default
 *  choice travels under a sentinel and is translated back to null on save. No
 *  owner id can collide with it — they are UUIDs. */
const ORG_DEFAULT = "org-default"

const BuildingRow = ({ building }: { building: BuildingPayee }) => {
  const t = useTranslations("property.settings.payee")
  const router = useRouter()
  const [pending, start] = useTransition()
  const [value, setValue] = useState(building.payeeOwnerId ?? ORG_DEFAULT)

  const onChange = (next: string) => {
    setValue(next)
    start(async () => {
      const result = await saveBuildingPayee(building.id, next === ORG_DEFAULT ? null : next)
      if (!result.ok) {
        toast.error(t("errors.server"))
        setValue(building.payeeOwnerId ?? ORG_DEFAULT)
        return
      }
      toast.success(t("buildingSaved"))
      router.refresh()
    })
  }

  return (
    <div className="flex flex-wrap items-center justify-between gap-3 py-2.5">
      <span className="min-w-0 text-sm text-foreground">{building.name}</span>
      {/* The workspace's own select (note 72): the pill dress every other menu
          wears comes with SelectMenu, never restated here. w-64 is ONE shared
          width for every row — sized to the longest realistic option ("Office
          account (default)" / an owner's name) — because a column of pills
          each hugging its own label read as a ragged edge, not a column. */}
      <SelectMenu
        value={value}
        onValueChange={onChange}
        disabled={pending || building.owners.length === 0}
        aria-label={t("payeeFor", { building: building.name })}
        options={[
          { value: ORG_DEFAULT, label: t("orgDefault") },
          ...building.owners.map((o) => ({
            value: o.id,
            label: t("ownerOption", { name: o.name }),
          })),
        ]}
        className="w-64"
      />
    </div>
  )
}

/**
 * Payee settings (§8.5.1), manager+. The org's own collection account is the
 * default a tenant is shown; a per-building override points a self-managed building
 * at its owner's own account. The bank fields are written through definer RPCs, so
 * an IBAN that is too short is refused server-side and surfaced here.
 */
export const PayeeSettings = ({
  account,
  buildings,
}: {
  account: CollectionAccount
  buildings: BuildingPayee[]
}) => {
  const t = useTranslations("property.settings.payee")
  const router = useRouter()
  const [state, action, pending] = useActionState(saveCollectionAccount, initial)
  // Each successful submit returns a DISTINCT state object; remembering the
  // one already thanked keeps the toast at one per save even when the effect
  // re-runs because router.refresh() re-rendered and handed `t` a new identity
  // (note 74a — the branding form fired a fan of toasts this way).
  const thanked = useRef<PayeeState | null>(null)

  useEffect(() => {
    if (!state.ok || thanked.current === state) return
    thanked.current = state
    toast.success(t("saved"))
    router.refresh()
  }, [state, router, t])

  const formError = !state.ok ? state.message : undefined

  return (
    <div className="flex flex-col gap-6">
      <form action={action} className="flex flex-col gap-4">
        {/* FLAT (founder note 40): a settings card is a borderless plane on the canvas — the ui Card shadow is silenced on every settings tab. */}
        <Card className="shadow-none">
          <CardHeader>
            <CardTitle className="text-sm">{t("collectionTitle")}</CardTitle>
          </CardHeader>
          <CardContent className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="bank_name">{t("bankName")}</Label>
              <Input id="bank_name" name="bank_name" defaultValue={account.bankName} maxLength={120} />
            </div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="account_name">{t("accountName")}</Label>
              <Input id="account_name" name="account_name" defaultValue={account.accountName} maxLength={120} />
            </div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="account_number">{t("accountNumber")}</Label>
              <Input
                id="account_number"
                name="account_number"
                defaultValue={account.accountNumber}
                dir="ltr"
                maxLength={40}
              />
            </div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="iban">{t("iban")}</Label>
              <Input id="iban" name="iban" defaultValue={account.iban} dir="ltr" maxLength={34} />
            </div>
          </CardContent>
        </Card>

        {formError && (
          <p role="alert" className="text-sm text-destructive-ink">
            {t(`errors.${formError}`)}
          </p>
        )}

        <div>
          <Button type="submit" disabled={pending}>
            {pending ? t("saving") : t("save")}
          </Button>
        </div>
      </form>

      <Card className="shadow-none">
        <CardHeader>
          <CardTitle className="text-sm">{t("buildingsTitle")}</CardTitle>
        </CardHeader>
        <CardContent>
          <p className="pb-2 text-xs text-muted-foreground">{t("buildingsHint")}</p>
          {buildings.length === 0 ? (
            <p className="text-sm text-muted-foreground">{t("noBuildings")}</p>
          ) : (
            <div className="divide-y divide-border">
              {buildings.map((b) => (
                <BuildingRow key={b.id} building={b} />
              ))}
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  )
}
