"use server"

import { createHash, randomUUID } from "node:crypto"

import { revalidatePath } from "next/cache"
import { cookies, headers } from "next/headers"
import { redirect } from "next/navigation"

import { flushAdminNotifications } from "@/lib/billing/admin-notify"
import { requestOrigin } from "@/lib/env"
import { normalizeIban, normalizeIdNumber, normalizePhone } from "@/lib/partners"
import { sendPartnerEmail } from "@/lib/partners-email"
import { LANGUAGE_COOKIE } from "@/lib/preferences"
import { createAdminClient } from "@/lib/supabase/admin"
import { createServerSupabase } from "@/lib/supabase/server"

/**
 * The partner portal's doors (0047). Every account write goes through the
 * service client — a partner account is created by Lucent's server, never by
 * a browser calling Supabase directly — and every read of partner data
 * through public.affiliate_portal() under the partner's own session.
 */

export type PartnerError =
  | "invalidInput"
  | "emailTaken"
  | "rateLimited"
  | "invalidCredentials"
  | "notPartner"
  | "unverified"
  | "passwordMismatch"
  | "server"

export type PartnerFormState =
  | { status: "idle" }
  | { status: "error"; code: PartnerError; fields?: Record<string, string>; email?: string }
  | { status: "sent"; email?: string }
  | { status: "saved" }

const WINDOW_MS = 60 * 60 * 1000
const hits = new Map<string, number[]>()
const limited = (key: string, limit: number): boolean => {
  const now = Date.now()
  const recent = (hits.get(key) ?? []).filter((at) => now - at < WINDOW_MS)
  if (recent.length >= limit) {
    hits.set(key, recent)
    return true
  }
  recent.push(now)
  if (!hits.has(key) && hits.size > 2000) hits.clear()
  hits.set(key, recent)
  return false
}

const context = async () => {
  const [h, jar] = await Promise.all([headers(), cookies()])
  return {
    ip: (h.get("x-forwarded-for") ?? "unknown").split(",")[0].trim(),
    origin: requestOrigin(h),
    locale: (jar.get(LANGUAGE_COOKIE)?.value === "ar" ? "ar" : "en") as "en" | "ar",
    device: jar.get("lucent_pid")?.value ?? null,
    jar,
  }
}

/** The same peppered address hash the marketing site computes (lib/referral.ts). */
const hashAddress = (ip: string): string | null => {
  const secret = process.env.PROVISION_WEBHOOK_SECRET
  if (!secret || !ip || ip === "unknown") return null
  const pepper = createHash("sha256").update(`ip-hash:${secret}`).digest("hex")
  return createHash("sha256").update(`${pepper}:${ip}`).digest("hex")
}

const str = (formData: FormData, key: string) => String(formData.get(key) ?? "").trim()
const EMAIL = /^[^@\s]+@[^@\s]+\.[^@\s]+$/

