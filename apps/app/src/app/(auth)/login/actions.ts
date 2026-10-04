"use server"

import { cookies, headers } from "next/headers"
import { redirect } from "next/navigation"
import { z } from "zod"

import { isLocale } from "@/i18n/config"
import { getPlatformAdmin } from "@/lib/admin"
import { requestOrigin } from "@/lib/env"
import { getOrgContext } from "@/lib/org"
import {
  LANGUAGE_COOKIE,
  THEME_COOKIE,
  isThemeChoice,
  safeReturnPath,
} from "@/lib/preferences"
import { createAdminClient } from "@/lib/supabase/admin"
import { isAdminHost, isDemoHost } from "@/lib/supabase/org-lookup"
import { createServerSupabase } from "@/lib/supabase/server"

export type LoginErrorCode =
  | "invalidInput"
  | "invalidCredentials"
  | "serviceUnavailable"
  | "wrongWorkspace"
  | "rateLimited"
  | "link"
  | "noAccess"
  | "server"

export type LoginState =
  | { status: "idle" }
  | { status: "sent" }
  | { status: "error"; code: LoginErrorCode }

const credentialsSchema = z.object({
  email: z.email().max(254),
  password: z.string().min(1).max(200),
})

const emailSchema = z.object({ email: z.email().max(254) })

/**
 * §15 requires rate limiting on login and magic-link requests. This is
 * best-effort and per instance, like the marketing site's lead form: enough to
 * stop a single browser or script hammering one account, not a substitute for
 * a shared store once there is real traffic to justify one.
 *
 * The bucket is the email AND the source IP together. An office is one building
 * behind one NAT address, so counting the IP alone locked the eleventh
 * colleague out of a workspace nobody had mistyped a password for; counting the
 * email alone would let anyone lock a known account out from anywhere. The pair
 * only fills up for one person signing in from one place.
 */
const WINDOW_MS = 15 * 60 * 1000
const MAX_ATTEMPTS = 10

/** The admin door's own ceiling, tighter than the office one. See the second
    bucket in signInPlatformAdmin for why it exists at all. */
const ADMIN_MAX_ATTEMPTS = 5

/** Bounded like the org cache: a script cycling addresses must not grow this
    map for the life of the process. */
const MAX_KEYS = 500

const attempts = new Map<string, number[]>()

/** The ceiling a stored bucket answers to. Eviction below must not judge an
    admin bucket by the customer ceiling, or a locked admin account at six
    attempts would look "under the limit" and be forgotten. */
const limitFor = (key: string) =>
  key.startsWith("admin:") ? ADMIN_MAX_ATTEMPTS : MAX_ATTEMPTS

const isRateLimited = (key: string, limit = MAX_ATTEMPTS) => {
  const now = Date.now()
  const recent = (attempts.get(key) ?? []).filter((at) => now - at < WINDOW_MS)
  if (recent.length >= limit) {
    attempts.set(key, recent)
    return true
  }

  // At capacity, shed only buckets that are cold or still under their own
  // ceiling. The old clear() here was a reset button: five hundred fresh
  // emails wiped every live lockout, including the one guarding an admin
  // account mid-attack. A bucket at or over its limit is the one doing its
  // job, so it is never the one evicted — and if every slot holds a live
  // lockout, the newcomer is turned away instead of the map forgetting.
  if (!attempts.has(key) && attempts.size >= MAX_KEYS) {
    for (const [stored, stamps] of attempts) {
      const live = stamps.filter((at) => now - at < WINDOW_MS)
      if (live.length < limitFor(stored)) attempts.delete(stored)
      if (attempts.size < MAX_KEYS) break
    }
    if (attempts.size >= MAX_KEYS) return true
  }

  recent.push(now)
  attempts.set(key, recent)
  return false
}

/** A protocol-relative "//evil.com" is a URL the browser would follow off-site. */
const safeNext = (value: FormDataEntryValue | null): string =>
  safeReturnPath(typeof value === "string" ? value : undefined)

/**
 * The admin host's arm of signIn. The reserved host resolves no organisation,
 * so there is no membership to check — the roster is the test instead:
 * platform_admins is read under the caller's own fresh session (the self-select
 * policy admits only their own row), and anyone the roster does not name is
 * signed straight back out with the same generic answer the workspace door
 * gives a wrong-workspace account, so this form reveals nothing about who
 * administers the platform.
 *
 * Password only, deliberately. The dev magic-link path mints a session through
 * the service key with no password at all, and the production one mails a link
 * that skips the password too — on this host either would be a second, weaker
 * door into the platform surface, so an emailed-link POST is refused with the
 * same words as a wrong password.
 */
