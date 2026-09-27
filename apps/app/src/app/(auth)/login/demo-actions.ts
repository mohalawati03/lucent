"use server"

import { cookies, headers } from "next/headers"

import {
  PERSONA_HOME,
  createSandbox,
  endSandbox,
  enterAsPersona,
  isDemoPersona,
  ticketOpens,
  touchSandbox,
  type SandboxTicket,
  type StartFailure,
} from "@/lib/demo-sandbox"
import { isDemoHost } from "@/lib/supabase/org-lookup"
import { createServerSupabase } from "@/lib/supabase/server"

export type StartDemoResult =
  | { ok: true; home: string; ticket: SandboxTicket; fresh: boolean }
  | { ok: false; code: StartFailure }

/**
 * Device-side preferences a NEW copy starts without: whatever the last demo
 * tab left in the theme, the rail's width and the table stripes belongs to a
 * visit that is over. Language is kept — it is what the visitor is reading
 * the picker in right now.
 */
const FRESH_VISIT_COOKIES = ["lucent_theme", "lucent_sidebar", "table-stripes"] as const

/** Entering mints a session each time; this keeps a script from doing it in a loop. */
const recent = new Map<string, number[]>()
const tooMany = (key: string, limit = 40, windowMs = 10 * 60 * 1000): boolean => {
  const now = Date.now()
  const stamps = (recent.get(key) ?? []).filter((at) => now - at < windowMs)
  if (stamps.length >= limit) {
    recent.set(key, stamps)
    return true
  }
  stamps.push(now)
  if (!recent.has(key) && recent.size > 2000) recent.clear()
  recent.set(key, stamps)
  return false
}

const requestIp = async () => {
  const h = await headers()
  return {
    ip: (h.get("x-forwarded-for") ?? "unknown").split(",")[0].trim(),
    onDemoHost: isDemoHost(h.get("x-forwarded-host") ?? h.get("host")),
  }
}

/**
 * The picker's one action. With a ticket this tab already holds, the visitor
 * walks back into the SAME copy as the persona they picked; without one (or
 * with one that no longer opens anything), a fresh copy is made first.
 */
export async function startDemo(
  persona: string,
  ticket: SandboxTicket | null
): Promise<StartDemoResult> {
  const { ip, onDemoHost } = await requestIp()
  if (!onDemoHost || !isDemoPersona(persona)) return { ok: false, code: "unavailable" }
  if (tooMany(`enter:${ip}`)) return { ok: false, code: "rateLimited" }

  let current: SandboxTicket | null = null
  if (ticket && typeof ticket.id === "string" && (await ticketOpens(ticket))) current = ticket

  let fresh = false
  if (!current) {
    const created = await createSandbox(ip)
    if (!created.ok) return created
    current = created.ticket
    fresh = true
    const jar = await cookies()
    for (const name of FRESH_VISIT_COOKIES) jar.delete(name)
  }

  if (!(await enterAsPersona(current.id, persona))) return { ok: false, code: "server" }
  await touchSandbox(current.id, "alive")

  return { ok: true, home: PERSONA_HOME[persona], ticket: current, fresh }
}

/** "Start over": end this tab's copy now and sign out, so the next pick is fresh. */
export async function endDemo(ticket: SandboxTicket | null): Promise<void> {
  const { onDemoHost } = await requestIp()
  if (!onDemoHost) return
  if (ticket && typeof ticket.id === "string" && (await ticketOpens(ticket))) {
    await endSandbox(ticket.id)
  }
  const supabase = await createServerSupabase()
  await supabase.auth.signOut({ scope: "local" }).catch(() => undefined)
  const jar = await cookies()
  for (const name of FRESH_VISIT_COOKIES) jar.delete(name)
}
