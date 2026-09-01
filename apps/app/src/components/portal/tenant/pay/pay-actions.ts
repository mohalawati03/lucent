"use server"

import { randomUUID } from "node:crypto"

import { revalidatePath } from "next/cache"

import { getOrgContext } from "@/lib/org"
import { getPortalContext } from "@/lib/portal/tenant-context"
import { resolvePayeeForContract } from "@/lib/payments/submissions"
import { createServerSupabase } from "@/lib/supabase/server"
import { MAX_IMAGE_BYTES } from "@/lib/storage/limits"
import { sniffJpeg, stripJpegMetadata } from "@/lib/storage/sniff"
import {
  putTransferReceipt,
  removeTransferReceipts,
  transferReceiptKey,
} from "@/lib/storage/transfer-receipts"

/**
 * Submit a bank transfer against one of the tenant's own unpaid charges (§8.5.1).
 * Lucent never moves money: this records a PENDING submission with a receipt image
 * as proof, and NOTHING lands on the ledger until the office confirms it. The write
 * is the tenant's own, under their session, so payment_submissions_tenant_insert
 * (0020) is the real gate — it pins every workflow column, proves the contract and
 * the charge belong to the same org as the row, and refuses a read-only office.
 *
 * Everything money-shaped is derived server-side, never trusted from the form:
 *   - the charge is looked up under the tenant's own RLS, and its OUTSTANDING is
 *     the amount submitted (§7, baisa; no client-chosen figure reaches the ledger);
 *   - the contract and org come from the charge row, not the client;
 *   - the payee snapshot is re-resolved through public.portal_payee_for_contract,
 *     so the row records the payee the office actually configured, not one a
 *     crafted form claimed.
 * The receipt is content-sniffed (not by extension), size-capped and EXIF-stripped
 * again server-side before it is stored under the tenant's own storage prefix.
 */

export type SubmitTransferState = {
  ok: boolean
  message?: "invalidInput" | "readOnly" | "noCharge" | "receiptRequired" | "receiptRejected" | "server"
}

type ChargeRow = {
  id: string
  contract_id: string
  org_id: string
  amount_baisa: number | string
  amount_paid_baisa: number | string
  status: string
}

const num = (v: number | string | null | undefined): number => {
  const n = Number(v ?? 0)
  return Number.isFinite(n) ? n : 0
}

export async function submitTransfer(
  _prev: SubmitTransferState,
  formData: FormData
): Promise<SubmitTransferState> {
  const context = await getPortalContext()
  if (!context) return { ok: false, message: "server" }

  const org = await getOrgContext()
  if (org?.isReadOnly) return { ok: false, message: "readOnly" }

  const chargeId = String(formData.get("charge_id") ?? "").trim()
  if (!chargeId) return { ok: false, message: "invalidInput" }

  const reference = String(formData.get("reference") ?? "").trim().slice(0, 140)

  const receipt = formData.get("receipt")
  if (!(receipt instanceof File) || receipt.size === 0) {
    return { ok: false, message: "receiptRequired" }
  }
  if (receipt.size > MAX_IMAGE_BYTES) return { ok: false, message: "receiptRejected" }
  const raw = Buffer.from(await receipt.arrayBuffer())
  if (!sniffJpeg(raw)) return { ok: false, message: "receiptRejected" }
  const bytes = stripJpegMetadata(raw)

  const supabase = await createServerSupabase()

  // The charge under the tenant's own RLS (rent_charges_tenant_portal_select): a
  // charge that is not theirs simply does not resolve, so no foreign or cross-org
  // id can be paid, and the contract and org are read off the row, never the form.
  const { data: chargeData } = await supabase
    .from("rent_charges")
    .select("id, contract_id, org_id, amount_baisa, amount_paid_baisa, status")
    .eq("id", chargeId)
    .is("deleted_at", null)
    .maybeSingle()
  const charge = chargeData as ChargeRow | null
  if (!charge) return { ok: false, message: "noCharge" }

  const outstanding = Math.max(0, num(charge.amount_baisa) - num(charge.amount_paid_baisa))
  if (outstanding <= 0 || charge.status === "paid" || charge.status === "waived") {
    return { ok: false, message: "noCharge" }
  }

  const payee = await resolvePayeeForContract(supabase, charge.contract_id)
  const payeeKind = payee?.payeeKind ?? "org"
  const payeeOwnerId = payeeKind === "owner" ? payee?.payeeOwnerId ?? null : null

  // Store the proof first, then record the claim; if the insert fails, the object
  // is removed so a rejected submission leaves no orphan.
  const key = transferReceiptKey(charge.org_id, context.tenant.id, randomUUID())
  const put = await putTransferReceipt(supabase, key, bytes)
  if (!put.ok) {
    console.error("[portal:transfer:receipt]", put.error)
    return { ok: false, message: "server" }
  }

  const { error: insertErr } = await supabase.from("payment_submissions").insert({
    org_id: charge.org_id,
    contract_id: charge.contract_id,
    rent_charge_id: charge.id,
    tenant_id: context.tenant.id,
    amount_baisa: outstanding,
    reference: reference ? reference : null,
    receipt_image_key: key,
    payee_kind: payeeKind,
    payee_owner_id: payeeOwnerId,
  })

  if (insertErr) {
    console.error("[portal:transfer:insert]", insertErr.message)
    await removeTransferReceipts(supabase, [key])
    return { ok: false, message: "server" }
  }

  revalidatePath("/portal/pay")
  revalidatePath("/portal/rent")
  revalidatePath("/portal/payments")
  return { ok: true }
}
