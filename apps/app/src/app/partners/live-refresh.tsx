"use client"

import { useEffect } from "react"
import { useRouter } from "next/navigation"

/**
 * "Everything live" (founder): while the dashboard is open and visible it
 * re-reads itself every twenty seconds, so a referral appears the moment the
 * client reaches checkout — no reload, no stale numbers. A hidden tab pauses.
 */
export const LiveRefresh = ({ everyMs = 20_000 }: { everyMs?: number }) => {
  const router = useRouter()
  useEffect(() => {
    const tick = () => {
      if (document.visibilityState === "visible") router.refresh()
    }
    const timer = window.setInterval(tick, everyMs)
    document.addEventListener("visibilitychange", tick)
    return () => {
      window.clearInterval(timer)
      document.removeEventListener("visibilitychange", tick)
    }
  }, [router, everyMs])
  return null
}
