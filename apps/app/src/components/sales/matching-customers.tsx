"use client"

import { useState, useTransition } from "react"
import Link from "next/link"
import { useRouter } from "next/navigation"
import { useTranslations } from "next-intl"
import { CheckIcon, MessageCircleIcon, SendIcon } from "lucide-react"

import { Button } from "@/components/ui/button"
import { Modal } from "@/components/ui/modal"

import { recordShown } from "./actions"

export type Match = {
  buyerId: string
  name: string
  phone: string | null
  meta: string
  lastShown: string | null
}

const waNumber = (phone: string | null): string | null => {
  const digits = (phone ?? "").replace(/\D/g, "")
  if (digits.length < 8) return null
  // A local Omani number (8 digits) gets the country code.
  return digits.length === 8 ? `968${digits}` : digits
}

/**
 * "Four customers match this property" (the website's /sales page). Each match
 * sends the property on WhatsApp in one tap — the office's own WhatsApp, with
 * the public link and its preview — and the send is written into that
 * customer's history. "Send to all" walks the list one tap at a time: WhatsApp
 * opens one chat per tap, never a broadcast the office did not see.
 */
export const MatchingCustomers = ({
  listingId,
  message,
  matches,
  canSend,
}: {
  listingId: string
  /** The text sent: the property, its price and its public link. */
  message: string
  matches: Match[]
  canSend: boolean
}) => {
  const t = useTranslations("sales.matching")
  const router = useRouter()
  const [sent, setSent] = useState<Set<string>>(new Set())
  const [walking, setWalking] = useState(false)
  const [, start] = useTransition()

  const send = (match: Match) => {
    const number = waNumber(match.phone)
    if (!number) return
    window.open(`https://wa.me/${number}?text=${encodeURIComponent(message)}`, "_blank", "noopener")
    setSent((prev) => new Set(prev).add(match.buyerId))
    start(async () => {
      await recordShown(match.buyerId, listingId)
      router.refresh()
    })
  }

  const sendable = matches.filter((m) => waNumber(m.phone))

  if (matches.length === 0) return <p className="text-sm text-muted-foreground">{t("none")}</p>

  const row = (match: Match) => {
    const done = sent.has(match.buyerId)
    const number = waNumber(match.phone)
    return (
      <li
        key={match.buyerId}
        className="flex flex-wrap items-center justify-between gap-2 border-t border-hairline py-2.5 first:border-0 first:pt-0"
      >
        <span className="min-w-0">
          <Link href={`/buyers/${match.buyerId}`} className="block truncate font-medium text-brand-ink hover:underline">
            {match.name}
          </Link>
          <span className="block truncate text-xs text-muted-foreground">
            {match.meta}
            {match.lastShown && ` · ${t("lastSent", { date: match.lastShown })}`}
          </span>
        </span>
        {canSend && number && (
          <Button type="button" size="sm" variant={done ? "outline" : "default"} onClick={() => send(match)}>
            {done ? <CheckIcon aria-hidden /> : <MessageCircleIcon aria-hidden />}
            {done ? t("sent") : t("send")}
          </Button>
        )}
      </li>
    )
  }

  return (
    <div className="flex flex-col gap-3">
      <ul className="flex flex-col text-sm">{matches.map(row)}</ul>
      {canSend && sendable.length > 1 && (
        <>
          <Button type="button" onClick={() => setWalking(true)} className="self-start">
            <SendIcon aria-hidden />
            {t("sendAll", { n: sendable.length })}
          </Button>
          <Modal open={walking} onOpenChange={setWalking} title={t("sendAllTitle")} description={t("sendAllBody")}>
            <ul className="flex flex-col text-sm">{sendable.map(row)}</ul>
          </Modal>
        </>
      )}
    </div>
  )
}
