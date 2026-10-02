"use server"

import { headers } from "next/headers"

import { leadSchema } from "@/lib/lead-schema"
import { fileProspect } from "@/lib/prospects"
import { isRateLimited } from "@/lib/rate-limit"
import { getSupabase } from "@/lib/supabase"

export type LeadActionState =
  | { status: "idle" }
  | { status: "success" }
  | { status: "error"; error: "validation" | "server"; fields?: Record<string, string> }

/* The limiter itself lives in @/lib/rate-limit so the checkout's charge
   action rides the same brake; 5 leads an hour per IP is generous for a
   human and a wall for a loop. */
const LEAD_LIMIT = { limit: 5, windowMs: 60 * 60 * 1000 }

export async function submitLead(
  _prev: LeadActionState,
  formData: FormData
): Promise<LeadActionState> {
  // Honeypot: bots fill the hidden "website" field. Accept silently, discard.
  if (formData.get("website")) return { status: "success" }

  const headerList = await headers()
  const ip = (headerList.get("x-forwarded-for") ?? "unknown").split(",")[0].trim()
  if (isRateLimited(ip, LEAD_LIMIT)) return { status: "error", error: "server" }

  // Fill-time signal, measured on the client's own clock (a duration, never a
  // cross-machine timestamp comparison). Log-only: a real lead must never be
  // silently discarded — autofill users legitimately submit in under 3s, and
  // no-JS submissions arrive with no value at all.
  const elapsedMs = Number(formData.get("elapsedMs"))
  if (!Number.isFinite(elapsedMs) || elapsedMs < 1500) {
    console.warn("[lead:fast-fill]", { elapsedMs, ip })
  }

  const parsed = leadSchema.safeParse({
    name: formData.get("name"),
    organization: formData.get("organization"),
    email: formData.get("email"),
    phone: formData.get("phone"),
    system: formData.get("system"),
    message: formData.get("message") ?? "",
  })

  if (!parsed.success) {
    const fields: Record<string, string> = {}
    for (const issue of parsed.error.issues) {
      const field = String(issue.path[0] ?? "")
      if (field && !(field in fields)) fields[field] = issue.message
    }
    return { status: "error", error: "validation", fields }
  }

  const rawLocale = String(formData.get("locale") ?? "")
  const locale = rawLocale === "ar" ? "ar" : "en"
  const sourcePage = String(formData.get("sourcePage") ?? "/contact").slice(0, 200)

  const supabase = getSupabase()
  if (!supabase) {
    if (process.env.NODE_ENV !== "production") {
      console.warn("[lead:not-configured]", parsed.data)
      return { status: "success" }
    }
    console.error("[lead] Supabase env vars missing in production — lead NOT captured")
    return { status: "error", error: "server" }
  }

  // No .select() — the anon role has INSERT only, SELECT would fail.
  const { error } = await supabase.from("leads").insert({
    name: parsed.data.name,
    organization: parsed.data.organization,
    email: parsed.data.email,
    phone: parsed.data.phone,
    system_interest: parsed.data.system,
    message: parsed.data.message || null,
    locale,
    source_page: sourcePage,
  })

  if (error) {
    console.error("[lead] insert failed:", error.code, error.message)
    return { status: "error", error: "server" }
  }

  // ...and into the admin's pipeline too (0052), so the message is worked
  // like a demo request rather than read once in a table. The lead above is
  // already safe, so a failure here is logged, never shown to the visitor.
  const filed = await fileProspect({
    name: parsed.data.name,
    office_name: parsed.data.organization,
    phone: parsed.data.phone,
    email: parsed.data.email,
    message: parsed.data.message || "",
    source: "website",
    locale,
    source_page: sourcePage,
  })
  if (filed === "failed") console.error("[lead] saved, but not filed in the pipeline")

  return { status: "success" }
}
