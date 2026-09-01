"use server"

import { revalidatePath } from "next/cache"

import { getOrgContext } from "@/lib/org"
import { hasProductRole, requireProductRole } from "@/lib/auth"
import { omrToBaisa } from "@/lib/format"
import { createServerSupabase } from "@/lib/supabase/server"

import {
  createSchema,
  workflowSchema,
  type CreateFieldErrors,
  type MaintenanceStatus,
  type WorkflowFieldErrors,
} from "./schema"

export type CreateState = {
  ok: boolean
  id?: string
  message?: "invalid" | "readOnly" | "server"
  fieldErrors?: CreateFieldErrors
}

export type WorkflowState = {
  ok: boolean
  message?: "invalid" | "readOnly" | "server"
  fieldErrors?: WorkflowFieldErrors
}

const flattenCreate = (issues: readonly { path: PropertyKey[] }[]): CreateFieldErrors => {
  const out: CreateFieldErrors = {}
  for (const issue of issues) {
    const key = issue.path[0]
    if (typeof key === "string" && !(key in out)) out[key as keyof CreateFieldErrors] = "invalid"
  }
  return out
}

const flattenWorkflow = (issues: readonly { path: PropertyKey[] }[]): WorkflowFieldErrors => {
  const out: WorkflowFieldErrors = {}
  for (const issue of issues) {
    const key = issue.path[0]
    if (typeof key === "string" && !(key in out)) out[key as keyof WorkflowFieldErrors] = "invalid"
  }
  return out
}

const nowIso = () => new Date().toISOString()

// ── create ────────────────────────────────────────────────────────────────

export async function createMaintenanceRequest(
  _prev: CreateState,
  formData: FormData
): Promise<CreateState> {
  const user = await requireProductRole("property", "staff")
  const org = await getOrgContext()
  if (org?.isReadOnly) return { ok: false, message: "readOnly" }

  const parsed = createSchema.safeParse({
    unit_id: String(formData.get("unit_id") ?? ""),
    title: String(formData.get("title") ?? ""),
    description: String(formData.get("description") ?? ""),
    category: String(formData.get("category") ?? ""),
    priority: String(formData.get("priority") ?? "normal"),
  })
  if (!parsed.success) {
    return { ok: false, message: "invalid", fieldErrors: flattenCreate(parsed.error.issues) }
  }

  const supabase = await createServerSupabase()
  // The tenant, if any, is the unit's current lease tenant — resolved here, never
  // taken from the client. A vacant unit reports with tenant_id null.
  const { data: contract } = await supabase
    .from("contracts")
    .select("tenant_id")
    .eq("unit_id", parsed.data.unit_id)
    .in("status", ["active", "expiring"])
    .is("deleted_at", null)
    .order("start_date", { ascending: false })
    .limit(1)
    .maybeSingle()

  const { data, error } = await supabase
    .from("maintenance_requests")
    .insert({
      org_id: user.orgId,
      unit_id: parsed.data.unit_id,
      tenant_id: (contract?.tenant_id as string | undefined) ?? null,
      title: parsed.data.title,
      description: parsed.data.description,
      category: parsed.data.category,
      priority: parsed.data.priority,
    })
    .select("id")
    .single()

  if (error || !data) {
    console.error("[maintenance:create]", error?.message)
    return { ok: false, message: "server" }
  }

  revalidatePath("/maintenance")
  revalidatePath(`/units/${parsed.data.unit_id}`)
  return { ok: true, id: data.id as string }
}

// ── workflow update (assign, status, cost, billable, resolution) ────────────

/**
 * The lifecycle timestamps are derived from the target status rather than
 * trusted from the client: once a request leaves 'open' it carries an
 * assigned_at, a resolved/closed request carries a resolved_at, and only a
 * closed one carries a closed_at. Re-opening a request clears the later stamps,
 * so the three dates always agree with the status the row is actually in.
 */
const stampsFor = (
  status: MaintenanceStatus,
  current: { assigned_at: string | null; resolved_at: string | null; closed_at: string | null }
) => {
  const iso = nowIso()
  return {
    assigned_at: status === "open" ? null : current.assigned_at ?? iso,
    resolved_at:
      status === "resolved" || status === "closed" ? current.resolved_at ?? iso : null,
    closed_at: status === "closed" ? current.closed_at ?? iso : null,
  }
}

