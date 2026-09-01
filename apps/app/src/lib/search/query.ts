import type { SupabaseClient } from "@supabase/supabase-js"

import type { Locale } from "@/i18n/config"

/**
 * The query layer behind the Cmd/Ctrl+K palette (§8.11). One call to the
 * public.global_search RPC (0017), which is SECURITY INVOKER, so the caller's RLS
 * decides what comes back — cross-org isolation and the staff/cheque boundary
 * (0011) are enforced in the database, not here. This file only shapes the rows
 * into groups and turns each into the URL the palette navigates to.
 */

export const SEARCH_KINDS = [
  "tenant",
  "unit",
  "building",
  "owner",
  "contract",
  "cheque",
] as const

export type SearchKind = (typeof SEARCH_KINDS)[number]

export type SearchResult = {
  kind: SearchKind
  id: string
  label: string
  sublabel: string | null
  href: string
}

export type SearchGroup = {
  kind: SearchKind
  items: SearchResult[]
}

/** The shortest query the RPC will act on; below it the palette shows recents. */
export const MIN_QUERY_LENGTH = 2

/**
 * Group order for the whole palette. Tenants and units lead because the phone
 * call the office is answering is almost always "which tenant, which unit" — the
 * two-second lookup §8.11 is written around.
 */
const GROUP_ORDER: SearchKind[] = [
  "tenant",
  "unit",
  "building",
  "owner",
  "contract",
  "cheque",
]

/** Each kind's permanent, shareable detail page (§8.4.2 and the step-2/3 routes). */
export const hrefForResult = (kind: SearchKind, id: string): string => {
  switch (kind) {
    case "tenant":
      return `/tenants/${id}`
    case "unit":
      return `/units/${id}`
    case "building":
      return `/buildings/${id}`
    case "owner":
      return `/owners/${id}`
    case "contract":
      return `/contracts/${id}`
    case "cheque":
      return `/cheques/${id}`
  }
}

type Row = {
  kind: string
  id: string
  label: string | null
  sublabel: string | null
  rank: number
}

const isKind = (value: string): value is SearchKind =>
  (SEARCH_KINDS as readonly string[]).includes(value)

/**
 * Run a search as the caller. `supabase` must be the request-scoped client that
 * carries the caller's session (lib/supabase/server), so the INVOKER RPC runs
 * under their RLS. The RPC already caps and rank-orders each kind; we keep its
 * order within a group and only fix the order of the groups themselves.
 */
export const runGlobalSearch = async (
  supabase: SupabaseClient,
  rawQuery: string,
  locale: Locale,
  limitPerKind = 6
): Promise<SearchGroup[]> => {
  const query = rawQuery.trim()
  if (query.length < MIN_QUERY_LENGTH) return []

  const { data, error } = await supabase.rpc("global_search", {
    p_query: query,
    p_locale: locale,
    p_limit: limitPerKind,
  })

  if (error) {
    // A search that errors is a search that found nothing, from the caller's
    // point of view: the palette stays usable and the failure is logged server
    // side rather than thrown into the office's face mid-phone-call.
    console.error("[search] global_search failed:", error.message)
    return []
  }

  const byKind = new Map<SearchKind, SearchResult[]>()
  for (const row of (data ?? []) as Row[]) {
    if (!isKind(row.kind)) continue
    const label = (row.label ?? "").trim()
    if (!label) continue
    const list = byKind.get(row.kind) ?? []
    list.push({
      kind: row.kind,
      id: row.id,
      label,
      sublabel: row.sublabel?.trim() || null,
      href: hrefForResult(row.kind, row.id),
    })
    byKind.set(row.kind, list)
  }

  return GROUP_ORDER.flatMap((kind) => {
    const items = byKind.get(kind)
    return items && items.length > 0 ? [{ kind, items }] : []
  })
}
