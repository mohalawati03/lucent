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

    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          entry.target.classList.toggle("is-idle", !entry.isIntersecting)
        }
      },
      { rootMargin: "400px 0px" }
    )

    targets.forEach((target) => observer.observe(target))
    return () => observer.disconnect()
  }, [])

  return null
}
