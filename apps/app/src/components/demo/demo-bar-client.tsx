"use client"

import { useEffect, useRef } from "react"
import { RefreshCwIcon } from "lucide-react"

import { signOut } from "@/app/(auth)/actions"

import {
  answerOtherTabs,
  askOwnerTab,
  demoFarewell,
  demoSignal,
  readTicket,
  wipeDevice,
  writeTicket,
} from "./tab-ticket"

/** Heartbeat while the page is open: well inside the ten-minute grace the
    server gives a farewell, so a second tab closing never ends a copy the
    first is still using. */
const HEARTBEAT_MS = 4 * 60 * 1000

type Props = {
  sandboxId: string
  joinUrl: string
  labels: { badge: string; note: string; switchRole: string; join: string }
}

/**
 * The demo's one piece of chrome: a small pill floating at the bottom centre
 * of every workspace and portal page inside a visitor's private copy. It FLOATS
 * rather than taking a row, because the staff shell is viewport-locked to one
 * screen (founder, note 18) and a banner row would push the dashboard past it.
 *
 * It also runs the tab's side of the lifetime contract (see tab-ticket.ts):
 * confirm this tab owns the copy (or adopt it from the tab that does), keep it
 * alive while open, and say goodbye on the way out.
 */
export const DemoBarClient = ({ sandboxId, joinUrl, labels }: Props) => {
  const ending = useRef(false)

  useEffect(() => {
    let cancelled = false
    const stopAnswering = answerOtherTabs()

    const endHere = async () => {
      if (ending.current) return
      ending.current = true
      await demoSignal("end")
      wipeDevice()
      window.location.replace("/login?ended=1")
    }

    const confirmOwnership = async () => {
      const mine = readTicket()
      if (mine?.id === sandboxId) {
        void demoSignal("alive", mine)
        return
      }
      // Not this tab's copy on record: a link opened in a new tab (same visit —
      // the owning tab hands its ticket over), or a tab reopened after closing
      // (nobody answers — the visit is over).
      const adopted = await askOwnerTab(sandboxId)
      if (cancelled) return
      if (adopted) {
        writeTicket(adopted)
        void demoSignal("alive", adopted)
      } else {
        await endHere()
      }
    }
    void confirmOwnership()

    const heartbeat = window.setInterval(() => {
      if (document.visibilityState === "visible") void demoSignal("alive", readTicket())
    }, HEARTBEAT_MS)

    const onHide = () => {
      if (!ending.current) demoFarewell(readTicket())
    }
    const onShow = (event: PageTransitionEvent) => {
      if (event.persisted) void demoSignal("alive", readTicket())
    }
    window.addEventListener("pagehide", onHide)
    window.addEventListener("pageshow", onShow)

    return () => {
      cancelled = true
      stopAnswering()
      window.clearInterval(heartbeat)
      window.removeEventListener("pagehide", onHide)
      window.removeEventListener("pageshow", onShow)
    }
  }, [sandboxId])

  return (
    <div className="pointer-events-none fixed inset-x-0 bottom-4 z-40 flex justify-center px-4 print:hidden">
      <div
        role="region"
        aria-label={labels.badge}
        className="pointer-events-auto flex max-w-full items-center gap-2 rounded-full bg-card py-1.5 ps-4 pe-1.5 text-sm text-card-foreground shadow-lg ring-1 ring-border"
      >
        <span className="flex shrink-0 items-center gap-2 font-medium">
          <span aria-hidden className="size-2 rounded-full bg-primary" />
          {labels.badge}
        </span>
        <span className="hidden truncate text-muted-foreground md:inline">{labels.note}</span>
        <form action={signOut} className="shrink-0">
          <button
            type="submit"
            className="inline-flex h-9 items-center gap-1.5 rounded-full bg-muted px-4 font-medium text-foreground transition-colors hover:bg-muted/70 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
          >
            <RefreshCwIcon aria-hidden className="size-3.5" />
            {labels.switchRole}
          </button>
        </form>
        <a
          href={joinUrl}
          className="inline-flex h-9 shrink-0 items-center rounded-full bg-primary px-4 font-medium text-primary-foreground transition-opacity hover:opacity-90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
        >
          {labels.join}
        </a>
      </div>
    </div>
  )
}
