"use client"

import * as React from "react"

/*
 * Deferring what nobody needs at first paint. A phone on a slow network
 * spends its first seconds hydrating the page; anything decorative or
 * below the fold that also starts then (a canvas sky six screens down, a
 * chat launcher) lengthens the stretch where a tap does nothing — the
 * "total blocking time" Lighthouse measures. These two wrappers move that
 * work out of the way without changing what the visitor ends up seeing.
 */

const onIdle = (callback: () => void, timeout: number) => {
  if (typeof window.requestIdleCallback === "function") {
    const id = window.requestIdleCallback(callback, { timeout })
    return () => window.cancelIdleCallback(id)
  }
  const id = window.setTimeout(callback, Math.min(timeout, 400))
  return () => window.clearTimeout(id)
}

/** Mounts its children once the browser has a quiet moment after load. */
export function WhenIdle({ children, timeout = 2500 }: { children: React.ReactNode; timeout?: number }) {
  const [ready, setReady] = React.useState(false)
  React.useEffect(() => onIdle(() => setReady(true), timeout), [timeout])
  return ready ? <>{children}</> : null
}

/**
 * Mounts its children when the visitor scrolls within `margin` of them, and
 * keeps them mounted after that. The placeholder takes the same box (via
 * className), so the layout never moves.
 */
export function WhenNear({
  children,
  className,
  margin = "150% 0px",
}: {
  children: React.ReactNode
  className?: string
  margin?: string
}) {
  const ref = React.useRef<HTMLDivElement>(null)
  const [near, setNear] = React.useState(false)

  React.useEffect(() => {
    const node = ref.current
    if (!node || near) return
    if (typeof IntersectionObserver === "undefined") {
      return onIdle(() => setNear(true), 2000)
    }
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          setNear(true)
          observer.disconnect()
        }
      },
      { rootMargin: margin }
    )
    observer.observe(node)
    return () => observer.disconnect()
  }, [margin, near])

  return (
    <div ref={ref} className={className}>
      {near ? children : null}
    </div>
  )
}