const signInPlatformAdmin = async (ip: string, formData: FormData): Promise<LoginState> => {
  if (formData.get("mode") === "magicLink") {
    return { status: "error", code: "invalidCredentials" }
  }

  const parsed = credentialsSchema.safeParse({
    email: formData.get("email"),
    password: formData.get("password"),
  })
  if (!parsed.success) return { status: "error", code: "invalidInput" }
  if (isRateLimited(`password:${ip}:${parsed.data.email}`)) {
    return { status: "error", code: "rateLimited" }
  }

  // The shared bucket above pairs IP with email because an office is one NAT
  // address — a rationale that protects a customer building, not this door.
  // An attacker rotating exit addresses never fills the pair for an admin
  // account, so this arm also counts the email alone, and more tightly. The
  // answer on refusal is the same rateLimited the office door gives, so the
  // form still reveals nothing about who administers the platform. (Requiring
  // TOTP enrolment at sign-in was considered and rejected: the aal2 layout
  // gate owns that, and a login-time rule could lock the founder out
  // mid-enrolment.)
  if (isRateLimited(`admin:${parsed.data.email}`, ADMIN_MAX_ATTEMPTS)) {
    return { status: "error", code: "rateLimited" }
  }

  const supabase = await createServerSupabase()
  const { data, error } = await supabase.auth.signInWithPassword(parsed.data)
  if (error || !data.user) {
    // Same honesty as the workspace door: an unreachable auth service is not a
    // wrong password, so it is not reported as one.
    if (error && (error.status === 0 || error.status === undefined || /abort|time.?out|fetch failed/i.test(error.message ?? "")))
      return { status: "error", code: "serviceUnavailable" }
    return { status: "error", code: "invalidCredentials" }
  }

  const admin = await getPlatformAdmin()
  if (!admin) {
    await supabase.auth.signOut()
    return { status: "error", code: "wrongWorkspace" }
  }

  // Back to where the admin was going (the field map from a phone's home
  // screen), or / — which the host rewrite lands on /admin. Either way the
  // layout enforces 2FA enrolment or step-up before anything renders. No users
  // row to reconcile: a platform admin holds no org identity, which is why
  // this branch exists.
  redirect(safeNext(formData.get("next")))
}

