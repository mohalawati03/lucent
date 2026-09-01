import { resolveLocale } from "@/i18n/locale"
import { displayName } from "@/lib/format"
import { createServerSupabase } from "@/lib/supabase/server"

import {
  ScopeSelector,
  type ActiveScope,
  type SavedViewItem,
  type ScopeOption,
} from "./scope-selector"

/**
 * The server half of the scope selector: reads what the header offers UNDER
 * THE CALLER'S OWN SESSION, so RLS decides the lists — the buildings and
 * owners are exactly the rows the caller's existing pages already show them
 * (RLS honesty), and the saved views are the caller's own rows alone
 * (saved_views_self_select, 0034).
 *
 * Every read fails SOFT to an empty list. The one that matters: an
 * environment whose database does not carry 0034 yet answers the saved_views
 * read with an error, and the header must degrade to a working, non-persistent
 * selector — never to a crash. Rendered only for manager and owner roles
 * (the layout decides), matching the dashboard-filters precedent: staff
 * surfaces are unfiltered by design.
 */

type NamedRow = { id: string; name_en: string; name_ar: string | null }

type ViewRow = {
  id: string
  name: string | null
  scope_type: "all" | "building" | "owner" | "custom"
  building_id: string | null
  owner_id: string | null
  is_active: boolean
}

export const ScopeControl = async () => {
  const [locale, supabase] = await Promise.all([resolveLocale(), createServerSupabase()])

  const [buildingsRes, ownersRes, viewsRes] = await Promise.all([
    supabase
      .from("buildings")
      .select("id, name_en, name_ar")
      .is("deleted_at", null)
      .order("name_en"),
    supabase
      .from("owners")
      .select("id, name_en, name_ar")
      .is("deleted_at", null)
      .order("name_en"),
    supabase
      .from("saved_views")
      .select("id, name, scope_type, building_id, owner_id, is_active")
      .order("created_at"),
  ])

  const named = (rows: unknown): ScopeOption[] =>
    ((rows ?? []) as NamedRow[]).map((row) => ({
      id: row.id,
      name: displayName(row.name_en, row.name_ar, locale),
    }))

  const buildings = buildingsRes.error ? [] : named(buildingsRes.data)
  const owners = ownersRes.error ? [] : named(ownersRes.data)

  const rows = viewsRes.error ? [] : ((viewsRes.data ?? []) as ViewRow[])
  const views: SavedViewItem[] = rows
    /* SCOPE views only. `saved_views` also carries the LIST views a collection
       page saves (scope_type 'custom', the shape 0034 reserved for a filter
       bag) — "Vacant shops in Al Khuwair" belongs to the units list, not to the
       whole workspace, and the selector could only apply the building half of
       it. Nothing wrote 'custom' before the units filter bar, so this line
       changes nothing that exists today; it keeps the header honest now that
       something does. */
    .filter((row) => row.scope_type !== "custom")
    .filter((row): row is ViewRow & { name: string } => row.name !== null)
    .map((row) => ({
      id: row.id,
      name: row.name,
      scopeType: row.scope_type,
      buildingId: row.building_id,
      ownerId: row.owner_id,
    }))

  const activeRow = rows.find((row) => row.is_active)
  const initialScope: ActiveScope =
    activeRow === undefined
      ? { kind: "all" }
      : activeRow.name !== null
        ? { kind: "view", viewId: activeRow.id }
        : activeRow.scope_type === "building" && activeRow.building_id
          ? { kind: "building", buildingId: activeRow.building_id }
          : activeRow.scope_type === "owner" && activeRow.owner_id
            ? { kind: "owner", ownerId: activeRow.owner_id }
            : { kind: "all" }

  return (
    <ScopeSelector
      buildings={buildings}
      owners={owners}
      views={views}
      initialScope={initialScope}
    />
  )
}