/** A partner account: the auth user, the partner record, the verification mail. */
export async function partnerSignUp(
  _prev: PartnerFormState,
  formData: FormData
): Promise<PartnerFormState> {
  const { ip, origin, locale, device, jar } = await context()

  // Honeypot: a filled "website" field is a bot. Answer as if all went well.
  if (formData.get("website")) redirect("/partners/verify")

  const fullName = str(formData, "fullName")
  const email = str(formData, "email").toLowerCase()
  const phone = normalizePhone(str(formData, "phone"))
  const password = String(formData.get("password") ?? "")
  const idNumber = normalizeIdNumber(str(formData, "idNumber"))
  const bankName = str(formData, "bankName")
  const iban = normalizeIban(str(formData, "iban"))

  const fields: Record<string, string> = {}
  if (fullName.length < 2 || fullName.length > 120) fields.fullName = "fullName"
  if (!EMAIL.test(email) || email.length > 254) fields.email = "email"
  if (!phone) fields.phone = "phone"
  if (password.length < 10 || password.length > 200) fields.password = "password"
  if (!idNumber) fields.idNumber = "idNumber"
  if (bankName.length < 2 || bankName.length > 80) fields.bankName = "bankName"
  if (!iban) fields.iban = "iban"
  if (formData.get("terms") !== "on") fields.terms = "terms"
  if (Object.keys(fields).length > 0) return { status: "error", code: "invalidInput", fields }

  if (limited(`signup:${ip}`, 5)) return { status: "error", code: "rateLimited" }

  // A device id for the partners host, so several accounts from one browser
  // can be told apart from several people behind one network.
  let deviceId = device
  if (!deviceId) {
    deviceId = randomUUID()
    jar.set("lucent_pid", deviceId, {
      path: "/",
      maxAge: 365 * 24 * 60 * 60,
      httpOnly: true,
      sameSite: "lax",
      secure: process.env.NODE_ENV === "production",
    })
  }

  const admin = createAdminClient()
  // generateLink('signup') CREATES the unconfirmed user and hands back the
  // token without sending anything — the email is ours, in the partner's
  // language, from Lucent's own sender.
  const { data: link, error: linkError } = await admin.auth.admin.generateLink({
    type: "signup",
    email,
    password,
    options: { data: { name: fullName } },
  })
  if (linkError || !link?.user || !link.properties?.hashed_token) {
    if (linkError && /already|registered|exists/i.test(linkError.message)) {
      return { status: "error", code: "emailTaken" }
    }
    console.error("[partners:signup] generateLink", linkError?.message)
    return { status: "error", code: "server" }
  }
  const userId = link.user.id

  // Marked a partner in app_metadata (server-only, signed into the JWT): the
  // workspace sign-in refuses such an account by name.
  await admin.auth.admin.updateUserById(userId, { app_metadata: { affiliate: true } })

  const { error: registerError } = await admin.rpc("affiliate_register", {
    p_user: userId,
    p_full_name: fullName,
    p_email: email,
    p_phone: phone,
    p_id_number: idNumber,
    p_bank_name: bankName,
    p_iban: iban,
    p_locale: locale,
    p_ip_hash: hashAddress(ip),
    p_device: deviceId,
  })
  if (registerError) {
    console.error("[partners:signup] affiliate_register", registerError.message)
    await admin.auth.admin.deleteUser(userId)
    return { status: "error", code: "server" }
  }

  await sendPartnerEmail({
    kind: "verify",
    to: email,
    locale,
    link: `${origin}/partners/auth/confirm?token_hash=${encodeURIComponent(link.properties.hashed_token)}&type=signup`,
  })
  await flushAdminNotifications()

  redirect(`/partners/verify?email=${encodeURIComponent(email)}`)
}

export async function partnerSignIn(
  _prev: PartnerFormState,
  formData: FormData
): Promise<PartnerFormState> {
  const { ip } = await context()
  const email = str(formData, "email").toLowerCase()
  const password = String(formData.get("password") ?? "")
  if (!EMAIL.test(email) || !password) return { status: "error", code: "invalidInput" }
  if (limited(`signin:${ip}:${email}`, 10)) return { status: "error", code: "rateLimited" }

  const supabase = await createServerSupabase()
  const { data, error } = await supabase.auth.signInWithPassword({ email, password })
  if (error || !data.user) {
    if (error && /not confirmed/i.test(error.message)) {
      return { status: "error", code: "unverified", email }
    }
    return { status: "error", code: "invalidCredentials" }
  }

  const { data: portal } = await supabase.rpc("affiliate_portal")
  const profile = (portal as { profile?: { email_verified?: boolean } } | null)?.profile
  if (!profile) {
    await supabase.auth.signOut({ scope: "local" })
    return { status: "error", code: "notPartner" }
  }
  if (!profile.email_verified && !data.user.email_confirmed_at) {
    await supabase.auth.signOut({ scope: "local" })
    return { status: "error", code: "unverified", email }
  }

  redirect("/partners")
}

export async function partnerSignOut() {
  const supabase = await createServerSupabase()
  await supabase.auth.signOut({ scope: "local" })
  redirect("/partners/login")
}

/** Look up a partner by email under the service key (never revealed to the caller). */
const partnerByEmail = async (email: string) => {
  const admin = createAdminClient()
  const { data } = await admin
    .from("affiliates")
    .select("user_id, locale, email_verified_at")
    .eq("email", email)
    .maybeSingle()
  return data as { user_id: string; locale: "en" | "ar"; email_verified_at: string | null } | null
}

