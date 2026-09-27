"use client"

import { useEffect, useState, useSyncExternalStore } from "react"
import {
  BriefcaseIcon,
  Building2Icon,
  ChevronRightIcon,
  ClipboardListIcon,
  CrownIcon,
  KeyRoundIcon,
  LoaderCircleIcon,
  type LucideIcon,
} from "lucide-react"
import { useTranslations } from "next-intl"

import { AuthCardHeading, AuthLiveRegion, AuthNotice } from "@/components/auth/auth-parts"
import {
  answerOtherTabs,
  demoFarewell,
  demoSignal,
  parseTicket,
  readTicket,
  readTicketRaw,
  subscribeTicket,
  wipeDevice,
  writeTicket,
} from "@/components/demo/tab-ticket"
import type { DemoPersona } from "@/lib/demo-sandbox"
import { cn } from "@/lib/utils"

import { endDemo, startDemo } from "./demo-actions"

const ICONS: Record<DemoPersona, LucideIcon> = {
  owner: CrownIcon,
  manager: BriefcaseIcon,
  staff: ClipboardListIcon,
  landlord: Building2Icon,
  tenant: KeyRoundIcon,
}

type Props = {
  personas: DemoPersona[]
  /** ?ended=1 — the proxy sent a visitor here because their copy is gone. */
  ended: boolean
}

/**
 * THE DEMO'S FRONT DOOR (founder, 0046): the sign-in card, with the form
 * replaced by the five people a visitor can be. One click copies the demo
 * office for them (the first time) and walks them in as that person; "Switch
 * role" in the demo pill brings them back here with their copy intact, and
 * the next pick re-enters the SAME copy as someone else.
 */
export const DemoPicker = ({ personas, ended }: Props) => {
  const t = useTranslations("demo.picker")
  const [pending, setPending] = useState<DemoPersona | null>(null)
  const [error, setError] = useState<string | null>(null)
  // The tab's own copy, if it has one. sessionStorage is the browser's, so the
  // server renders "no ticket" and the client adopts the stored one straight
  // after hydration — no mismatch, no flash of the wrong notice.
  const ticket = parseTicket(useSyncExternalStore(subscribeTicket, readTicketRaw, () => null))
  const heldId = ticket?.id ?? null

  // Kept alive while the visitor stands on this page between roles.
  useEffect(() => {
    const held = readTicket()
    if (!held) return
    void demoSignal("alive", held)
    const stopAnswering = answerOtherTabs()
    const onHide = () => demoFarewell(readTicket())
    window.addEventListener("pagehide", onHide)
    return () => {
      stopAnswering()
      window.removeEventListener("pagehide", onHide)
    }
  }, [heldId])

  const choose = async (persona: DemoPersona) => {
    if (pending) return
    setPending(persona)
    setError(null)
    const result = await startDemo(persona, readTicket())
    if (!result.ok) {
      setPending(null)
      setError(t(`errors.${result.code}`))
      return
    }
    // A new copy starts with a clean device; a re-entry keeps this tab's state.
    if (result.fresh) wipeDevice()
    writeTicket(result.ticket)
    // A full navigation, so the next request carries the new session and the
    // proxy resolves the visitor's own copy.
    window.location.assign(result.home)
  }

  const startOver = async () => {
    if (pending) return
    await endDemo(readTicket())
    wipeDevice()
  }

  return (
    <div className="flex flex-col gap-5">
      <AuthCardHeading title={t("title")} description={t("body")} />

      {ticket ? (
        <AuthNotice tone="sent">
          <span className="flex flex-col items-start gap-1">
            {t("continuing")}
            <button
              type="button"
              onClick={startOver}
              className="font-medium underline underline-offset-4 hover:no-underline"
            >
              {t("startOver")}
            </button>
          </span>
        </AuthNotice>
      ) : ended ? (
        <AuthNotice tone="sent">{t("ended")}</AuthNotice>
      ) : null}

      {error && <AuthNotice tone="error">{error}</AuthNotice>}
      <AuthLiveRegion message={error ?? (pending ? t("preparing") : null)} />

      {personas.length === 0 ? (
        <AuthNotice tone="error" announce>
          {t("errors.unavailable")}
        </AuthNotice>
      ) : (
        <ul className="flex flex-col gap-1" aria-label={t("listLabel")}>
          {personas.map((persona) => {
            const Icon = ICONS[persona]
            const busy = pending === persona
            return (
              <li key={persona}>
                <button
                  type="button"
                  onClick={() => choose(persona)}
                  disabled={pending !== null}
                  aria-busy={busy || undefined}
                  className={cn(
                    "group flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-start transition-colors",
                    "hover:bg-muted focus-visible:bg-muted focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring",
                    "disabled:cursor-default",
                    pending !== null && !busy && "opacity-50",
                    busy && "bg-muted"
                  )}
                >
                  <span
                    aria-hidden
                    className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-brand-wash text-brand-ink"
                  >
                    {busy ? (
                      <LoaderCircleIcon className="size-5 animate-spin" />
                    ) : (
                      <Icon className="size-5" />
                    )}
                  </span>
                  <span className="flex min-w-0 flex-1 flex-col">
                    <span className="text-sm font-medium">{t(`personas.${persona}.title`)}</span>
                    <span className="text-xs text-muted-foreground">
                      {busy ? t("preparing") : t(`personas.${persona}.body`)}
                    </span>
                  </span>
                  <ChevronRightIcon
                    aria-hidden
                    className="size-4 shrink-0 text-tertiary-foreground transition-transform group-hover:translate-x-0.5 rtl:rotate-180 rtl:group-hover:-translate-x-0.5"
                  />
                </button>
              </li>
            )
          })}
        </ul>
      )}

      <p className="text-2xs text-tertiary-foreground">{t("footnote")}</p>
    </div>
  )
}
