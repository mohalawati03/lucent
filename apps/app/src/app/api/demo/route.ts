import { NextResponse } from "next/server"

import { endSandbox, ticketOpens, touchSandbox, type SandboxTicket } from "@/lib/demo-sandbox"
import { demoSandboxOf, isDemoHost } from "@/lib/supabase/org-lookup"
import { createServerSupabase } from "@/lib/supabase/server"

/**
 * The tab's side of a demo copy's life (0046, components/demo/tab-ticket.ts):
 *
 *   alive    — a page is open: clear any farewell, stamp last_seen_at
 *   closing  — the page is going away (sendBeacon): the reaper waits ten
 *              minutes before deleting, so a reload loses nothing
 *   end      — this tab found it does not own the copy (it was closed and
 *              reopened) or the visitor chose "Start over": delete it now
 *
 * The copy is named by the visitor's verified session, or — on the picker,
 * where nobody is signed in — by the tab's ticket, which only opens the copy
 * whose secret it holds. Answers 204 whatever happens: a beacon has no reader.
 */
export const dynamic = "force-dynamic"

const done = () => new NextResponse(null, { status: 204 })

export const POST = async (request: Request) => {
  if (!isDemoHost(request.headers.get("x-forwarded-host") ?? request.headers.get("host"))) {
    return done()
  }

  const body = (await request.json().catch(() => null)) as {
    action?: unknown
    ticket?: Partial<SandboxTicket> | null
  } | null
  const action = body?.action
  if (action !== "alive" && action !== "closing" && action !== "end") return done()

  const supabase = await createServerSupabase()
  const {
    data: { user },
  } = await supabase.auth.getUser()

  let sandboxId = demoSandboxOf(user)
  const ticket = body?.ticket
  if (
    !sandboxId &&
    ticket &&
    typeof ticket.id === "string" &&
    typeof ticket.secret === "string" &&
    (await ticketOpens({ id: ticket.id, secret: ticket.secret }))
  ) {
    sandboxId = ticket.id
  }
  if (!sandboxId) return done()

  if (action === "end") {
    await endSandbox(sandboxId)
    if (user) await supabase.auth.signOut({ scope: "local" }).catch(() => undefined)
    return done()
  }

  await touchSandbox(sandboxId, action)
  return done()
}
