import { createServerSupabase } from "@/lib/supabase/server"

/**
 * The shared server-side MFA library (spec §16 auth).
 *
 * Thin, typed wrappers over supabase.auth.mfa plus the recovery-code RPCs from
 * migration 0029. Everything here is SERVER-only: enroll / challenge / verify /
 * unenroll mutate and refresh the session, and @supabase/ssr can only persist
 * the stepped-up cookie from a SERVER ACTION or a ROUTE HANDLER — a server
 * component's cookie writes are swallowed (see lib/supabase/server.ts). The pure
 * reads (getAssuranceLevel, listFactors) work anywhere.
 *
 * Nothing here ever logs a code, a secret, a QR payload or a recovery code.
 */

export type AssuranceLevel = "aal1" | "aal2"

export type AssuranceState = {
  /** The level this session currently holds. */
  current: AssuranceLevel
  /** The level the session COULD reach — 'aal2' iff a verified factor exists. */
  next: AssuranceLevel
}

export type TotpEnrollment = {
  factorId: string
  /** An <svg> string for the authenticator QR — render as-is, never log. */
  qrCodeSvg: string
  /** The base32 secret, for manual entry when a camera is unavailable. */
  secret: string
  /** The otpauth:// URI the QR encodes. */
  uri: string
}

export type EnrolledFactor = {
  id: string
  friendlyName: string | null
  /** "verified" once a code has been confirmed; "unverified" while pending. */
  status: "verified" | "unverified"
  createdAt: string
}

export type MfaResult<T> = { ok: true; data: T } | { ok: false; error: string }

/**
 * The caller's current and next assurance level. A pure read of the verified
 * session — the browser cannot forge it. `next === "aal2"` while
 * `current === "aal1"` is the signal that a verified TOTP factor exists and the
 * session must still be stepped up (the login-challenge trigger).
 */
export async function getAssuranceLevel(): Promise<AssuranceState> {
  const supabase = await createServerSupabase()
  const { data, error } = await supabase.auth.mfa.getAuthenticatorAssuranceLevel()
  if (error || !data) return { current: "aal1", next: "aal1" }
  return {
    current: (data.currentLevel as AssuranceLevel | null) ?? "aal1",
    next: (data.nextLevel as AssuranceLevel | null) ?? "aal1",
  }
}

/** Whether this session has cleared the second factor (aal2). */
export async function isStepUpSatisfied(): Promise<boolean> {
  return (await getAssuranceLevel()).current === "aal2"
}

/**
 * Whether the caller has a verified TOTP factor at all (regardless of whether
 * THIS session has stepped up). Used to decide if a login must divert to the
 * challenge, and whether an enrolment screen shows "add" or "manage".
 */
export async function hasVerifiedFactor(): Promise<boolean> {
  const factors = await listFactors()
  return factors.some((f) => f.status === "verified")
}

/** Every TOTP factor on the account, verified or still pending. */
export async function listFactors(): Promise<EnrolledFactor[]> {
  const supabase = await createServerSupabase()
  const { data, error } = await supabase.auth.mfa.listFactors()
  if (error || !data) return []
  // `data.totp` is the verified set; `data.all` includes unverified drafts.
  const all = data.all ?? []
  return all
    .filter((f) => f.factor_type === "totp")
    .map((f) => ({
      id: f.id,
      friendlyName: f.friendly_name ?? null,
      status: f.status === "verified" ? "verified" : "unverified",
      createdAt: f.created_at,
    }))
}

/**
 * Begin TOTP enrolment: returns the QR + manual secret for the user to add to
 * their authenticator. The factor is UNVERIFIED until verifyEnrollment() below
 * confirms a code, so an abandoned enrolment never grants a second factor. A
 * random friendly name avoids Supabase's uniqueness constraint on re-enrol.
 */
