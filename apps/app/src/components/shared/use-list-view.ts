"use client"

import * as React from "react"

/**
 * The per-list table ⇄ cards preference (§12, phase 3). Stored in
 * localStorage under a per-list key so each list remembers its own view, and
 * kept in a tiny external store so the toolbar's switcher and the panes it
 * drives — siblings in a server-rendered page, not parent and child — read the
 * same value without a provider wrapping the page.
 *
 * SSR-safe by construction: the server snapshot is always "table", so the
 * first paint matches the HTML the server sent; useSyncExternalStore then
 * re-renders once with the stored preference after hydration. A browser
 * without storage (private mode) simply stays on "table".
 */
export type ListViewMode = "table" | "cards"

const storageKey = (key: string) => `lucent:list-view:${key}`

const listeners = new Set<() => void>()

const subscribe = (cb: () => void) => {
  listeners.add(cb)
  return () => {
    listeners.delete(cb)
  }
}

const read = (key: string): ListViewMode => {
  if (typeof window === "undefined") return "table"
  try {
    return window.localStorage.getItem(storageKey(key)) === "cards"
      ? "cards"
      : "table"
  } catch {
    return "table"
  }
}

export const useListView = (
  key: string
): [ListViewMode, (mode: ListViewMode) => void] => {
  const mode = React.useSyncExternalStore(
    subscribe,
    () => read(key),
    (): ListViewMode => "table"
  )

  const set = React.useCallback(
    (next: ListViewMode) => {
      try {
        window.localStorage.setItem(storageKey(key), next)
      } catch {
        // No storage is no reason to refuse the switch this session.
      }
      for (const cb of listeners) cb()
    },
    [key]
  )

  return [mode, set]
}
