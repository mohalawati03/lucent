import type { SearchResult } from "./query"

/**
 * "Recently viewed" for the search palette (§8.16): the tenants and units the
 * office returns to are shown before anything is typed. A small client store is
 * enough — this is a convenience, not a record — and localStorage is already
 * per-origin, which on a workspace means per-organisation (each office is its own
 * subdomain), so one client's recents never appear in another's palette.
 */

const KEY = "lucent.search.recent"
const CAP = 6

const isBrowser = (): boolean => typeof window !== "undefined"

const isResult = (value: unknown): value is SearchResult => {
  if (!value || typeof value !== "object") return false
  const r = value as Record<string, unknown>
  return (
    typeof r.kind === "string" &&
    typeof r.id === "string" &&
    typeof r.label === "string" &&
    typeof r.href === "string"
  )
}

export const readRecent = (): SearchResult[] => {
  if (!isBrowser()) return []
  try {
    const parsed = JSON.parse(window.localStorage.getItem(KEY) ?? "[]")
    return Array.isArray(parsed) ? parsed.filter(isResult).slice(0, CAP) : []
  } catch {
    return []
  }
}

/** Record a navigation, most-recent first, de-duplicated by kind+id, capped. */
export const pushRecent = (item: SearchResult): void => {
  if (!isBrowser()) return
  try {
    const next = [
      item,
      ...readRecent().filter((r) => !(r.kind === item.kind && r.id === item.id)),
    ].slice(0, CAP)
    window.localStorage.setItem(KEY, JSON.stringify(next))
  } catch {
    // A full or disabled localStorage costs the office nothing here: search still
    // works, it just does not remember. Never let it break the navigation.
  }
}
