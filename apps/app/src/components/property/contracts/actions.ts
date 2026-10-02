"use server"

import { revalidatePath } from "next/cache"

import { getOrgContext } from "@/lib/org"
import { requireProductRole } from "@/lib/auth"
import { omrToBaisa } from "@/lib/format"
import { createServerSupabase } from "@/lib/supabase/server"
import {
  commitSchedule,
  generateShortTermSchedule,
  isShortTermFrequency,
  rentStartDate,
  type ScheduleInput,
  type ShortTermSchedule,
} from "@/lib/contracts"

import {
  contractSchema,
  terminateSchema,
  type ContractFieldErrors,
  type PaymentFrequency,
  type TerminateFieldErrors,
} from "./schema"

export type ContractFormState = {
  ok: boolean
  id?: string
  message?: "invalid" | "readOnly" | "server" | "chequeExists"
  fieldErrors?: ContractFieldErrors
}

export type TerminateFormState = {
  ok: boolean
  message?: "invalid" | "readOnly" | "server"
  fieldErrors?: TerminateFieldErrors
}

type Supabase = Awaited<ReturnType<typeof createServerSupabase>>

const flatten = <T extends Record<string, string>>(
  issues: readonly { path: PropertyKey[]; message?: string }[]
): T => {
  const out = {} as T
  for (const issue of issues) {
    const key = issue.path[0]
    if (typeof key === "string" && !(key in out)) {
      out[key as keyof T] = (issue.message ?? "invalid") as T[keyof T]
    }
  }
  return out
}

const readForm = (fd: FormData) => ({
  unit_id: String(fd.get("unit_id") ?? ""),
  tenant_id: String(fd.get("tenant_id") ?? ""),
  start_date: String(fd.get("start_date") ?? ""),
  end_date: String(fd.get("end_date") ?? ""),
  rent_omr: String(fd.get("rent_omr") ?? ""),
  payment_frequency: String(fd.get("payment_frequency") ?? "monthly"),
  term_count: String(fd.get("term_count") ?? ""),
  term_start_time: String(fd.get("term_start_time") ?? ""),
  deposit_omr: String(fd.get("deposit_omr") ?? ""),
  municipality_attested: String(fd.get("municipality_attested") ?? ""),
  attestation_number: String(fd.get("attestation_number") ?? ""),
  attested_at: String(fd.get("attested_at") ?? ""),
  pay_by_cheque: String(fd.get("pay_by_cheque") ?? ""),
  bank_name: String(fd.get("bank_name") ?? ""),
  account_name: String(fd.get("account_name") ?? ""),
  first_cheque_number: String(fd.get("first_cheque_number") ?? ""),
  licence_number: String(fd.get("licence_number") ?? ""),
  licence_expiry_date: String(fd.get("licence_expiry_date") ?? ""),
  permitted_activity: String(fd.get("permitted_activity") ?? ""),
  signage_rights: String(fd.get("signage_rights") ?? ""),
  fit_out_until: String(fd.get("fit_out_until") ?? ""),
  notes: String(fd.get("notes") ?? ""),
})

/** A commercial lease's own terms (0056), as the contract row stores them. A
 *  short stay is never a shop lease, so it carries none. */
const commercialTerms = (data: Parsed, shortTerm: boolean) => ({
  licence_number: shortTerm ? null : (data.licence_number ?? null),
  licence_expiry_date: shortTerm ? null : (data.licence_expiry_date ?? null),
  permitted_activity: shortTerm ? null : (data.permitted_activity ?? null),
  signage_rights: shortTerm ? null : (data.signage_rights ?? null),
  fit_out_until: shortTerm ? null : (data.fit_out_until ?? null),
})

/**
 * A new contract's opening status. The transition routine (0010) moves it on
 * over time, but stamping the right state now means a contract that ends within
 * 60 days reads "expiring" the moment it is created (§8.3).
 */
const openingStatus = (endDate: string): "active" | "expiring" => {
  const in60 = new Date()
  in60.setDate(in60.getDate() + 60)
  return endDate <= in60.toISOString().slice(0, 10) ? "expiring" : "active"
}

