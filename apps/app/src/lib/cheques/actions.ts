"use server"

import { revalidatePath } from "next/cache"

import { getOrgContext } from "@/lib/org"
import { requireProductRole } from "@/lib/auth"
import { omrToBaisa } from "@/lib/format"
import { createServerSupabase } from "@/lib/supabase/server"

import {
  bounceOnlySchema,
  replacementSchema,
  type BounceFormState,
  type BulkResult,
  type ChequeStatus,
  type ReplaceFieldErrors,
  type RestoreItem,
  type TransitionRow,
} from "./schema"

/**
 * Step 4 cheque actions (§8.2). Every one is manager+ (the cheque surface is a
 * manager surface after 0011: staff hold no SELECT), refuses a read-only org
 * before touching the database (§11), and runs under the caller's own session so
 * RLS and the per-row audit trigger (0006) apply exactly as 0006 wrote them —
 * the service role is never used. The heavy lifting is two RPCs added in 0012,
 * public.transition_cheques and public.replace_cheque, each a single atomic round
 * trip, mirroring the insert_contract_schedule pattern step 3 established.
 */

/** §13: bulk operations are capped per request so one office cannot starve the pool. */
const MAX_BULK = 500
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

const sanitizeIds = (ids: readonly string[]): string[] => {
  const seen = new Set<string>()
  for (const raw of ids) {
    const id = String(raw ?? "").trim().toLowerCase()
    if (UUID.test(id)) seen.add(id)
    if (seen.size >= MAX_BULK) break
  }
  return [...seen]
}

const isDuplicate = (message: string): boolean =>
  /duplicate key|already exists|23505/i.test(message)

/**
 * A check_violation from the RPC (the cheque was not in a replaceable state) or a
 * row-level-security WITH CHECK failure (42501, e.g. its contract was
 * soft-deleted) both mean the same thing to the office: this cheque cannot be
 * replaced right now.
 */
const isNotEligible = (message: string): boolean =>
  /cannot be replaced|not available to replace|check_violation|23514|42501|row-level security/i.test(
    message
  )

/**
 * The shared body behind every status action, bulk or single. It hands the ids
 * to public.transition_cheques, which moves each one whose current status is in
 * `expected` to `to`, stamps the timestamp that state implies, and returns a row
 * per id saying whether it was updated, skipped (wrong state) or not_found. One
 * round trip, one transaction: 50 cheques deposit inside the §13 budget.
 */
const transition = async (
  ids: readonly string[],
  to: ChequeStatus,
  expected: ChequeStatus[] | null,
  reason: string | null = null
): Promise<BulkResult> => {
  await requireProductRole("property", "manager")
  const org = await getOrgContext()
  if (org?.isReadOnly) return { ok: false, message: "readOnly", rows: [] }

  const clean = sanitizeIds(ids)
  if (clean.length === 0) return { ok: true, rows: [] }

  const supabase = await createServerSupabase()
  const { data, error } = await supabase.rpc("transition_cheques", {
    p_ids: clean,
    p_to: to,
    p_expected: expected,
    p_reason: reason,
  })

  if (error) {
    console.error("[cheques:transition]", to, error.message)
    return { ok: false, message: "server", rows: [] }
  }

  revalidatePath("/cheques")
  return { ok: true, rows: (data ?? []) as TransitionRow[] }
}

// ── bulk actions (§8.2, §8.16) ──────────────────────────────────────────────

/**
 * THE headline (§8.2): select N cheques and mark them all deposited in one
 * action. Only pending -> deposited; a cheque already deposited, cleared or in
 * any other state is reported as skipped rather than mangled, so the office sees
 * exactly what landed.
 */
export async function bulkDeposit(ids: string[]): Promise<BulkResult> {
  return transition(ids, "deposited", ["pending"])
}

/** Bulk cancel: a batch of still-pending cheques stopped at once (pending only). */
export async function bulkCancel(ids: string[]): Promise<BulkResult> {
  return transition(ids, "cancelled", ["pending"])
}

/** Bulk mark returned: cheques handed back before deposit or clearance. */
export async function bulkMarkReturned(ids: string[]): Promise<BulkResult> {
  return transition(ids, "returned", ["pending", "deposited"])
}

// ── single-cheque transitions (§8.16, each its own Undo toast) ───────────────

export async function markDeposited(id: string): Promise<BulkResult> {
  return transition([id], "deposited", ["pending"])
}

export async function markCleared(id: string): Promise<BulkResult> {
  return transition([id], "cleared", ["deposited"])
}

export async function markReturned(id: string): Promise<BulkResult> {
  return transition([id], "returned", ["pending", "deposited"])
}

export async function cancelCheque(id: string): Promise<BulkResult> {
  return transition([id], "cancelled", ["pending"])
}

/**
 * Record a bounce without a replacement in hand yet (§8.2): the cheque moves to
 * `bounced` with its reason and timestamp and sits in the follow-up queue until
 * the office receives the replacement cheque, at which point replaceCheque links
 * it. Kept separate from the combined flow because the replacement often arrives
 * later.
 */
export async function recordBounce(id: string, reason: string): Promise<BulkResult> {
  const parsed = bounceOnlySchema.safeParse({ reason })
  if (!parsed.success) return { ok: false, message: "server", rows: [] }
  return transition([id], "bounced", ["pending", "deposited"], parsed.data.reason)
}

