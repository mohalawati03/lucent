"use server"

import { headers } from "next/headers"
import { z } from "zod"

import { getOrgContext } from "@/lib/org"
import { createAdminClient } from "@/lib/supabase/admin"

/**
 * A visitor's enquiry from the public listings site (0061). The visitor holds
 * no credential at all; this action is the site's server, and it reaches the
 * database through exactly one service-role door, submit_listing_enquiry,
 * which files the customer and tells the listing's agent. The office is the
 * host's own — never anything the form sends — and a hidden field and a small
 * per-address budget keep the form from being a spam pipe into the office.
 */

export type EnquiryResult = { ok: true } | { ok: false; error: "invalid" | "limit" | "closed" | "server" }

const WINDOW_MS = 10 * 60_000
const MAX_PER_WINDOW = 5
const hits = new Map<string, { count: number; resetAt: number }>()

const allow = (key: string): boolean => {
  const now = Date.now()
  if (hits.size > 5000) for (const [k, w] of hits) if (w.resetAt <= now) hits.delete(k)
  const w = hits.get(key)
  if (!w || w.resetAt <= now) {
    hits.set(key, { count: 1, resetAt: now + WINDOW_MS })
    return true
  }
  w.count += 1
  return w.count <= MAX_PER_WINDOW
}

const schema = z.object({
  name: z.string().trim().min(1).max(200),
  phone: z
    .string()
    .trim()
    .max(40)
    .refine((v) => v.replace(/\D/g, "").length >= 7),
  message: z.string().trim().max(2000).optional().default(""),
  // the honeypot: a person never sees it, so a person never fills it
  website: z.string().max(0).optional().default(""),
})

export async function submitEnquiry(listingId: string, _prev: unknown, fd: FormData): Promise<EnquiryResult> {
  const parsed = schema.safeParse({
    name: fd.get("name") ?? "",
    phone: fd.get("phone") ?? "",
    message: fd.get("message") ?? "",
    website: fd.get("website") ?? "",
  })
  // A filled honeypot is answered as a success, so a bot learns nothing.
  if (String(fd.get("website") ?? "") !== "") return { ok: true }
  if (!parsed.success) return { ok: false, error: "invalid" }

  const org = await getOrgContext()
  if (!org) return { ok: false, error: "closed" }

  const h = await headers()
  const ip = (h.get("x-forwarded-for") ?? h.get("x-real-ip") ?? "unknown").split(",")[0].trim()
  if (!allow(`${ip}:${org.id}`)) return { ok: false, error: "limit" }

  const admin = createAdminClient()
  const { error } = await admin.rpc("submit_listing_enquiry", {
    p_org_id: org.id,
    p_listing_id: listingId,
    p_name: parsed.data.name,
    p_phone: parsed.data.phone,
    p_message: parsed.data.message,
  })
  if (error) {
    if (/not open for enquiries/i.test(error.message)) return { ok: false, error: "closed" }
    console.error("[listings:enquiry]", error.message)
    return { ok: false, error: "server" }
  }
  return { ok: true }
}
