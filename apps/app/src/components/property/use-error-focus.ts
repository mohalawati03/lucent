"use client"

import { useEffect, useRef } from "react"

/**
 * After a failed server-validated submit, move focus to the first errored
 * field. Field ids equal their error-map keys throughout the forms (FormField /
 * TextField render <input id={name}>), so the first errored control in DOM
 * order receives focus — a keyboard or screen-reader user lands on the problem
 * instead of on <body>, and the page scrolls it into view for everyone else.
 *
 * Each server action returns a fresh fieldErrors object per submit, so object
 * identity is the "a new result arrived" signal; re-renders with the same
 * result never steal focus while the user is typing a correction.
 */
export const useErrorFocus = (
  fieldErrors: Record<string, unknown> | null | undefined
) => {
  const handled = useRef<Record<string, unknown> | null | undefined>(undefined)

  useEffect(() => {
    if (!fieldErrors || fieldErrors === handled.current) return
    handled.current = fieldErrors
    const keys = Object.keys(fieldErrors).filter((key) => fieldErrors[key])
    if (keys.length === 0) return
    // querySelector with a selector list returns the FIRST match in document
    // order, so the focus lands on the topmost errored field, not the first
    // key the server happened to emit.
    const selector = keys.map((key) => `#${CSS.escape(key)}`).join(", ")
    const el = document.querySelector<HTMLElement>(selector)
    el?.focus()
  }, [fieldErrors])
}
