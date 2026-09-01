"use client"

import { useActionState, useState } from "react"
import { useTranslations } from "next-intl"

import { AuthField, AuthLiveRegion, AuthNotice } from "@/components/auth/auth-parts"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"

import { verifyChallenge, type ChallengeState } from "./actions"

/**
 * The step-up form shown between password and workspace. Defaults to the 6-digit
 * authenticator code; a link swaps in the recovery-code field for a lost device.
 * The mode rides in a hidden input so the one server action can tell them apart.
 * The code field is remounted on toggle (via key) so a half-typed value never
 * carries between the two very different inputs. Latin digits, dir="ltr".
 *
 * The code field is the one control in the product that is deliberately BIG:
 * six digits copied from a phone, at 24px with wide tracking, centred, so a
 * fifty-five-year-old owner reading a small screen in the other hand can see
 * what they have typed without leaning in. Everything else on this card is the
 * app's ordinary furniture.
 */
export function ChallengeForm({
  next,
  gateContext,
}: {
  next: string
  /** Why the step-up happened, when an owner-gated tab is what asked for it. */
  gateContext: string | null
}) {
  const t = useTranslations("twoFactor")
  const [state, formAction, pending] = useActionState<ChallengeState, FormData>(verifyChallenge, {
    status: "idle",
  })
  const [recovery, setRecovery] = useState(false)

  const message =
    state.status === "error"
      ? state.code === "recoveryInvalid"
        ? t("errors.recoveryInvalid")
        : state.code === "server"
          ? t("errors.server")
          : t("errors.codeInvalid")
      : null

  return (
    <form action={formAction} className="flex flex-col gap-5">
      <AuthLiveRegion message={message} />
      <input type="hidden" name="next" value={next} />
      <input type="hidden" name="mode" value={recovery ? "recovery" : "totp"} />

      {gateContext && (
        <p className="rounded-lg bg-brand-wash px-3.5 py-3 text-sm text-brand-ink">{gateContext}</p>
      )}

      {message && <AuthNotice tone="error">{message}</AuthNotice>}

      {!recovery ? (
        <AuthField id="code" label={t("codeLabel")}>
          <Input
            key="totp"
            id="code"
            name="code"
            inputSize="xl"
            dir="ltr"
            inputMode="numeric"
            autoComplete="one-time-code"
            maxLength={6}
            required
            autoFocus
            placeholder="000000"
            className="h-14 text-center font-mono text-2xl tracking-[0.4em]"
          />
        </AuthField>
      ) : (
        <AuthField id="code" label={t("recoveryLabel")} hint={t("recoveryChallengeHint")}>
          <Input
            key="recovery"
            id="code"
            name="code"
            inputSize="xl"
            dir="ltr"
            autoComplete="one-time-code"
            required
            autoFocus
            aria-describedby="code-hint"
            className="text-center font-mono tracking-wider"
          />
        </AuthField>
      )}

      <div className="flex flex-col gap-3">
        <Button type="submit" size="xl" loading={pending} className="w-full">
          {pending ? t("verifying") : t("verify")}
        </Button>
        <Button
          type="button"
          variant="ghost"
          size="lg"
          className="w-full font-normal text-muted-foreground"
          onClick={() => setRecovery((value) => !value)}
        >
          {recovery ? t("backToCode") : t("useRecovery")}
        </Button>
      </div>
    </form>
  )
}