/** A duplicate cheque number is the only unique index a schedule can trip. */
const isDuplicate = (message: string): boolean =>
  /duplicate key|already exists|23505/i.test(message)

type Parsed = ReturnType<typeof contractSchema.parse>

const toScheduleInput = (data: Parsed, rentBaisa: number): ScheduleInput =>
  isShortTermFrequency(data.payment_frequency)
    ? {
        kind: "short_term",
        startDate: data.start_date,
        rateBaisa: rentBaisa,
        frequency: data.payment_frequency,
        count: Number(data.term_count),
        startTime: data.term_start_time || null,
      }
    : {
        kind: "recurring",
        // A rent-free fit-out moves the first charge to the day after it ends.
        startDate: rentStartDate(data.start_date, data.fit_out_until),
        endDate: data.end_date,
        rentBaisa,
        paymentFrequency: data.payment_frequency,
        chequePlan: data.pay_by_cheque
          ? {
              bankName: data.bank_name ?? null,
              accountName: data.account_name ?? null,
              firstChequeNumber: data.first_cheque_number ?? "",
            }
          : null,
      }

/**
 * A short-stay let derives its stored term from the pure engine: the checkout
 * day for end_date and, for hourly, the check-in/check-out times. Returns null
 * for recurring terms (whose end_date the office typed) and throws the engine's
 * RangeError on impossible input, which the schema has already refused.
 */
const shortTermOf = (data: Parsed, rentBaisa: number): ShortTermSchedule | null =>
  isShortTermFrequency(data.payment_frequency)
    ? generateShortTermSchedule({
        startDate: data.start_date,
        rateBaisa: rentBaisa,
        frequency: data.payment_frequency,
        count: Number(data.term_count),
        startTime: data.term_start_time || null,
      })
    : null

const softDeleteOnFailure = async (
  supabase: Supabase,
  contractId: string,
  userId: string
) => {
  await supabase
    .from("contracts")
    .update({ deleted_at: new Date().toISOString(), deleted_by: userId })
    .eq("id", contractId)
}

/**
 * Create a contract and generate its full schedule (§8.3). The contract row is
 * inserted first (contract_number assigned by trigger, §14 rule 10; balance
 * maintained by trigger), then the ledger is written for it. Staff may create
 * (§2). The inserts record themselves in the audit log via the table triggers
 * (0006). On a schedule failure the contract is soft-deleted so the office is
 * never left with a half-generated contract (§7).
 */
export async function createContract(
  _prev: ContractFormState,
  formData: FormData
): Promise<ContractFormState> {
  const user = await requireProductRole("property", "staff")
  const org = await getOrgContext()
  if (org?.isReadOnly) return { ok: false, message: "readOnly" }

  const parsed = contractSchema.safeParse(readForm(formData))
  if (!parsed.success) {
    return {
      ok: false,
      message: "invalid",
      fieldErrors: flatten<ContractFieldErrors>(parsed.error.issues),
    }
  }

  const rentBaisa = omrToBaisa(parsed.data.rent_omr)
  const depositBaisa = omrToBaisa(parsed.data.deposit_omr) ?? 0
  if (rentBaisa == null) {
    return { ok: false, message: "invalid", fieldErrors: { rent_omr: "invalid" } }
  }

  // A short-stay let derives its checkout day and times from the pure engine;
  // the engine throws only on input the schema already refused.
  let shortTerm: ShortTermSchedule | null
  try {
    shortTerm = shortTermOf(parsed.data, rentBaisa)
  } catch {
    return { ok: false, message: "invalid", fieldErrors: { term_count: "invalid" } }
  }

  const supabase = await createServerSupabase()
  const { data: created, error } = await supabase
    .from("contracts")
    .insert({
      org_id: user.orgId,
      unit_id: parsed.data.unit_id,
      tenant_id: parsed.data.tenant_id,
      start_date: parsed.data.start_date,
      end_date: shortTerm ? shortTerm.endDate : parsed.data.end_date,
      rent_baisa: rentBaisa,
      payment_frequency: parsed.data.payment_frequency,
      term_count: shortTerm ? Number(parsed.data.term_count) : null,
      term_start_time: shortTerm?.startTime ?? null,
      term_end_time: shortTerm?.endTime ?? null,
      deposit_baisa: depositBaisa,
      municipality_attested: parsed.data.municipality_attested,
      attestation_number: parsed.data.attestation_number,
      attested_at: parsed.data.attested_at,
      // A short let is simply active for its stay; "expiring" is the renewal
      // warning for recurring leases and would be noise on a 5-day booking.
      status: shortTerm ? "active" : openingStatus(parsed.data.end_date),
      ...commercialTerms(parsed.data, shortTerm != null),
      notes: parsed.data.notes,
    })
    .select("id")
    .single()

  if (error || !created) {
    console.error("[contracts:create]", error?.message)
    return { ok: false, message: "server" }
  }

  const contractId = created.id as string
  try {
    await commitSchedule(supabase, {
      orgId: user.orgId,
      contractId,
      input: toScheduleInput(parsed.data, rentBaisa),
    })
  } catch (genError) {
    await softDeleteOnFailure(supabase, contractId, user.id)
    const message = (genError as Error)?.message ?? ""
    console.error("[contracts:create:schedule]", message)
    if (isDuplicate(message)) {
      return { ok: false, message: "chequeExists", fieldErrors: { first_cheque_number: "exists" } }
    }
    return { ok: false, message: "server" }
  }

  await supabase
    .from("units")
    .update({ status: "occupied", vacant_since: null })
    .eq("id", parsed.data.unit_id)
    .is("deleted_at", null)

  revalidatePath("/contracts")
  revalidatePath(`/contracts/${contractId}`)
  revalidatePath("/units")
  revalidatePath(`/units/${parsed.data.unit_id}`)
  return { ok: true, id: contractId }
}

