"use client"

import * as React from "react"
import { flushSync } from "react-dom"
import { usePathname, useSearchParams } from "next/navigation"

/**
 * The slim top progress bar (§18). instrumentation-client.ts dispatches
 * "lucent:route-start" the moment any router transition begins; this island
 * shows a brand-colored bar that trickles (the keyframe in interaction.css),
 * then sprints to 100% and fades once the destination has actually rendered —
 * which is when pathname/searchParams change. Purely transform/opacity;
 * reduced motion swaps the trickle for a static translucent strip
 * (interaction.css). aria-hidden: route feedback for the eye only, the page
 * itself announces its arrival.
 */
export const RouteProgress = () => {
  const pathname = usePathname()
  const searchParams = useSearchParams()
  const [phase, setPhase] = React.useState<"idle" | "loading" | "done">("idle")

  const key = `${pathname}?${searchParams}`
  const keyRef = React.useRef(key)

  React.useEffect(() => {
    const onStart = (event: Event) => {
      const url = (event as CustomEvent<{ url?: string }>).detail?.url
      // A push to the URL we are already on changes nothing, so nothing would
      // ever complete the bar — ignore it rather than trickle forever.
      if (url) {
        try {
          const next = new URL(url, window.location.href)
          if (
            next.pathname === window.location.pathname &&
            next.search === window.location.search
          ) {
            return
          }
        } catch {
          // Unparseable detail: show the bar anyway.
        }
      }
      // This event is dispatched synchronously inside the click's router
      // transition, so a plain setState here is batched INTO that transition
      // and only commits when the destination arrives — on a slow connection
      // the bar never shows until the trip is already over. flushSync pulls
      // the update out of the pending transition and paints the strip now,
      // which is the entire point of a progress bar. It runs in a microtask
      // because Next can fire this while React is mid-render (a redirect
      // during render navigates too), where a bare flushSync is refused; a
      // microtask still runs before the scheduler task that would commit the
      // navigation, so the ordering stays: strip first, destination later.
      queueMicrotask(() => flushSync(() => setPhase("loading")))
    }
    window.addEventListener("lucent:route-start", onStart)
    return () => window.removeEventListener("lucent:route-start", onStart)
  }, [])

  // Arrival: the rendered route now matches a different key, so finish.
  React.useEffect(() => {
    if (key === keyRef.current) return
    keyRef.current = key
    setPhase((current) => (current === "loading" ? "done" : current))
  }, [key])

  // After the sprint-and-fade (250ms transform + 200ms delayed opacity),
  // unmount so the next trip starts from zero.
  React.useEffect(() => {
    if (phase !== "done") return
    const timer = window.setTimeout(() => setPhase("idle"), 450)
    return () => window.clearTimeout(timer)
  }, [phase])

  if (phase === "idle") return null

  return (
    <div
      aria-hidden
      className="no-print pointer-events-none fixed start-0 end-0 top-0 z-50"
    >
      <div data-phase={phase} className="route-progress-bar h-0.5 bg-primary" />
    </div>
  )
}
