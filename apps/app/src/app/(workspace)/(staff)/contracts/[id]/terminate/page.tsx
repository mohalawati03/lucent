import type { Metadata } from "next"
import { notFound, redirect } from "next/navigation"
import { getTranslations } from "next-intl/server"

import { terminateContract } from "@/components/property/contracts/actions"
import { TerminateForm } from "@/components/property/contracts/terminate-form"
import { PageHeader } from "@/components/shared/page-header"
import { requireProductRole } from "@/lib/auth"
import { getOrgContext } from "@/lib/org"
import { baisaToOmrInput } from "@/lib/format"
import { createServerSupabase } from "@/lib/supabase/server"

type Params = { params: Promise<{ id: string }> }

type Contract = {
  id: string
  contract_number: string
  deposit_baisa: number
  deposit_returned_baisa: number
  status: string
}

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("property.contracts")
  return { title: t("terminateTitle") }
}

export default async function TerminateContractPage({ params }: Params) {
  const { id } = await params
  // Termination is a manager+ act (§2).
  await requireProductRole("property", "manager")
  const org = await getOrgContext()
  if (org?.isReadOnly) redirect(`/contracts/${id}`)

  const t = await getTranslations("property.contracts")

  const supabase = await createServerSupabase()
  const { data } = await supabase
    .from("contracts")
    .select("id, contract_number, deposit_baisa, deposit_returned_baisa, status")
    .eq("id", id)
    .is("deleted_at", null)
    .maybeSingle()

  const contract = (data as Contract | null) ?? null
  if (!contract) notFound()

  // Already ended: nothing to terminate. Send the office back to the contract.
  if (contract.status === "terminated" || contract.status === "renewed") {
    redirect(`/contracts/${id}`)
  }

  const today = new Date().toISOString().slice(0, 10)
  const heldBaisa = contract.deposit_baisa - contract.deposit_returned_baisa

  return (
    <div className="mx-auto w-full max-w-2xl">
      <PageHeader
        title={t("terminateTitle")}
        description={t("terminateSubtitle", { number: contract.contract_number })}
      />
      <TerminateForm
        action={terminateContract.bind(null, id)}
        contractId={id}
        cancelHref={`/contracts/${id}`}
        defaults={{
          terminated_at: today,
          // Prefill with the deposit still held: the office usually returns the
          // balance, then adjusts for any deductions.
          deposit_returned_omr: heldBaisa > 0 ? baisaToOmrInput(heldBaisa) : "",
          deposit_returned_at: today,
        }}
      />
    </div>
  )
}