/**
 * Renew a contract (§8.3): the new contract copies the prior one, links back
 * through renewed_from_contract_id, and the prior contract is marked 'renewed'
 * so history is preserved rather than overwritten. A fresh schedule is generated
 * for the new term. Manager+ (§2). The new row and its schedule are created
 * first, so a failure leaves the prior contract untouched.
 */
export async function renewContract(
  priorId: string,
  _prev: ContractFormState,
  formData: FormData
): Promise<ContractFormState> {
  const user = await requireProductRole("property", "manager")
  const org = await getOrgContext()
  if (org?.isReadOnly) return { ok: false, message: "readOnly" }

  const parsed = contractSchema.safeParse(readForm(formData))
  if (!parsed.success) {
    return {
      ok: false,
      message: "invalid",
      fieldErrors: flatten<ContractFieldErrors>(parsed.error.issues),
    }
  }

  const rentBaisa = omrToBaisa(parsed.data.rent_omr)
  const depositBaisa = omrToBaisa(parsed.data.deposit_omr) ?? 0
  if (rentBaisa == null) {
    return { ok: false, message: "invalid", fieldErrors: { rent_omr: "invalid" } }
  }

  let shortTerm: ShortTermSchedule | null
  try {
    shortTerm = shortTermOf(parsed.data, rentBaisa)
  } catch {
    return { ok: false, message: "invalid", fieldErrors: { term_count: "invalid" } }
  }

  const supabase = await createServerSupabase()
  const { data: created, error } = await supabase
    .from("contracts")
    .insert({
      org_id: user.orgId,
      unit_id: parsed.data.unit_id,
      tenant_id: parsed.data.tenant_id,
      start_date: parsed.data.start_date,
      end_date: shortTerm ? shortTerm.endDate : parsed.data.end_date,
      rent_baisa: rentBaisa,
      payment_frequency: parsed.data.payment_frequency,
      term_count: shortTerm ? Number(parsed.data.term_count) : null,
      term_start_time: shortTerm?.startTime ?? null,
      term_end_time: shortTerm?.endTime ?? null,
      deposit_baisa: depositBaisa,
      municipality_attested: parsed.data.municipality_attested,
      attestation_number: parsed.data.attestation_number,
      attested_at: parsed.data.attested_at,
      status: shortTerm ? "active" : openingStatus(parsed.data.end_date),
      renewed_from_contract_id: priorId,
      ...commercialTerms(parsed.data, shortTerm != null),
      notes: parsed.data.notes,
    })
    .select("id")
    .single()

  if (error || !created) {
    console.error("[contracts:renew]", error?.message)
    return { ok: false, message: "server" }
  }

  const contractId = created.id as string
  try {
    await commitSchedule(supabase, {
      orgId: user.orgId,
      contractId,
      input: toScheduleInput(parsed.data, rentBaisa),
    })
  } catch (genError) {
    await softDeleteOnFailure(supabase, contractId, user.id)
    const message = (genError as Error)?.message ?? ""
    console.error("[contracts:renew:schedule]", message)
    if (isDuplicate(message)) {
      return { ok: false, message: "chequeExists", fieldErrors: { first_cheque_number: "exists" } }
    }
    return { ok: false, message: "server" }
  }

  await supabase
    .from("contracts")
    .update({ status: "renewed" })
    .eq("id", priorId)
    .is("deleted_at", null)

  await supabase
    .from("units")
    .update({ status: "occupied", vacant_since: null })
    .eq("id", parsed.data.unit_id)
    .is("deleted_at", null)

  revalidatePath("/contracts")
  revalidatePath(`/contracts/${contractId}`)
  revalidatePath(`/contracts/${priorId}`)
  revalidatePath("/units")
  revalidatePath(`/units/${parsed.data.unit_id}`)
  return { ok: true, id: contractId }
}

