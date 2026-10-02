"use client"

import * as React from "react"

import { Analytics } from "@vercel/analytics/next"
import { useTranslations } from "next-intl"

import { Button } from "@/components/ui/button"
import { Link } from "@/i18n/navigation"

/*
 * The cookie banner (the Oct 2026 spec §10): small, bilingual, about
 * analytics only — the site runs no advertising trackers. Visits are counted
 * with Vercel's cookieless analytics unless the visitor says no; the choice
 * is kept in this browser and the banner does not ask again.
 */

type Choice = "granted" | "denied" | null

const KEY = "lucent-analytics"
const listeners = new Set<() => void>()

const read = (): Choice => {
  try {
    const value = window.localStorage.getItem(KEY)
    return value === "granted" || value === "denied" ? value : null
  } catch {
    return null
  }
}

const write = (choice: Exclude<Choice, null>) => {
  try {
    window.localStorage.setItem(KEY, choice)
  } catch {
    /* storage unavailable: the choice holds for this page only */
  }
  current = choice
  for (const listener of listeners) listener()
}

let current: Choice | undefined
const subscribe = (listener: () => void) => {
  listeners.add(listener)
  return () => listeners.delete(listener)
}
const snapshot = (): Choice => {
  if (current === undefined) current = read()
  return current
}

/** "unknown" on the server and before hydration, so nothing flashes. */
const useChoice = () =>
  React.useSyncExternalStore<Choice | "unknown">(subscribe, snapshot, () => "unknown")

/* The banner is in the server HTML (as "no choice yet"), so it paints with
   the page instead of arriving seconds later after hydration — late, it was
   the largest thing a phone painted, and Lighthouse timed the whole page by
   it. A visitor who already chose never sees it: the layout's pre-paint
   script marks <html data-analytics>, and the stylesheet hides it. */
const useBannerChoice = () => React.useSyncExternalStore<Choice>(subscribe, snapshot, () => null)

/** Vercel's visit counter, unless the visitor declined it. */
export function ConsentedAnalytics() {
  const choice = useChoice()
  if (choice === "unknown" || choice === "denied") return null
  return <Analytics />
}

export function CookieBanner() {
  const t = useTranslations("cookies")
  const choice = useBannerChoice()
  if (choice !== null) return null

  return (
    <div
      role="region"
      aria-label={t("label")}
      /* solid, not glass: over a busy picture a translucent card leaves its
         words unreadable */
      className="cookie-banner bg-card text-card-foreground border-border fixed inset-x-4 bottom-24 z-50 rounded-2xl border p-4 shadow-[0_18px_40px_-20px_rgb(15_23_42/0.45)] sm:inset-x-auto sm:start-4 sm:bottom-4 sm:max-w-sm"
    >
      <p className="text-sm leading-relaxed">
        {t("text")}{" "}
        <Link href="/legal/privacy#cookies" className="text-lumen underline underline-offset-4">
          {t("privacy")}
        </Link>
      </p>
      <div className="mt-3 flex gap-2">
        <Button size="sm" variant="luminous" className="px-4" onClick={() => write("granted")}>
          {t("accept")}
        </Button>
        <Button size="sm" variant="ghost" onClick={() => write("denied")}>
          {t("decline")}
        </Button>
      </div>
    </div>
  )
}
