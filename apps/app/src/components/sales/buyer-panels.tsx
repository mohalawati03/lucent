"use client"

import { useActionState, useEffect, useRef, useState, useTransition } from "react"
import Link from "next/link"
import { useRouter } from "next/navigation"
import { useTranslations } from "next-intl"
import { CheckIcon, MessageCircleIcon } from "lucide-react"
import { toast } from "sonner"

import { FormField } from "@/components/property/form-field"
import { Button } from "@/components/ui/button"
import { SelectMenu } from "@/components/ui/select-menu"
import { Textarea } from "@/components/ui/textarea"
import { ACTIVITY_KINDS, OUTCOMES } from "@/lib/sales/vocab"

import { recordShown } from "./actions"
import { addBuyerActivity, type BuyerResult } from "./buyer-actions"

export type PropertyMatch = {
  listingId: string
  title: string
  meta: string
  url: string
  lastShown: string | null
}

const waNumber = (phone: string | null): string | null => {
  const digits = (phone ?? "").replace(/\D/g, "")
  if (digits.length < 8) return null
  return digits.length === 8 ? `968${digits}` : digits
}

/** The open listings that fit this customer, each one tap from their WhatsApp. */
export const BuyerMatches = ({
  buyerId,
  phone,
  matches,
  canSend,
}: {
  buyerId: string
  phone: string | null
  matches: PropertyMatch[]
  canSend: boolean
}) => {
  const t = useTranslations("sales.matching")
  const router = useRouter()
  const [sent, setSent] = useState<Set<string>>(new Set())
  const [, start] = useTransition()
  const number = waNumber(phone)

  if (matches.length === 0) return <p className="text-sm text-muted-foreground">{t("noneForBuyer")}</p>

  return (
    <ul className="flex flex-col text-sm">
      {matches.map((m) => {
        const done = sent.has(m.listingId)
        return (
          <li key={m.listingId} className="flex flex-wrap items-center justify-between gap-2 border-t border-hairline py-2.5 first:border-0 first:pt-0">
            <span className="min-w-0">
              <Link href={`/sales/${m.listingId}`} className="block truncate font-medium text-brand-ink hover:underline">
                {m.title}
              </Link>
              <span className="block truncate text-xs text-muted-foreground">
                {m.meta}
                {m.lastShown && ` · ${t("lastSent", { date: m.lastShown })}`}
              </span>
            </span>
            {canSend && number && (
              <Button
                type="button"
                size="sm"
                variant={done ? "outline" : "default"}
                onClick={() => {
                  window.open(`https://wa.me/${number}?text=${encodeURIComponent(`${m.title}\n${m.url}`)}`, "_blank", "noopener")
                  setSent((prev) => new Set(prev).add(m.listingId))
                  start(async () => {
                    await recordShown(buyerId, m.listingId)
                    router.refresh()
                  })
                }}
              >
                {done ? <CheckIcon aria-hidden /> : <MessageCircleIcon aria-hidden />}
                {done ? t("sent") : t("send")}
              </Button>
            )}
          </li>
        )
      })}
    </ul>
  )
}

/** A line in the customer's history: a call, a viewing, a note, an outcome. */
export const BuyerActivityForm = ({ buyerId }: { buyerId: string }) => {
  const t = useTranslations("sales.activityForm")
  const tKind = useTranslations("sales.listing.activity")
  const tOutcome = useTranslations("sales.outcomes")
  const router = useRouter()
  const [kind, setKind] = useState<string>("call")
  const [outcome, setOutcome] = useState<string>("")
  // The outcome picker is controlled, so a saved entry clears it here, in the
  // action itself, rather than in the effect that answers the save.
  const [state, formAction, pending] = useActionState<BuyerResult | null, FormData>(async (prev, fd) => {
    const result = await addBuyerActivity(buyerId, prev, fd)
    if (result.ok) setOutcome("")
    return result
  }, null)
  const form = useRef<HTMLFormElement>(null)
  const handled = useRef<BuyerResult | null>(null)

  useEffect(() => {
    if (!state || handled.current === state) return
    handled.current = state
    if (state.ok) {
      toast.success(t("saved"))
      form.current?.reset()
      router.refresh()
    }
  }, [state, router, t])

  return (
    <form ref={form} action={formAction} className="flex flex-col gap-3">
      <div className="grid gap-3 sm:grid-cols-2">
        <FormField id="kind" label={t("kind")}>
          <SelectMenu
            id="kind"
            name="kind"
            value={kind}
            onValueChange={setKind}
            options={ACTIVITY_KINDS.map((k) => ({ value: k, label: tKind(k) }))}
          />
        </FormField>
        <FormField id="outcome" label={t("outcome")}>
          <SelectMenu
            id="outcome"
            name="outcome"
            value={outcome}
            onValueChange={setOutcome}
            options={[{ value: "", label: t("noOutcome") }, ...OUTCOMES.map((o) => ({ value: o, label: tOutcome(o) }))]}
          />
        </FormField>
      </div>
      <FormField id="body" label={t("body")} error={state && !state.ok && state.fields?.includes("body") ? t("needSomething") : undefined}>
        <Textarea id="body" name="body" rows={2} maxLength={2000} />
      </FormField>
      <div className="flex justify-end">
        <Button type="submit" loading={pending}>
          {t("add")}
        </Button>
      </div>
    </form>
  )
}