/**
 * Activate a draft (§8.3): a contract saved without a schedule gets its full
 * rent ledger generated and moves to active. A draft carries no cheque plan, so
 * only rent_charges are generated; cheques can be attached in the cheque module
 * (step 4). Guarded against double generation. Staff+ (completing a creation
 * they were allowed to start).
 */
export async function activateContract(id: string): Promise<{ ok: boolean }> {
  const user = await requireProductRole("property", "staff")
  const org = await getOrgContext()
  if (org?.isReadOnly) return { ok: false }

  const supabase = await createServerSupabase()
  const { data: contract } = await supabase
    .from("contracts")
    .select(
      "id, unit_id, start_date, end_date, rent_baisa, payment_frequency, term_count, term_start_time, status"
    )
    .eq("id", id)
    .is("deleted_at", null)
    .maybeSingle()

  if (!contract || contract.status !== "draft") return { ok: false }

  const { count } = await supabase
    .from("rent_charges")
    .select("id", { count: "exact", head: true })
    .eq("contract_id", id)
    .is("deleted_at", null)
  if ((count ?? 0) > 0) return { ok: false }

  const frequency = contract.payment_frequency as string
  try {
    await commitSchedule(supabase, {
      orgId: user.orgId,
      contractId: id,
      input: isShortTermFrequency(frequency)
        ? {
            kind: "short_term",
            startDate: contract.start_date as string,
            rateBaisa: Number(contract.rent_baisa),
            frequency,
            count: Number(contract.term_count),
            // time columns read back "HH:MM:SS"; the engine speaks "HH:MM".
            startTime: (contract.term_start_time as string | null)?.slice(0, 5) ?? null,
          }
        : {
            kind: "recurring",
            startDate: contract.start_date as string,
            endDate: contract.end_date as string,
            rentBaisa: Number(contract.rent_baisa),
            paymentFrequency: frequency as PaymentFrequency,
            chequePlan: null,
          },
    })
  } catch (genError) {
    console.error("[contracts:activate]", (genError as Error)?.message)
    return { ok: false }
  }

  await supabase
    .from("contracts")
    .update({
      status: isShortTermFrequency(frequency)
        ? "active"
        : openingStatus(contract.end_date as string),
    })
    .eq("id", id)
    .is("deleted_at", null)

  await supabase
    .from("units")
    .update({ status: "occupied", vacant_since: null })
    .eq("id", contract.unit_id as string)
    .is("deleted_at", null)

  revalidatePath("/contracts")
  revalidatePath(`/contracts/${id}`)
  revalidatePath(`/units/${contract.unit_id}`)
  return { ok: true }
}

