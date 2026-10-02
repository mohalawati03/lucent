"use server"

import { headers } from "next/headers"

import { demoRequestSchema } from "@/lib/demo-request-schema"
import { isRateLimited } from "@/lib/rate-limit"

export type DemoRequestState =
  | { status: "idle" }
  | { status: "success"; name: string }
  | { status: "error"; error: "validation" | "server"; fields?: Record<string, string> }

/* the contact form's brake: generous for a person, a wall for a loop */
const LIMIT = { limit: 5, windowMs: 60 * 60 * 1000 }

/**
 * Where the enquiry came from, as the CRM's source: Instagram when the visitor
 * arrived from it (a utm tag or the referring host says so), else the website.
 * The founder's call-ins and walk-ins are entered by hand on the admin side.
 */
const sourceOf = (utm: string, referrer: string) =>
  /instagram|^ig$/i.test(utm) || /(^|\.)instagram\.com$/i.test(referrer) ? "instagram" : "website"

/**
 * The demo request (the Oct 2026 spec §10). The enquiry does not land in an
 * inbox: it goes straight to the platform's admin pipeline as a lead due
 * tomorrow (/api/internal/prospects → public.prospect_submit, 0052), which
 * also emails the founder. Honeypot and rate limit first; the database
 * validates everything again.
 */
export async function submitDemoRequest(
  _prev: DemoRequestState,
  formData: FormData
): Promise<DemoRequestState> {
  // Honeypot: bots fill the hidden "website" field. Accept silently, discard.
  if (formData.get("website")) return { status: "success", name: "" }

  const headerList = await headers()
  const ip = (headerList.get("x-forwarded-for") ?? "unknown").split(",")[0].trim()
  if (isRateLimited(`demo:${ip}`, LIMIT)) return { status: "error", error: "server" }

  const parsed = demoRequestSchema.safeParse({
    name: formData.get("name") ?? "",
    office: formData.get("office") ?? "",
    phone: formData.get("phone") ?? "",
    area: formData.get("area") ?? "",
    units: formData.get("units") ?? "",
    interest: formData.get("interest") ?? "",
    system: formData.get("system") ?? "",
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

  const locale = formData.get("locale") === "ar" ? "ar" : "en"
  const payload = {
    name: parsed.data.name,
    office_name: parsed.data.office || "",
    phone: parsed.data.phone,
    area: parsed.data.area || "",
    unit_count: (parsed.data.units || "").replace(/[,\s]/g, ""),
    interest: parsed.data.interest || "",
    current_system: parsed.data.system || "",
    message: parsed.data.message || "",
    source: sourceOf(String(formData.get("utm") ?? ""), String(formData.get("refHost") ?? "")),
    locale,
    source_page: String(formData.get("sourcePage") ?? "/demo").slice(0, 200),
  }

  const base = process.env.PLATFORM_INTERNAL_URL
  const secret = process.env.PROVISION_WEBHOOK_SECRET
  if (!base || !secret) {
    if (process.env.NODE_ENV !== "production") {
      console.warn("[demo-request:not-configured]", payload)
      return { status: "success", name: parsed.data.name }
    }
    console.error("[demo-request] PLATFORM_INTERNAL_URL or the secret is missing — request NOT filed")
    return { status: "error", error: "server" }
  }

  try {
    const response = await fetch(`${base}/api/internal/prospects`, {
      method: "POST",
      headers: { Authorization: `Bearer ${secret}`, "Content-Type": "application/json" },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(8000),
    })
    if (!response.ok) {
      console.error("[demo-request] platform answered", response.status)
      return { status: "error", error: "server" }
    }
  } catch (caught) {
    console.error("[demo-request] platform unreachable", caught)
    return { status: "error", error: "server" }
  }

  return { status: "success", name: parsed.data.name }
}
