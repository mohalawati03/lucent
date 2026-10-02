import { NextResponse } from "next/server"

import { createAdminClient } from "@/lib/supabase/admin"

/**
 * The daily contract/rent-charge status transitions (§8.3, §14 rule 11), driven
 * by Vercel cron as the documented fallback to the in-database pg_cron schedule
 * in migration 0009. Both call the one idempotent function
 * public.run_contract_transitions(), so running this and pg_cron on the same day
 * is harmless.
 *
 * The route is protected by CRON_SECRET: Vercel cron sends it as a bearer token,
 * and without a matching secret the endpoint refuses. It runs org-wide, so it
 * uses the service role (the function is revoked from every client role) and
 * lives outside the workspace's org-scoped surfaces by design.
 *
 * Configure in apps/app/vercel.json:
 *   { "crons": [{ "path": "/api/cron/contract-transitions", "schedule": "5 0 * * *" }] }
 * and set CRON_SECRET in the project environment. If the pg_cron schedule is
 * active, this route is redundant and can be left unscheduled.
 */
export const dynamic = "force-dynamic"

const run = async (request: Request) => {
  const secret = process.env.CRON_SECRET
  const auth = request.headers.get("authorization")
  if (!secret || auth !== `Bearer ${secret}`) {
    return NextResponse.json({ ok: false }, { status: 401 })
  }

  const supabase = createAdminClient()
  const { data, error } = await supabase.rpc("run_contract_transitions")

  if (error) {
    console.error("[cron:contract-transitions]", error.message)
    return NextResponse.json({ ok: false }, { status: 500 })
  }

  // The same early-morning pass writes each recurring expense that has come
  // due today (0056), before the 06:00 notification sweep and the owner
  // statements read the day. Idempotent like the transitions: an occurrence
  // already written is caught by its unique index.
  const { data: recurring, error: recurringError } = await supabase.rpc(
    "generate_recurring_expenses",
    {}
  )
  if (recurringError) {
    console.error("[cron:recurring-expenses]", recurringError.message)
    return NextResponse.json({ ok: false, result: data }, { status: 500 })
  }

  return NextResponse.json({ ok: true, result: data, recurringExpenses: recurring })
}

export const GET = run
export const POST = run
