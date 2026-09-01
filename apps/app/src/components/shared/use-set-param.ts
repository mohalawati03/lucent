"use client"

import { useEffect, useRef } from "react"
import { usePathname, useRouter, useSearchParams } from "next/navigation"

/**
 * The one query-string writer behind every filter bar (§13 server-side
 * filtering: a change only rewrites the URL and the page re-fetches).
 *
 * Why this exists: router.replace commits the URL only after the RSC round
 * trip. Two quick changes — Building, then Status within a second — would each
 * build their URL from a snapshot that predates the other (useSearchParams()
 * and window.location are both still on the old URL while the first replace is
 * in flight), so the second change silently dropped the first. The hook keeps
 * the last query string IT produced and builds the next change on top of that,
 * so rapid changes accumulate instead of overwriting each other.
 *
 * The pending string is released once the committed URL catches up with it
 * (the effect below), and abandoned outright on back/forward, so an external
 * navigation can never be overwritten by a stale filter set.
 */
export const useSetParam = (drop: string[] = []) => {
  const router = useRouter()
  const pathname = usePathname()
  const params = useSearchParams()
  /** The query string of the last replace this hook issued, until it commits. */
  const pending = useRef<string | null>(null)

  useEffect(() => {
    // Our own replace has committed: the URL is the truth again.
    if (pending.current !== null && params.toString() === pending.current) {
      pending.current = null
    }
  }, [params])

  useEffect(() => {
    // Back/forward is the reader taking over; a pending filter write must not
    // resurrect on the next change.
    const reset = () => {
      pending.current = null
    }
    window.addEventListener("popstate", reset)
    return () => window.removeEventListener("popstate", reset)
  }, [])

  /**
   * Write several keys in ONE navigation. A date-range chip sets `from` and
   * `to` together; doing that as two setParam calls would work (the pending
   * ref makes them accumulate) but would fire two RSC round trips for one
   * user action. An empty value deletes its key, exactly as setParam does.
   */
  const setParams = (entries: Record<string, string>) => {
    const next = new URLSearchParams(pending.current ?? window.location.search)
    for (const [key, value] of Object.entries(entries)) {
      if (value) next.set(key, value)
      else next.delete(key)
    }
    // A filter change resets whatever rides along with the old result set
    // (keyset cursor, alert chip): the caller names those keys once.
    for (const k of drop) next.delete(k)
    pending.current = next.toString()
    router.replace(pending.current ? `${pathname}?${pending.current}` : pathname)
  }

  const setParam = (key: string, value: string) => setParams({ [key]: value })

  /** The "clear filters" action: back to the bare pathname, pending included. */
  const clearParams = () => {
    pending.current = ""
    router.replace(pathname)
  }

  return { setParam, setParams, clearParams }
}
