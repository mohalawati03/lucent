import { gzipSync } from "node:zlib"
import { NextResponse } from "next/server"

import { createAdminClient } from "@/lib/supabase/admin"

/**
 * The nightly backup (0054) — what makes the SLA's "backed up every day, each
 * backup kept for 30 days" true whatever the database plan keeps.
 *
 * Every table in the public schema is exported whole (public.backup_table_json,
 * service role only), the lot is gzipped into one file, written to the private
 * `backups` bucket as daily/YYYY-MM-DD.json.gz (the date in Muscat), and any
 * file older than 30 days is deleted. Re-running on the same day overwrites
 * that day's file, so a retry never leaves two.
 *
 * Restore is deliberate and by hand: download the file, and load the tables
 * you need — schema comes from supabase/migrations, which are idempotent.
 *
 * Protected by CRON_SECRET like every cron route. Scheduled in vercel.json at
 * 21:30 UTC — 01:30 in Muscat, inside the night maintenance window.
 */
export const runtime = "nodejs"
export const dynamic = "force-dynamic"
export const maxDuration = 300

const BUCKET = "backups"
const KEEP_DAYS = 30

const muscatDate = (date: Date) =>
  new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Muscat" }).format(date)

const run = async (request: Request) => {
  const secret = process.env.CRON_SECRET
  if (!secret || request.headers.get("authorization") !== `Bearer ${secret}`) {
    return NextResponse.json({ ok: false }, { status: 401 })
  }

  const admin = createAdminClient()
  const now = new Date()

  const { data: names, error: listError } = await admin.rpc("backup_tables")
  if (listError || !Array.isArray(names)) {
    console.error("[cron:backup] tables", listError?.message)
    return NextResponse.json({ ok: false, error: "tables" }, { status: 500 })
  }

  const tables: Record<string, unknown[]> = {}
  let rows = 0
  for (const name of names as string[]) {
    const { data, error } = await admin.rpc("backup_table_json", { p_table: name })
    if (error) {
      // one unreadable table must not cost the night's backup of the rest
      console.error(`[cron:backup] ${name}`, error.message)
      continue
    }
    tables[name] = (data ?? []) as unknown[]
    rows += tables[name].length
  }

  const body = gzipSync(
    Buffer.from(JSON.stringify({ taken_at: now.toISOString(), tables }), "utf8")
  )
  const path = `daily/${muscatDate(now)}.json.gz`
  const { error: uploadError } = await admin.storage
    .from(BUCKET)
    .upload(path, body, { contentType: "application/gzip", upsert: true })
  if (uploadError) {
    console.error("[cron:backup] upload", uploadError.message)
    return NextResponse.json({ ok: false, error: "upload" }, { status: 500 })
  }

  // Keep 30 days: anything dated before the cut-off goes.
  const cutoff = muscatDate(new Date(now.getTime() - KEEP_DAYS * 24 * 60 * 60 * 1000))
  const { data: files } = await admin.storage.from(BUCKET).list("daily", { limit: 1000 })
  const stale = (files ?? [])
    .map((file) => file.name)
    .filter((name) => /^\d{4}-\d{2}-\d{2}\.json\.gz$/.test(name) && name.slice(0, 10) < cutoff)
    .map((name) => `daily/${name}`)
  if (stale.length > 0) await admin.storage.from(BUCKET).remove(stale)

  return NextResponse.json({
    ok: true,
    path,
    tables: Object.keys(tables).length,
    rows,
    bytes: body.length,
    pruned: stale.length,
  })
}

export const GET = run
export const POST = run
