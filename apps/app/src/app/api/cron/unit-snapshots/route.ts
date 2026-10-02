import { NextResponse } from "next/server"

import { createAdminClient } from "@/lib/supabase/admin"

/**
 * The monthly unit-count capture (§11), driven by Vercel cron on the 1st. It
 * calls public.take_unit_snapshot() — the SECURITY DEFINER job (0027) that writes
 * one unit_count_snapshots row per org for the current month — which is idempotent
 * by a per-org, per-month NOT EXISTS guard, so re-running the cron (or a manual
 * re-trigger) writes each org's row exactly once and never a duplicate.
 *
 * Protected by CRON_SECRET exactly as the other cron routes: Vercel sends it as a
 * bearer token and without a match the endpoint refuses. It runs estate-wide, so
 * it uses the service role (take_unit_snapshot is revoked from every client role).
 *
 * WHEN (0053, the refund policy's promise): at 00:00 on the 1st, Muscat time.
 * Vercel's cron speaks UTC, so it runs every day at 20:00 UTC — midnight in
 * Muscat — and acts only when that midnight opens the 1st, 2nd or 3rd of a
 * Muscat month. The 1st is the count; the next two are a catch-up for any
 * office the 1st missed (a failed run), and cannot double-count, because the
 * function writes each office's row once per Muscat month.
 *
 * Configure in apps/app/vercel.json:
 *   { "path": "/api/cron/unit-snapshots", "schedule": "0 20 * * *" }  // 00:00 Muscat
 */
export const dynamic = "force-dynamic"

/** The day of the month in Muscat at this instant (UTC+4, no daylight saving). */
const muscatDay = (now: Date) =>
  Number(new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Muscat", day: "numeric" }).format(now))

const run = async (request: Request) => {
  const secret = process.env.CRON_SECRET
  const auth = request.headers.get("authorization")
  if (!secret || auth !== `Bearer ${secret}`) {
    return NextResponse.json({ ok: false }, { status: 401 })
  }

  if (muscatDay(new Date()) > 3) {
    return NextResponse.json({ ok: true, skipped: "not the start of a Muscat month" })
  }

  const supabase = createAdminClient()
  const { data, error } = await supabase.rpc("take_unit_snapshot")
  if (error) {
    console.error("[cron:unit-snapshots]", error.message)
    return NextResponse.json({ ok: false }, { status: 500 })
  }

  return NextResponse.json({ ok: true, inserted: data })
}

export const GET = run
export const POST = run
