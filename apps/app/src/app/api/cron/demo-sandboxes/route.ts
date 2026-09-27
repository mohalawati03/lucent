import { NextResponse } from "next/server"

import { reapSandboxes } from "@/lib/demo-sandbox"

/**
 * The demo reaper (0046): every visitor copy past its hard expiry, or whose tab
 * said goodbye more than ten minutes ago, is deleted — uploads, auth accounts,
 * then the organisation and everything it owns. The picker also reaps a few
 * whenever a visitor arrives; this is the sweep that runs whether or not
 * anyone does.
 *
 * Protected by CRON_SECRET exactly as the other cron routes. Configured in
 * apps/app/vercel.json every fifteen minutes.
 */
export const dynamic = "force-dynamic"
export const maxDuration = 60

const run = async (request: Request) => {
  const secret = process.env.CRON_SECRET
  const auth = request.headers.get("authorization")
  if (!secret || auth !== `Bearer ${secret}`) {
    return NextResponse.json({ ok: false }, { status: 401 })
  }

  const reaped = await reapSandboxes(50)
  return NextResponse.json({ ok: true, reaped })
}

export const GET = run
export const POST = run
