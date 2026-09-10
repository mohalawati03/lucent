"use client"

import * as React from "react"

/**
 * Stops decorative animation that nobody is looking at.
 *
 * A CSS animation keeps ticking whether or not its element is on screen, and
 * this site leans on ambient ones — a footer sky of comets and star layers, a
 * band of drifting glyphs, a marquee. On a page this long most of them are
 * off screen most of the time, and they were still costing every frame: with
 * all animation disabled the home page scrolled at 80fps against 54 with it
 * on.
 *
 * So anything marked data-idle-offscreen gets an `is-idle` class whenever it
 * leaves the viewport, and the stylesheet pauses the animations inside it.
 * Pausing is not stopping — the moment the element comes back the animation
 * resumes exactly where it was, so nothing restarts or jumps.
 *
 * One observer for the whole document, mounted once in the layout. rootMargin
 * is generous on purpose: an animation resumes well before its element is
 * visible, so a fast scroll never catches a frozen sky.
 */
export function IdleOffscreen() {
  React.useEffect(() => {
    const targets = document.querySelectorAll<HTMLElement>("[data-idle-offscreen]")
    if (!targets.length || typeof IntersectionObserver === "undefined") return

    /* RESUME is urgent, PAUSE is not. Toggling a class on a big animated
       subtree forces a style recalc of that whole subtree, and doing the
       pause-side toggles synchronously inside IO callbacks put those
       recalcs right onto the first-scroll frames (measured 50-70ms spikes
       at 4x throttle - the founder's "lag on first scroll"). Resuming
       still happens immediately, well before the element is visible; the
       pause waits for an idle moment, and is cancelled if the element
       comes straight back. */
    const idler: typeof requestIdleCallback =
      typeof requestIdleCallback === "function"
        ? requestIdleCallback
        : ((cb) => window.setTimeout(cb, 250)) as typeof requestIdleCallback
    const cancelIdler =
      typeof cancelIdleCallback === "function" ? cancelIdleCallback : clearTimeout
    const pending = new Map<Element, number>()

    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          const el = entry.target
          const queued = pending.get(el)
          if (queued !== undefined) {
            cancelIdler(queued)
            pending.delete(el)
          }
          if (entry.isIntersecting) {
            el.classList.remove("is-idle")
          } else {
            pending.set(
              el,
              idler(() => {
                pending.delete(el)
                el.classList.add("is-idle")
              })
            )
          }
        }
      },
      { rootMargin: "400px 0px" }
    )

    targets.forEach((target) => observer.observe(target))
    return () => {
      observer.disconnect()
      pending.forEach((id) => cancelIdler(id))
    }
  }, [])

  return null
}