export async function enrollTotp(friendlyName?: string): Promise<MfaResult<TotpEnrollment>> {
  const supabase = await createServerSupabase()
  const { data, error } = await supabase.auth.mfa.enroll({
    factorType: "totp",
    friendlyName: friendlyName ?? `authenticator-${Date.now()}`,
  })
  if (error || !data) return { ok: false, error: error?.message ?? "enroll_failed" }
  return {
    ok: true,
    data: {
      factorId: data.id,
      qrCodeSvg: data.totp.qr_code,
      secret: data.totp.secret,
      uri: data.totp.uri,
    },
  }
}

/**
 * Confirm a freshly-enrolled factor by verifying the first 6-digit code. On
 * success the factor becomes verified AND this session is raised to aal2, so the
 * stepped-up cookie MUST be persisted — call this only from a server action or a
 * route handler.
 */
export async function verifyEnrollment(
  factorId: string,
  code: string
): Promise<MfaResult<{ level: AssuranceLevel }>> {
  return stepUp(factorId, code)
}

/**
 * Step this session up to aal2 against an already-verified factor: challenge,
 * then verify the supplied code. This is the LOGIN-CHALLENGE path. Persists the
 * stepped-up cookie — server action / route handler only.
 */
export async function stepUp(
  factorId: string,
  code: string
): Promise<MfaResult<{ level: AssuranceLevel }>> {
  const supabase = await createServerSupabase()

  const digits = code.replace(/\s+/g, "")
  const { data: challenge, error: challengeError } = await supabase.auth.mfa.challenge({
    factorId,
  })
  if (challengeError || !challenge) {
    return { ok: false, error: challengeError?.message ?? "challenge_failed" }
  }

  const { error: verifyError } = await supabase.auth.mfa.verify({
    factorId,
    challengeId: challenge.id,
    code: digits,
  })
  if (verifyError) return { ok: false, error: verifyError.message }

  const level = (await getAssuranceLevel()).current
  return { ok: true, data: { level } }
}

/**
 * Step this session up against whichever verified TOTP factor the account holds
 * (the common case: exactly one). Convenience for the login challenge, where the
 * form does not carry a factor id.
 */
export async function stepUpWithAnyFactor(code: string): Promise<MfaResult<{ level: AssuranceLevel }>> {
  const factors = await listFactors()
  const verified = factors.find((f) => f.status === "verified")
  if (!verified) return { ok: false, error: "no_factor" }
  return stepUp(verified.id, code)
}

/**
 * Remove a factor. Supabase requires the session to be at aal2 to unenroll a
 * verified factor, which is the "re-auth to remove" the spec asks for — the UI
 * routes an aal1 user through the challenge first. Removing an unverified draft
 * (an abandoned enrolment) needs no step-up.
 */
export async function unenrollFactor(factorId: string): Promise<MfaResult<null>> {
  const supabase = await createServerSupabase()
  const { error } = await supabase.auth.mfa.unenroll({ factorId })
  if (error) return { ok: false, error: error.message }
  return { ok: true, data: null }
}

// ── recovery codes (migration 0029) ─────────────────────────────────────────

/**
 * Mint a fresh set of single-use recovery codes, returning the RAW codes exactly
 * once. Only their hashes are stored server-side; the plaintext is never
 * persisted and must be shown to the user now or not at all. Never logged.
 */
export async function mintRecoveryCodes(): Promise<MfaResult<string[]>> {
  const supabase = await createServerSupabase()
  const { data, error } = await supabase.rpc("mint_recovery_codes")
  if (error) return { ok: false, error: error.message }
  const codes = Array.isArray(data) ? (data as string[]) : []
  return { ok: true, data: codes }
}

/**
 * Consume one recovery code (the lost-authenticator path). Returns whether the
 * code matched an unused code of the CALLER's. Note: a successful consume does
 * NOT itself raise the session to aal2 — only mfa.verify does — so the caller
 * uses a true result to admit the user to a re-enrolment flow, not to treat the
 * session as stepped up. Runs at aal1 by design.
 */
export async function consumeRecoveryCode(code: string): Promise<MfaResult<boolean>> {
  const supabase = await createServerSupabase()
  const { data, error } = await supabase.rpc("consume_recovery_code", {
    p_code: code.replace(/\s+/g, ""),
  })
  if (error) return { ok: false, error: error.message }
  return { ok: true, data: data === true }
}
