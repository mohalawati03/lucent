"use client"

import * as React from "react"

import { useReducedMotionSafe } from "@/lib/use-reduced-motion-safe"
import { cn } from "@/lib/utils"

const TYPE_MS = 75
const DELETE_MS = 42
const HOLD_MS = 2300
const GAP_MS = 380

/**
 * A calm typewriter: cycles through `words`, typing each in and deleting it
 * before the next. Server-renders the first word in full (hydration-safe,
 * LCP-safe); the loop starts only after mount. Under reduced motion the
 * first word simply stays. Works for Arabic — substrings of an Arabic word
 * re-shape correctly on every keystroke.
 */
export function TypeRotator({
  words,
  className,
}: {
  words: string[]
  className?: string
}) {
  const reduced = useReducedMotionSafe()
  const [display, setDisplay] = React.useState(words[0] ?? "")

  React.useEffect(() => {
    if (reduced || words.length < 2) return

    let index = 0
    let pos = words[0].length
    let deleting = true
    let timer: number

    const tick = () => {
      if (deleting) {
        pos -= 1
        setDisplay(words[index].slice(0, pos))
        if (pos === 0) {
          deleting = false
          index = (index + 1) % words.length
          timer = window.setTimeout(tick, GAP_MS)
        } else {
          timer = window.setTimeout(tick, DELETE_MS)
        }
      } else {
        pos += 1
        setDisplay(words[index].slice(0, pos))
        if (pos === words[index].length) {
          deleting = true
          timer = window.setTimeout(tick, HOLD_MS)
        } else {
          timer = window.setTimeout(tick, TYPE_MS)
        }
      }
    }

    timer = window.setTimeout(tick, HOLD_MS)
    return () => window.clearTimeout(timer)
  }, [reduced, words])

  return (
    <span className={cn("whitespace-nowrap", className)}>
      {display}
      {reduced ? null : <span className="type-caret" aria-hidden="true" />}
    </span>
  )
}