export async function signIn(_previous: LoginState, formData: FormData): Promise<LoginState> {
  const requestHeaders = await headers()
  const ip = (requestHeaders.get("x-forwarded-for") ?? "unknown").split(",")[0].trim()
  const next = safeNext(formData.get("next"))
  const mode = formData.get("mode")

  // The reserved admin host, decided the same way requestOrigin decides it:
  // x-forwarded-host first, then Host, because an action render's own Host is
  // the server's binding, not the address the browser dialled. Everything past
  // this line is the customer path, byte for byte as it was.
  if (isAdminHost(requestHeaders.get("x-forwarded-host") ?? requestHeaders.get("host"))) {
    return signInPlatformAdmin(ip, formData)
  }

  // The demo host has no password door at all (0046): its page renders the
  // role picker, and a hand-made POST to this action is refused the same way
  // a wrong password is, so it can never become a way into the demo template.
  if (isDemoHost(requestHeaders.get("x-forwarded-host") ?? requestHeaders.get("host"))) {
    return { status: "error", code: "invalidCredentials" }
  }

  const org = await getOrgContext()
  if (!org) return { status: "error", code: "server" }

  if (mode === "magicLink") {
    const parsed = emailSchema.safeParse({ email: formData.get("email") })
    if (!parsed.success) return { status: "error", code: "invalidInput" }
    if (isRateLimited(`magic:${ip}:${parsed.data.email}`)) {
      return { status: "error", code: "rateLimited" }
    }

    /*
     * DEVELOPMENT NEVER SENDS MAIL.
     *
     * Every address in the demo office is fictional (@almanara.om, @example.om,
     * @mail.om), so each magic-link request made while testing became a hard
     * bounce at Supabase — enough of them to earn a warning that the project's
     * sending privileges could be restricted. A bounce rate is scored against
     * the PROJECT, so testing here can cost the real product its ability to
     * mail real customers.
     *
     * So outside production the link is MINTED and written to the server log
     * instead of sent. admin.generateLink returns the action link without
     * dispatching anything, so the flow stays fully testable — copy the URL out
     * of the terminal — while nothing leaves the building. Production is
     * untouched and still sends normally.
     */
    if (process.env.NODE_ENV !== "production") {
      try {
        const admin = createAdminClient()
        const { data, error: mintErr } = await admin.auth.admin.generateLink({
          type: "magiclink",
          email: parsed.data.email,
        })
        if (mintErr) {
          console.error("[auth:magic-link:dev-mint]", mintErr.message)
        } else {
          console.info(
            "[auth:magic-link:dev] no email sent. Open this to sign in as " +
              parsed.data.email +
              ":\n" +
              (data?.properties?.action_link ?? "(no link returned)")
          )
        }
      } catch (err) {
        console.error("[auth:magic-link:dev-mint]", (err as Error).message)
      }
      // The same answer the real path gives, so the UI is identical in dev.
      return { status: "sent" }
    }

    const supabase = await createServerSupabase()
    const { error } = await supabase.auth.signInWithOtp({
      email: parsed.data.email,
      options: {
        emailRedirectTo: `${requestOrigin(requestHeaders)}/auth/callback?next=${encodeURIComponent(next)}`,
        // Portal users arrive through an invitation (§8.12). A magic link must
        // never mint an account for an address nobody invited.
        shouldCreateUser: false,
      },
    })

    if (error) {
      console.error("[auth:magic-link]", org.slug, error.message)
      return { status: "error", code: "server" }
    }

    // The same answer whether or not the address exists: anything else turns
    // this form into a way to test who a client's tenants are.
    return { status: "sent" }
  }

  const parsed = credentialsSchema.safeParse({
    email: formData.get("email"),
    password: formData.get("password"),
  })
  if (!parsed.success) return { status: "error", code: "invalidInput" }
  if (isRateLimited(`password:${ip}:${parsed.data.email}`)) {
    return { status: "error", code: "rateLimited" }
  }

  const supabase = await createServerSupabase()
  const { data, error } = await supabase.auth.signInWithPassword(parsed.data)
  if (error || !data.user) {
    /* A hung or unreachable auth service is not the person's fault: the
       fail-fast ceiling in lib/supabase/server.ts surfaces it as a status-0 /
       aborted fetch, and telling that person "wrong password" would send them
       into a reset spiral during an outage. Name the truth instead. */
    if (error && (error.status === 0 || error.status === undefined || /abort|time.?out|fetch failed/i.test(error.message ?? "")))
      return { status: "error", code: "serviceUnavailable" }
    return { status: "error", code: "invalidCredentials" }
  }

  // A referral partner's account (0047) is never a door into an office, even
  // one that would otherwise let it in: it is signed straight back out with
  // the same words a stranger's account gets.
  if (data.user.app_metadata?.affiliate === true) {
    await supabase.auth.signOut()
    return { status: "error", code: "wrongWorkspace" }
  }

  const { data: profile } = await supabase
    .from("users")
    .select("org_id, is_active")
    .eq("id", data.user.id)
    .maybeSingle()

  // §15: the workspace is the one the host resolved to. One browser can hold
  // valid sessions for several offices, and a session for another office is
  // not a session here.
  if (!profile || profile.org_id !== org.id || !profile.is_active) {
    // A landlord or tenant has no public.users row (§2 levels 3 and 4): they
    // are reached through portal_user_id, not the users table — the same
    // fallback the magic-link callback makes, because an invited portal user
    // who chose a password signs in through THIS path and is otherwise told,
    // wrongly, that they belong to a different workspace. The reads run under
    // the caller's RLS, which admits only their own row in this org.
    const [{ data: tenant }, { data: owner }] = await Promise.all([
      supabase
        .from("tenants")
        .select("id")
        .eq("portal_user_id", data.user.id)
        .eq("org_id", org.id)
        .is("deleted_at", null)
        .maybeSingle(),
      supabase
        .from("owners")
        .select("id")
        .eq("portal_user_id", data.user.id)
        .eq("org_id", org.id)
        .is("deleted_at", null)
        .maybeSingle(),
    ])
    // Honour a portal deep link's next= only inside that portal; anything
    // else lands at the portal root, mirroring the callback.
    if (tenant) redirect(next === "/portal" || next.startsWith("/portal/") ? next : "/portal")
    if (owner) redirect(next === "/owner" || next.startsWith("/owner/") ? next : "/owner")
    // 0062: a developer's login has no row it may read directly; the door
    // built for it answers for auth.uid() alone, and the host decides the office.
    const { data: devHome } = await supabase.rpc("developer_portal_home")
    const isDeveloper = Boolean(
      (devHome as { developers?: { org_id: string }[] } | null)?.developers?.some((d) => d.org_id === org.id)
    )
    if (isDeveloper) redirect(next === "/developer" || next.startsWith("/developer?") ? next : "/developer")

    await supabase.auth.signOut()
    return { status: "error", code: "wrongWorkspace" }
  }

  // The login page's preference controls can only write cookies — there is no
  // signed-in user to write a row for yet. Now there is, and the cookie is the
  // freshest explicit choice this person was just looking at, so copy it into
  // the users row. Resolution is row-first (i18n/locale.ts,
  // lib/theme-preference.ts): without this reconciliation a row carrying an
  // older choice from another device wins on the next request and the whole UI
  // flips language/theme between renders. last_seen_at rides along so the Team
  // list reflects sign-ins, not only preference writes. Best-effort like the
  // preference actions: a read-only organisation (§11) must not fail a
  // sign-in over it.
  const jar = await cookies()
  const cookieLanguage = jar.get(LANGUAGE_COOKIE)?.value
  const cookieTheme = jar.get(THEME_COOKIE)?.value
  const reconciled: Record<string, string> = {
    last_seen_at: new Date().toISOString(),
  }
  if (isLocale(cookieLanguage)) reconciled.language = cookieLanguage
  if (isThemeChoice(cookieTheme)) reconciled.theme = cookieTheme

  const { error: reconcileError } = await supabase
    .from("users")
    .update(reconciled)
    .eq("id", data.user.id)
  if (reconcileError) {
    console.error("[auth:sign-in]", org.slug, reconcileError.message)
  }

  // 0066: the sign-in itself, counted for Lucent's quiet account-review flags
  // (heavy use of an account that is nearly all archived). Best-effort: a
  // database without it, or any failure, never stands in a sign-in's way.
  const { error: signInEventError } = await supabase.rpc("record_sign_in")
  if (signInEventError && signInEventError.code !== "PGRST202") {
    console.error("[auth:sign-in:event]", org.slug, signInEventError.message)
  }

  // §16 step-up: the password put the session at aal1. If this account holds a
  // verified TOTP factor, nextLevel reads "aal2" while currentLevel is still
  // "aal1" — divert to the challenge before landing them. A user with no factor
  // reads aal1/aal1 and proceeds untouched (enforcement for required roles lives
  // at the surfaces they reach, so no one is ever locked out here).
  const { data: aal } = await supabase.auth.mfa.getAuthenticatorAssuranceLevel()
  if (aal && aal.currentLevel === "aal1" && aal.nextLevel === "aal2") {
    redirect(`/two-factor?next=${encodeURIComponent(next)}`)
  }

  redirect(next)
}


/**
 * The Google door (founder). Same server-action grammar as the rest of the
 * form: ask Supabase for the provider URL and redirect the browser to it —
 * the PKCE verifier cookie is written by the server client on the way out,
 * and /auth/callback exchanges the code exactly as it always has. Gated on
 * AUTH_GOOGLE so the button cannot exist before the provider is configured
 * in the Supabase dashboard.
 */
export const signInWithGoogle = async (formData: FormData) => {
  if (process.env.AUTH_GOOGLE !== "1") redirect("/login")
  const rawNext = String(formData.get("next") ?? "/")
  const next = rawNext.startsWith("/") && !rawNext.startsWith("//") ? rawNext : "/"
  const supabase = await createServerSupabase()
  const { headers } = await import("next/headers")
  const { requestOrigin } = await import("@/lib/env")
  const origin = requestOrigin(await headers())
  const { data, error } = await supabase.auth.signInWithOAuth({
    provider: "google",
    options: {
      redirectTo: origin + "/auth/callback?next=" + encodeURIComponent(next),
    },
  })
  if (error || !data.url) redirect("/login?error=server")
  redirect(data.url)
}
