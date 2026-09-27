import { redirect } from "next/navigation"

import { createServerSupabase } from "@/lib/supabase/server"

import { ResetForm } from "../auth-forms"
import { PartnerAuthFrame } from "../shell"

/** Reached only through a reset link, which signed the partner in. */
export default async function PartnerResetPage() {
  const supabase = await createServerSupabase()
  const {
    data: { user },
  } = await supabase.auth.getUser()
  if (!user) redirect("/partners/forgot")
  return (
    <PartnerAuthFrame>
      <ResetForm />
    </PartnerAuthFrame>
  )
}
