"use client"

import { useActionState, useEffect, useRef, useState, useTransition } from "react"
import { useRouter } from "next/navigation"
import { useTranslations } from "next-intl"
import { CopyIcon, MessageCircleIcon, PlusIcon, Trash2Icon } from "lucide-react"
import { toast } from "sonner"

import { FieldPair } from "@/components/property/form-shell"
import { FormField } from "@/components/property/form-field"
import { RecordCard, RecordCardHeader } from "@/components/shared/record-card"
import { Button } from "@/components/ui/button"
import { Checkbox, CheckboxField } from "@/components/ui/checkbox"
import { Input } from "@/components/ui/input"
import { Modal } from "@/components/ui/modal"

import {
  inviteDeveloperLogin,
  removeDeveloper,
  revokeDeveloperLogin,
  saveDeveloper,
  setBuildingShared,
  setDeveloperShowPrices,
  type DeveloperResult,
} from "./developer-actions"

export const AddDeveloper = () => {
  const t = useTranslations("sales.developers")
  const router = useRouter()
  const [open, setOpen] = useState(false)
  const action = saveDeveloper.bind(null, null)
  const [state, formAction, pending] = useActionState<DeveloperResult | null, FormData>(action, null)
  const handled = useRef<DeveloperResult | null>(null)

  useEffect(() => {
    if (!state?.ok || handled.current === state) return
    handled.current = state
    setOpen(false)
    toast.success(t("added"))
    router.refresh()
  }, [state, router, t])

  return (
    <>
      <Button type="button" onClick={() => setOpen(true)}>
        <PlusIcon aria-hidden />
        {t("add")}
      </Button>
      <Modal open={open} onOpenChange={setOpen} title={t("addTitle")} description={t("addBody")}>
        <form action={formAction} className="flex flex-col gap-4">
          <FieldPair>
            <FormField id="name_en" label={t("nameEn")} required error={state && !state.ok ? t("nameNeeded") : undefined}>
              <Input id="name_en" name="name_en" maxLength={200} aria-required />
            </FormField>
            <FormField id="name_ar" label={t("nameAr")}>
              <Input id="name_ar" name="name_ar" maxLength={200} dir="rtl" />
            </FormField>
          </FieldPair>
          <FieldPair>
            <FormField id="phone" label={t("phone")}>
              <Input id="phone" name="phone" maxLength={40} inputMode="tel" className="numeric" dir="ltr" />
            </FormField>
            <FormField id="email" label={t("email")}>
              <Input id="email" name="email" maxLength={200} type="email" dir="ltr" />
            </FormField>
          </FieldPair>
          <CheckboxField id="show_prices" name="show_prices" label={t("showPrices")} description={t("showPricesHint")} />
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={() => setOpen(false)}>
              {t("cancel")}
            </Button>
            <Button type="submit" loading={pending}>
              {t("save")}
            </Button>
          </div>
        </form>
      </Modal>
    </>
  )
}

export type DeveloperView = {
  id: string
  name: string
  showPrices: boolean
  sharedBuildingIds: string[]
  logins: { id: string; label: string }[]
}

/**
 * One developer: what they see (the buildings shared with them, and whether
 * prices show), and who logs in for them. A login is a one-time link the
 * office sends; the person it names redeems it and nobody else can.
 */
