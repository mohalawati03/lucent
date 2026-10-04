import { NextResponse } from "next/server"

import { createAdminClient } from "@/lib/supabase/admin"

/**
 * The archive rules' nightly run, at 00:00 Muscat time. public.run_unit_archive_rules()
 * archives the sold units whose rule has come due — the last instalment
 * cleared, the paperwork grace of a sale paid in full, 60 days on an
 * uncollected sale, or the 1st after the office stopped managing a unit it
 * sold — unless the one guardrail still holds them (a live tenancy, an open
 * listing, payments still scheduled). Archiving is organisational only since
 * the two flat plans (0071): nothing is counted or billed here any more.
 *
 * Protected by CRON_SECRET exactly as the other cron routes, and run with the
 * service role because it sweeps every office.
 *
 * Configure in apps/app/vercel.json (Vercel's cron speaks UTC):
 *   { "path": "/api/cron/archive-rules", "schedule": "0 20 * * *" }  // 00:00 Muscat
 */
export const dynamic = "force-dynamic"

const run = async (request: Request) => {
  const secret = process.env.CRON_SECRET
  const auth = request.headers.get("authorization")
  if (!secret || auth !== `Bearer ${secret}`) {
    return NextResponse.json({ ok: false }, { status: 401 })
  }

  const supabase = createAdminClient()
  const { data: archived, error } = await supabase.rpc("run_unit_archive_rules")
  if (error) {
    console.error("[cron:archive-rules]", error.message)
    return NextResponse.json({ ok: false }, { status: 500 })
  }
  return NextResponse.json({ ok: true, archived })
}

export const GET = run
export const POST = run
