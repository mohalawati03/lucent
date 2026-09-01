"use server"

import {
  consumeRecoveryCode,
  enrollTotp,
  mintRecoveryCodes,
  stepUpWithAnyFactor,
  unenrollFactor,
  verifyEnrollment,
  type MfaResult,
  type TotpEnrollment,
  type AssuranceLevel,
} from "@/lib/auth/mfa"
import { createServerSupabase } from "@/lib/supabase/server"

/**
 * The server-action surface the enrolment screen and the admin/step-up blocks
 * call. Every wrapper here CONSUMES the CORE mfa.ts library — this file adds no
 * MFA logic of its own, only the "is there a session at all" gate and the
 * "use server" boundary that lets the stepped-up cookie persist (a server
 * component's cookie writes are swallowed; a server action's are kept).
 *
 * The gate is deliberately light. A platform admin has NO public.users row, so
 * requireSessionUser() would bounce them to /login and they could never enrol —
 * yet a platform admin is exactly who MUST enrol. Supabase already scopes every
 * mfa.* call and every recovery RPC to auth.uid(), so the only thing this layer
 * has to prove is that a verified Supabase session exists. Nothing here is ever
 * logged.
 */
async function hasSession(): Promise<boolean> {
  const supabase = await createServerSupabase()
  const {
    data: { user },
  } = await supabase.auth.getUser()
  return Boolean(user)
}

const noSession = <T>(): MfaResult<T> => ({ ok: false, error: "unauthenticated" })

/** Begin TOTP enrolment: returns the QR + manual secret for the authenticator. */
export async function beginTotpEnrollment(): Promise<MfaResult<TotpEnrollment>> {
  if (!(await hasSession())) return noSession()
  return enrollTotp()
}

/** Confirm the freshly enrolled factor with its first code; raises the session to aal2. */
export async function activateTotpFactor(
  factorId: string,
  code: string
): Promise<MfaResult<{ level: AssuranceLevel }>> {
  if (!(await hasSession())) return noSession()
  return verifyEnrollment(factorId, code)
}

/** Step this session up to aal2 against the account's verified factor (challenge path). */
export async function stepUpWithCode(
  code: string
): Promise<MfaResult<{ level: AssuranceLevel }>> {
  if (!(await hasSession())) return noSession()
  return stepUpWithAnyFactor(code)
}

/** Remove a factor. Supabase requires aal2 to drop a verified one (the re-auth to remove). */
export async function removeTotpFactor(factorId: string): Promise<MfaResult<null>> {
  if (!(await hasSession())) return noSession()
  return unenrollFactor(factorId)
}

/** Mint a fresh set of single-use recovery codes, returned in the clear exactly once. */
export async function mintRecoveryCodesAction(): Promise<MfaResult<string[]>> {
  if (!(await hasSession())) return noSession()
  return mintRecoveryCodes()
}

/** Consume one recovery code (the lost-authenticator path). Does NOT itself grant aal2. */
export async function consumeRecoveryCodeAction(code: string): Promise<MfaResult<boolean>> {
  if (!(await hasSession())) return noSession()
  return consumeRecoveryCode(code)
}
