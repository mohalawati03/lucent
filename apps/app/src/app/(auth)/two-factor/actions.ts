"use server"

import { redirect } from "next/navigation"

import { consumeRecoveryCode, stepUpWithAnyFactor } from "@/lib/auth/mfa"
import { safeReturnPath } from "@/lib/preferences"

export type ChallengeErrorCode = "codeInvalid" | "recoveryInvalid" | "server"

export type ChallengeState =
  | { status: "idle" }
  | { status: "error"; code: ChallengeErrorCode }

const safeNext = (value: FormDataEntryValue | null): string =>
  safeReturnPath(typeof value === "string" ? value : undefined)

/**
 * The login-time step-up (spec §16). After email+password a user with a verified
 * TOTP factor is diverted here; this action clears the second factor and lands
 * them where they were headed.
 *
 * Two modes. A 6-digit authenticator code steps the session up to aal2 through
 * mfa.verify and redirects to `next`. A recovery code CANNOT itself mint an aal2
 * token — only mfa.verify does — so a valid recovery code instead routes the
 * user to the security screen to enrol a fresh factor (verifying which is what
 * raises them to aal2). This is the honest lost-authenticator path, never a dead
 * end. redirect() throws, so a returned state only ever describes a failure.
 */
export async function verifyChallenge(
  _previous: ChallengeState,
  formData: FormData
): Promise<ChallengeState> {
  const next = safeNext(formData.get("next"))
  const mode = formData.get("mode")
  const code = String(formData.get("code") ?? "").trim()

  if (mode === "recovery") {
    const res = await consumeRecoveryCode(code)
    if (!res.ok) return { status: "error", code: "server" }
    if (!res.data) return { status: "error", code: "recoveryInvalid" }
    redirect(`/settings/security?recovered=1&next=${encodeURIComponent(next)}`)
  }

  const res = await stepUpWithAnyFactor(code)
  if (!res.ok) return { status: "error", code: "codeInvalid" }

  redirect(next)
}