export async function updateWorkflow(
  id: string,
  _prev: WorkflowState,
  formData: FormData
): Promise<WorkflowState> {
  await requireProductRole("property", "staff")
  const org = await getOrgContext()
  if (org?.isReadOnly) return { ok: false, message: "readOnly" }

  const parsed = workflowSchema.safeParse({
    status: String(formData.get("status") ?? "open"),
    vendor_name: String(formData.get("vendor_name") ?? ""),
    vendor_phone: String(formData.get("vendor_phone") ?? ""),
    assigned_to: String(formData.get("assigned_to") ?? ""),
    billable_to: String(formData.get("billable_to") ?? "owner"),
    cost_omr: String(formData.get("cost_omr") ?? ""),
    resolution_note: String(formData.get("resolution_note") ?? ""),
  })
  if (!parsed.success) {
    return { ok: false, message: "invalid", fieldErrors: flattenWorkflow(parsed.error.issues) }
  }

  const costBaisa = omrToBaisa(parsed.data.cost_omr)
  if (costBaisa == null) {
    return { ok: false, message: "invalid", fieldErrors: { cost_omr: "invalid" } }
  }

  const supabase = await createServerSupabase()
  // The lifecycle stamps already set are read from the internal view, which is
  // staff-gated and carries them; the base table's client grant does not.
  const { data: current } = await supabase
    .from("maintenance_requests")
    .select("unit_id, assigned_at, resolved_at, closed_at")
    .eq("id", id)
    .is("deleted_at", null)
    .maybeSingle()

  const stamps = stampsFor(parsed.data.status, {
    assigned_at: (current?.assigned_at as string | null) ?? null,
    resolved_at: (current?.resolved_at as string | null) ?? null,
    closed_at: (current?.closed_at as string | null) ?? null,
  })

  const { error } = await supabase
    .from("maintenance_requests")
    .update({
      status: parsed.data.status,
      vendor_name: parsed.data.vendor_name,
      vendor_phone: parsed.data.vendor_phone,
      assigned_to: parsed.data.assigned_to,
      billable_to: parsed.data.billable_to,
      cost_baisa: costBaisa,
      resolution_note: parsed.data.resolution_note,
      ...stamps,
    })
    .eq("id", id)
    .is("deleted_at", null)

  if (error) {
    console.error("[maintenance:workflow]", error.message)
    return { ok: false, message: "server" }
  }

  revalidatePath("/maintenance")
  revalidatePath(`/maintenance/${id}`)
  if (current?.unit_id) revalidatePath(`/units/${current.unit_id}`)
  return { ok: true }
}

// ── billable → owner expense (§8.8 "feeds into expenses and owner statements") ─

/**
 * A maintenance cost billed to the owner becomes a building expense so it reaches
 * the owner statement share-adjusted (owner_portal_expenses projects every
 * non-deleted expense at the owner's share). Creating an expense is a MANAGER
 * write (expenses_manager_insert, §2 keeps expenses off the staff role entirely),
 * so this action is manager-gated even though staff price and flag the request.
 *
 * Idempotent: the maintenance request id is stamped into the expense notes
 * (`[maint:<id>]`, a column the owner portal view never projects), and a second
 * post finds the existing row and does nothing rather than double-charging the
 * landlord. The link is explicit and visible on the request, never silently
 * dropped.
 */
export type PostExpenseState = {
  ok: boolean
  message?: "notBillable" | "noCost" | "already" | "readOnly" | "server"
  expenseId?: string
}

const MAINT_MARKER = (id: string) => `[maint:${id}]`