/** Send the confirmation link again. Answers "sent" whether or not the address is a partner's. */
export async function partnerResend(
  _prev: PartnerFormState,
  formData: FormData
): Promise<PartnerFormState> {
  const { ip, origin } = await context()
  const email = str(formData, "email").toLowerCase()
  if (!EMAIL.test(email)) return { status: "error", code: "invalidInput" }
  if (limited(`resend:${ip}:${email}`, 3)) return { status: "error", code: "rateLimited" }

  const partner = await partnerByEmail(email)
  if (partner && !partner.email_verified_at) {
    const admin = createAdminClient()
    const { data: link } = await admin.auth.admin.generateLink({ type: "magiclink", email })
    const token = link?.properties?.hashed_token
    if (token) {
      await sendPartnerEmail({
        kind: "verify",
        to: email,
        locale: partner.locale,
        link: `${origin}/partners/auth/confirm?token_hash=${encodeURIComponent(token)}&type=magiclink`,
      })
    }
  }
  return { status: "sent", email }
}

/** Forgotten password. Answers "sent" whatever the address, so it reveals no partner. */
export async function partnerForgot(
  _prev: PartnerFormState,
  formData: FormData
): Promise<PartnerFormState> {
  const { ip, origin } = await context()
  const email = str(formData, "email").toLowerCase()
  if (!EMAIL.test(email)) return { status: "error", code: "invalidInput" }
  if (limited(`forgot:${ip}:${email}`, 5)) return { status: "error", code: "rateLimited" }

  const partner = await partnerByEmail(email)
  if (partner) {
    const admin = createAdminClient()
    const { data: link } = await admin.auth.admin.generateLink({ type: "recovery", email })
    const token = link?.properties?.hashed_token
    if (token) {
      await sendPartnerEmail({
        kind: "reset",
        to: email,
        locale: partner.locale,
        link: `${origin}/partners/auth/confirm?token_hash=${encodeURIComponent(token)}&type=recovery`,
      })
    }
  }
  return { status: "sent", email }
}

/** A new password, set by the session the recovery link opened. */
export async function partnerReset(
  _prev: PartnerFormState,
  formData: FormData
): Promise<PartnerFormState> {
  const password = String(formData.get("password") ?? "")
  const confirm = String(formData.get("confirm") ?? "")
  if (password.length < 10 || password.length > 200) {
    return { status: "error", code: "invalidInput", fields: { password: "password" } }
  }
  if (password !== confirm) return { status: "error", code: "passwordMismatch" }

  const supabase = await createServerSupabase()
  const {
    data: { user },
  } = await supabase.auth.getUser()
  if (!user) redirect("/partners/forgot")
  const { error } = await supabase.auth.updateUser({ password })
  if (error) {
    console.error("[partners:reset]", error.message)
    return { status: "error", code: "server" }
  }
  redirect("/partners")
}

/** A partner's own name, phone and payout details. */
export async function partnerUpdateProfile(
  _prev: PartnerFormState,
  formData: FormData
): Promise<PartnerFormState> {
  const fullName = str(formData, "fullName")
  const phone = normalizePhone(str(formData, "phone"))
  const bankName = str(formData, "bankName")
  const iban = normalizeIban(str(formData, "iban"))

  const fields: Record<string, string> = {}
  if (fullName.length < 2 || fullName.length > 120) fields.fullName = "fullName"
  if (!phone) fields.phone = "phone"
  if (bankName.length < 2 || bankName.length > 80) fields.bankName = "bankName"
  if (!iban) fields.iban = "iban"
  if (Object.keys(fields).length > 0) return { status: "error", code: "invalidInput", fields }

  const supabase = await createServerSupabase()
  const { error } = await supabase.rpc("affiliate_update_profile", {
    p_full_name: fullName,
    p_phone: phone,
    p_bank_name: bankName,
    p_iban: iban,
  })
  if (error) {
    console.error("[partners:profile]", error.message)
    return { status: "error", code: "server" }
  }
  revalidatePath("/partners")
  revalidatePath("/partners/profile")
  return { status: "saved" }
}
