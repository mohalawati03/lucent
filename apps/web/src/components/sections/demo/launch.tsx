"use client"

import * as React from "react"
import { LoaderCircleIcon, PlayIcon } from "lucide-react"

import { Button } from "@/components/ui/button"

/**
 * THE ONE DOOR INTO THE LIVE DEMO (founder, 2026-09-28: "it lags then takes me
 * there"). /demo used to redirect straight to the demo app, so a click on
 * "Live demo" gave no sign of life while the other app loaded. The page is the
 * website's own now, and this button is the door: a plain link to the demo's
 * role picker that, once pressed, says so — "Opening the demo…" with a
 * spinner until the picker paints.
 *
 * A modified click (new tab or window) is left alone and never marks the page
 * busy, and a page restored from the back-forward cache wakes up un-pressed.
 */
export function DemoLaunch({
  href,
  label,
  pendingLabel,
}: {
  href: string
  label: string
  pendingLabel: string
}) {
  const [pending, setPending] = React.useState(false)

  React.useEffect(() => {
    const onShow = (event: PageTransitionEvent) => {
      if (event.persisted) setPending(false)
    }
    window.addEventListener("pageshow", onShow)
    return () => window.removeEventListener("pageshow", onShow)
  }, [])

  return (
    <Button variant="luminous" size="xl" asChild>
      <a
        href={href}
        aria-busy={pending || undefined}
        onClick={(event) => {
          const modified =
            event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey
          if (modified) return
          // A second press while the first is on its way would only restart it.
          if (pending) {
            event.preventDefault()
            return
          }
          setPending(true)
        }}
      >
        {pending ? (
          <LoaderCircleIcon aria-hidden className="animate-spin" />
        ) : (
          <PlayIcon aria-hidden />
        )}
        {pending ? pendingLabel : label}
      </a>
    </Button>
  )
}