export async function postToOwnerExpense(id: string): Promise<PostExpenseState> {
  const user = await requireProductRole("property", "manager")
  const org = await getOrgContext()
  if (org?.isReadOnly) return { ok: false, message: "readOnly" }

  const supabase = await createServerSupabase()

  const [{ data: base }, { data: internal }] = await Promise.all([
    supabase
      .from("maintenance_requests")
      .select("id, unit_id, title, units!inner(building_id)")
      .eq("id", id)
      .is("deleted_at", null)
      .maybeSingle(),
    supabase
      .from("maintenance_requests_internal")
      .select("cost_baisa, billable_to, vendor_name, resolution_note")
      .eq("id", id)
      .maybeSingle(),
  ])

  if (!base || !internal) return { ok: false, message: "server" }
  if (internal.billable_to !== "owner") return { ok: false, message: "notBillable" }
  const costBaisa = Number(internal.cost_baisa ?? 0)
  if (!(costBaisa > 0)) return { ok: false, message: "noCost" }

  // A to-one embed can be typed as an array by supabase-js; read the first row
  // either way.
  const unitRel = base.units as unknown as
    | { building_id: string }
    | { building_id: string }[]
    | null
  const buildingId = Array.isArray(unitRel) ? unitRel[0]?.building_id : unitRel?.building_id
  if (!buildingId) return { ok: false, message: "server" }

  const marker = MAINT_MARKER(id)
  const { data: existing } = await supabase
    .from("expenses")
    .select("id")
    .eq("building_id", buildingId)
    .eq("category", "maintenance")
    .ilike("notes", `%${marker}%`)
    .is("deleted_at", null)
    .limit(1)
    .maybeSingle()

  if (existing) return { ok: false, message: "already", expenseId: existing.id as string }

  const note = internal.resolution_note
    ? `${marker} ${base.title} — ${internal.resolution_note}`
    : `${marker} ${base.title}`

  const { data, error } = await supabase
    .from("expenses")
    .insert({
      org_id: user.orgId,
      building_id: buildingId,
      unit_id: base.unit_id,
      category: "maintenance",
      amount_baisa: costBaisa,
      billable_to_owner: true,
      vendor: (internal.vendor_name as string | null) ?? null,
      notes: note,
    })
    .select("id")
    .single()

  if (error || !data) {
    console.error("[maintenance:postExpense]", error?.message)
    return { ok: false, message: "server" }
  }

  revalidatePath(`/maintenance/${id}`)
  revalidatePath("/expenses")
  return { ok: true, expenseId: data.id as string }
}

/** Whether a linked owner-expense already exists for this request. Manager-only
 *  (expenses are a manager surface); staff callers get null and see no link. */
export async function findLinkedExpense(
  id: string,
  buildingId: string
): Promise<string | null> {
  const user = await requireProductRole("property", "staff")
  if (!hasProductRole(user, "property", "manager")) return null

  const supabase = await createServerSupabase()
  const { data } = await supabase
    .from("expenses")
    .select("id")
    .eq("building_id", buildingId)
    .eq("category", "maintenance")
    .ilike("notes", `%${MAINT_MARKER(id)}%`)
    .is("deleted_at", null)
    .limit(1)
    .maybeSingle()
  return (data?.id as string | undefined) ?? null
}

// ── soft delete + restore (manager+, for the Undo toast) ────────────────────

export async function softDeleteMaintenance(id: string): Promise<{ ok: boolean }> {
  const user = await requireProductRole("property", "manager")
  const org = await getOrgContext()
  if (org?.isReadOnly) return { ok: false }

  const supabase = await createServerSupabase()
  const { error } = await supabase
    .from("maintenance_requests")
    .update({ deleted_at: nowIso(), deleted_by: user.id })
    .eq("id", id)

  if (error) {
    console.error("[maintenance:delete]", error.message)
    return { ok: false }
  }
  revalidatePath("/maintenance")
  return { ok: true }
}

export async function restoreMaintenance(id: string): Promise<{ ok: boolean }> {
  await requireProductRole("property", "manager")
  const org = await getOrgContext()
  if (org?.isReadOnly) return { ok: false }

  const supabase = await createServerSupabase()
  const { error } = await supabase
    .from("maintenance_requests")
    .update({ deleted_at: null, deleted_by: null })
    .eq("id", id)

  if (error) {
    console.error("[maintenance:restore]", error.message)
    return { ok: false }
  }
  revalidatePath("/maintenance")
  return { ok: true }
}
