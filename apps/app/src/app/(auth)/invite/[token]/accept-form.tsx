"use client"

import { useActionState } from "react"
import { useTranslations } from "next-intl"

import { acceptInvitation, type AcceptState } from "@/app/(auth)/invite/actions"
import { AuthField, AuthLiveRegion, AuthNotice } from "@/components/auth/auth-parts"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"

const initial: AcceptState = { status: "idle" }

/**
 * Where an invited colleague sets their name and a password (§8.12, §15). The
 * email is fixed to the invited address and shown read-only — redemption binds
 * to it, so it is not the invitee's to change.
 */
export const AcceptForm = ({ token, email }: { token: string; email: string }) => {
  const t = useTranslations("invite")
  const [state, action, pending] = useActionState(acceptInvitation, initial)
  const message = state.status === "error" ? t(`errors.${state.code}`) : null

  return (
    <form action={action} className="flex flex-col gap-5">
      <AuthLiveRegion message={message} />
      <input type="hidden" name="token" value={token} />

      {message && <AuthNotice tone="error">{message}</AuthNotice>}

      <div className="flex flex-col gap-4">
        <AuthField id="email" label={t("email")}>
          <Input id="email" type="email" value={email} readOnly disabled dir="ltr" inputSize="xl" />
        </AuthField>

        <AuthField id="name" label={t("name")}>
          <Input id="name" name="name" inputSize="xl" autoComplete="name" required autoFocus />
        </AuthField>

        <AuthField id="password" label={t("password")} hint={t("passwordHint")}>
          <Input
            id="password"
            name="password"
            type="password"
            inputSize="xl"
            autoComplete="new-password"
            minLength={8}
            required
            dir="ltr"
            aria-describedby="password-hint"
          />
        </AuthField>
      </div>

      <Button type="submit" size="xl" loading={pending} className="w-full">
        {pending ? t("submitting") : t("submit")}
      </Button>
    </form>
  )
}
