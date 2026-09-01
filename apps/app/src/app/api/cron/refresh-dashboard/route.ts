import { NextResponse } from "next/server"

import { createAdminClient } from "@/lib/supabase/admin"

/**
 * The 15-minute dashboard-aggregate refresh (§8.1, §13), driven by Vercel cron as
 * the documented fallback to the in-database pg_cron schedule in migration 0015.
 * Both call the one idempotent function public.refresh_dashboard_metrics(), which
 * recomputes every organisation's summary row from the live tables, so running
 * this and pg_cron in the same window is harmless — the second run restates the
 * first's numbers.
 *
 * The route is protected by CRON_SECRET: Vercel cron sends it as a bearer token,
 * and without a matching secret the endpoint refuses. It runs org-wide, so it
 * uses the service role (the function is revoked from every client role — an
 * org-wide sweep is not a client action) and lives outside the workspace's
 * org-scoped surfaces by design.
 *
 * Configure in apps/app/vercel.json:
 *   { "crons": [{ "path": "/api/cron/refresh-dashboard", "schedule": "*\/15 * * * *" }] }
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
  const { data, error } = await supabase.rpc("refresh_dashboard_metrics")

  if (error) {
    console.error("[cron:refresh-dashboard]", error.message)
    return NextResponse.json({ ok: false }, { status: 500 })
  }

  return NextResponse.json({ ok: true, refreshed: data })
}

export const GET = run
export const POST = run