/**
 * Terminate a contract (§8.3): record the reason and date, settle the deposit
 * with an explicit returned figure and date, and take the sensible course with
 * the rest of the schedule. Future unpaid rent (upcoming, due, overdue, dated
 * after the termination) is WAIVED, so the trigger-maintained balance drops to
 * only what was genuinely owed up to termination; a partially paid period is
 * left alone because money already changed hands. Any still pending cheque dated
 * after termination is cancelled, its bounced/deposited/cleared siblings left as
 * the record they are. The unit falls vacant. Manager+ only (§2).
 */
export async function terminateContract(
  id: string,
  _prev: TerminateFormState,
  formData: FormData
): Promise<TerminateFormState> {
  await requireProductRole("property", "manager")
  const org = await getOrgContext()
  if (org?.isReadOnly) return { ok: false, message: "readOnly" }

  const parsed = terminateSchema.safeParse({
    terminated_at: String(formData.get("terminated_at") ?? ""),
    termination_reason: String(formData.get("termination_reason") ?? ""),
    deposit_returned_omr: String(formData.get("deposit_returned_omr") ?? ""),
    deposit_returned_at: String(formData.get("deposit_returned_at") ?? ""),
  })
  if (!parsed.success) {
    return {
      ok: false,
      message: "invalid",
      fieldErrors: flatten<TerminateFieldErrors>(parsed.error.issues),
    }
  }

  const returnedBaisa = omrToBaisa(parsed.data.deposit_returned_omr) ?? 0
  const terminatedAt = parsed.data.terminated_at

  const supabase = await createServerSupabase()
  const { data: contract } = await supabase
    .from("contracts")
    .select("id, unit_id")
    .eq("id", id)
    .is("deleted_at", null)
    .maybeSingle()

  if (!contract) return { ok: false, message: "server" }

  const { error } = await supabase
    .from("contracts")
    .update({
      status: "terminated",
      terminated_at: `${terminatedAt}T00:00:00Z`,
      termination_reason: parsed.data.termination_reason,
      deposit_returned_baisa: returnedBaisa,
      deposit_returned_at: parsed.data.deposit_returned_at,
    })
    .eq("id", id)
    .is("deleted_at", null)

  if (error) {
    console.error("[contracts:terminate]", error.message)
    return { ok: false, message: "server" }
  }

  await supabase
    .from("rent_charges")
    .update({ status: "waived" })
    .eq("contract_id", id)
    .in("status", ["upcoming", "due", "overdue"])
    .gt("due_date", terminatedAt)
    .is("deleted_at", null)

  await supabase
    .from("cheques")
    .update({ status: "cancelled" })
    .eq("contract_id", id)
    .eq("status", "pending")
    .gt("due_date", terminatedAt)
    .is("deleted_at", null)

  await supabase
    .from("units")
    .update({ status: "vacant", vacant_since: terminatedAt })
    .eq("id", contract.unit_id as string)
    .is("deleted_at", null)

  revalidatePath("/contracts")
  revalidatePath(`/contracts/${id}`)
  revalidatePath("/units")
  revalidatePath(`/units/${contract.unit_id}`)
  return { ok: true }
}

/** Soft delete, manager+ (§2 delete rights, §7 never lose history). */
export async function softDeleteContract(id: string): Promise<{ ok: boolean }> {
  const user = await requireProductRole("property", "manager")
  const org = await getOrgContext()
  if (org?.isReadOnly) return { ok: false }

  const supabase = await createServerSupabase()
  const { error } = await supabase
    .from("contracts")
    .update({ deleted_at: new Date().toISOString(), deleted_by: user.id })
    .eq("id", id)

  if (error) {
    console.error("[contracts:delete]", error.message)
    return { ok: false }
  }
  revalidatePath("/contracts")
  return { ok: true }
}

export async function restoreContract(id: string): Promise<{ ok: boolean }> {
  await requireProductRole("property", "manager")
  const org = await getOrgContext()
  if (org?.isReadOnly) return { ok: false }

  const supabase = await createServerSupabase()
  const { error } = await supabase
    .from("contracts")
    .update({ deleted_at: null, deleted_by: null })
    .eq("id", id)

  if (error) {
    console.error("[contracts:restore]", error.message)
    return { ok: false }
  }
  revalidatePath("/contracts")
  return { ok: true }
}