export const DeveloperCard = ({
  developer,
  buildings,
}: {
  developer: DeveloperView
  buildings: { id: string; name: string }[]
}) => {
  const t = useTranslations("sales.developers")
  const router = useRouter()
  const [pending, start] = useTransition()
  const invite = inviteDeveloperLogin.bind(null, developer.id)
  const [inviteState, inviteAction, inviting] = useActionState<DeveloperResult | null, FormData>(invite, null)
  const link = inviteState?.ok ? (inviteState.link ?? null) : null
  const handled = useRef<DeveloperResult | null>(null)

  useEffect(() => {
    if (!inviteState || handled.current === inviteState) return
    handled.current = inviteState
    if (inviteState.ok && inviteState.link) router.refresh()
  }, [inviteState, router])

  const run = (act: () => Promise<DeveloperResult>, done?: string) =>
    start(async () => {
      const result = await act()
      if (result.ok) {
        if (done) toast.success(done)
        router.refresh()
      } else toast.error(t("failed"))
    })

  return (
    <RecordCard as="section">
      <RecordCardHeader
        title={developer.name}
        action={
          <Button
            type="button"
            variant="ghost"
            size="sm"
            disabled={pending}
            onClick={() => {
              if (window.confirm(t("confirmRemove"))) run(() => removeDeveloper(developer.id), t("removed"))
            }}
          >
            <Trash2Icon aria-hidden />
            <span className="sr-only">{t("remove")}</span>
          </Button>
        }
      />
      <div className="grid gap-4 lg:grid-cols-2">
        <div className="flex flex-col gap-2">
          <h3 className="text-sm font-medium">{t("sharesTitle")}</h3>
          {buildings.length === 0 ? (
            <p className="text-sm text-muted-foreground">{t("noBuildings")}</p>
          ) : (
            <ul className="flex flex-col gap-2">
              {buildings.map((b) => {
                const shared = developer.sharedBuildingIds.includes(b.id)
                return (
                  <li key={b.id} className="flex items-center gap-2.5 text-sm">
                    <Checkbox
                      id={`share-${developer.id}-${b.id}`}
                      checked={shared}
                      disabled={pending}
                      onCheckedChange={(next) => run(() => setBuildingShared(developer.id, b.id, next === true))}
                    />
                    <label htmlFor={`share-${developer.id}-${b.id}`}>{b.name}</label>
                  </li>
                )
              })}
            </ul>
          )}
          <div className="mt-2 border-t border-hairline pt-3">
            <CheckboxField
              id={`prices-${developer.id}`}
              label={t("showPrices")}
              description={t("showPricesHint")}
              checked={developer.showPrices}
              disabled={pending}
              onCheckedChange={(next) => run(() => setDeveloperShowPrices(developer.id, next === true))}
            />
          </div>
        </div>
        <div className="flex flex-col gap-2">
          <h3 className="text-sm font-medium">{t("loginsTitle")}</h3>
          {developer.logins.length === 0 ? (
            <p className="text-sm text-muted-foreground">{t("noLogins")}</p>
          ) : (
            <ul className="flex flex-col text-sm">
              {developer.logins.map((login) => (
                <li key={login.id} className="flex items-center justify-between gap-2 border-t border-hairline py-2 first:border-0 first:pt-0">
                  <span className="truncate">{login.label}</span>
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    disabled={pending}
                    onClick={() => {
                      if (window.confirm(t("confirmRevoke"))) run(() => revokeDeveloperLogin(login.id), t("revoked"))
                    }}
                  >
                    {t("revoke")}
                  </Button>
                </li>
              ))}
            </ul>
          )}
          <form action={inviteAction} className="mt-2 flex flex-wrap items-end gap-2 border-t border-hairline pt-3">
            <FormField id={`invite-${developer.id}`} label={t("inviteLabel")} className="min-w-56 flex-1">
              <Input id={`invite-${developer.id}`} name="email" type="email" dir="ltr" placeholder="name@developer.om" />
            </FormField>
            <Button type="submit" variant="outline" loading={inviting}>
              {t("invite")}
            </Button>
          </form>
          {inviteState && !inviteState.ok && <p className="text-sm text-destructive-ink">{t("inviteFailed")}</p>}
          {link && (
            <div className="flex flex-col gap-2 rounded-xl bg-brand-wash/60 p-3 text-sm">
              <p>{t("linkReady")}</p>
              <code className="block truncate rounded bg-card px-2 py-1 text-xs" dir="ltr">
                {link}
              </code>
              <div className="flex flex-wrap gap-2">
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={async () => {
                    await navigator.clipboard.writeText(link)
                    toast.success(t("copied"))
                  }}
                >
                  <CopyIcon aria-hidden />
                  {t("copy")}
                </Button>
                <Button asChild size="sm" variant="outline">
                  <a href={`https://wa.me/?text=${encodeURIComponent(`${t("inviteMessage")}\n${link}`)}`} target="_blank" rel="noreferrer">
                    <MessageCircleIcon aria-hidden />
                    {t("sendWhatsApp")}
                  </a>
                </Button>
              </div>
            </div>
          )}
        </div>
      </div>
    </RecordCard>
  )
}