/**
 * The Undo half of every status action (§8.16 "Undo, not confirm"). Each item
 * carries the status the cheque held before the action, and it is restored to
 * exactly that: a deposited cheque undone to pending has its deposited_at
 * cleared by the RPC, so the row reads as it did before. Grouped by target so
 * mixed batches restore in one round trip per distinct prior status. `expected`
 * is null: an Undo restores regardless of the current state.
 */
export async function restoreCheques(items: RestoreItem[]): Promise<{ ok: boolean }> {
  await requireProductRole("property", "manager")
  const org = await getOrgContext()
  if (org?.isReadOnly) return { ok: false }

  const byStatus = new Map<ChequeStatus, string[]>()
  for (const item of items) {
    const id = String(item.id ?? "").trim().toLowerCase()
    if (!UUID.test(id)) continue
    const list = byStatus.get(item.status) ?? []
    list.push(id)
    byStatus.set(item.status, list)
  }
  if (byStatus.size === 0) return { ok: true }

  const supabase = await createServerSupabase()
  for (const [status, ids] of byStatus) {
    const { error } = await supabase.rpc("transition_cheques", {
      p_ids: ids.slice(0, MAX_BULK),
      p_to: status,
      p_expected: null,
      p_reason: null,
    })
    if (error) {
      console.error("[cheques:restore]", status, error.message)
      return { ok: false }
    }
  }
  revalidatePath("/cheques")
  return { ok: true }
}

// ── bounce / replace flow (§8.2) ─────────────────────────────────────────────

/**
 * The bounce/replace flow, atomically (§8.2). One form, two modes carried in a
 * hidden `mode` field:
 *
 *  - "bounce_only": the cheque bounced and no replacement is in hand yet. Records
 *    the reason and moves it to `bounced`.
 *  - "replace": the office has the replacement cheque. public.replace_cheque
 *    inserts the office-supplied replacement (pending), flips the original to
 *    `replaced` while preserving its bounce evidence, links them through
 *    replaced_by_cheque_id, and repoints the rent charge — all in one
 *    transaction, so either the whole thing lands or none of it does. A cheque
 *    already `bounced` is replaced in this mode with reason left blank (its
 *    recorded reason stands); a still-open cheque is bounced AND replaced in the
 *    single act, so the reason is required.
 *
 * The whole chain of replacements survives: a cheque bounced twice is two
 * replace_cheque calls and the forward links spell out its full history.
 */
export async function submitBounce(
  originalId: string,
  _prev: BounceFormState,
  formData: FormData
): Promise<BounceFormState> {
  await requireProductRole("property", "manager")
  const org = await getOrgContext()
  if (org?.isReadOnly) return { ok: false, message: "readOnly" }

  const id = String(originalId ?? "").trim().toLowerCase()
  if (!UUID.test(id)) return { ok: false, message: "server" }

  const mode = String(formData.get("mode") ?? "bounce_only")

  if (mode === "bounce_only") {
    const result = await recordBounce(id, String(formData.get("reason") ?? ""))
    if (!result.ok) {
      return { ok: false, message: result.message === "readOnly" ? "readOnly" : "server" }
    }
    if (result.rows[0]?.outcome !== "updated") {
      return { ok: false, message: "notEligible" }
    }
    return { ok: true }
  }

  // mode === "replace"
  const parsed = replacementSchema.safeParse({
    cheque_number: formData.get("cheque_number"),
    due_date: formData.get("due_date"),
    amount_omr: formData.get("amount_omr"),
    bank_name: formData.get("bank_name") ?? "",
    account_name: formData.get("account_name") ?? "",
    reason: formData.get("reason") ?? "",
  })
  if (!parsed.success) {
    const fieldErrors: ReplaceFieldErrors = {}
    for (const issue of parsed.error.issues) {
      const key = issue.path[0]
      if (typeof key === "string" && !(key in fieldErrors)) {
        fieldErrors[key as keyof ReplaceFieldErrors] = issue.message
      }
    }
    return { ok: false, message: "invalid", fieldErrors }
  }

  const amountBaisa = omrToBaisa(parsed.data.amount_omr)
  if (amountBaisa == null || amountBaisa <= 0) {
    return { ok: false, message: "invalid", fieldErrors: { amount_omr: "invalid" } }
  }

  // A blank reason means "this cheque already carries its recorded reason" — the
  // RPC keeps the existing one. A reason typed here (bounce-and-replace in one
  // act) is stamped.
  const reason = parsed.data.reason.trim() === "" ? null : parsed.data.reason.trim()

  const supabase = await createServerSupabase()
  const { data, error } = await supabase.rpc("replace_cheque", {
    p_original_id: id,
    p_cheque_number: parsed.data.cheque_number,
    p_due_date: parsed.data.due_date,
    p_amount_baisa: amountBaisa,
    p_bank_name: parsed.data.bank_name || null,
    p_account_name: parsed.data.account_name || null,
    p_reason: reason,
  })

  if (error) {
    console.error("[cheques:replace]", error.message)
    if (isDuplicate(error.message)) {
      return { ok: false, message: "chequeExists", fieldErrors: { cheque_number: "exists" } }
    }
    if (isNotEligible(error.message)) return { ok: false, message: "notEligible" }
    return { ok: false, message: "server" }
  }

  revalidatePath("/cheques")
  return { ok: true, id: (data as string | null) ?? undefined }
}
