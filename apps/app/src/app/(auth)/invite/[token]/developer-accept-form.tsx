"use client"

import { useActionState } from "react"
import { useTranslations } from "next-intl"

import { acceptDeveloperInvitation, type AcceptState } from "@/app/(auth)/invite/actions"
import { AuthField, AuthLiveRegion, AuthNotice } from "@/components/auth/auth-parts"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"

const initial: AcceptState = { status: "idle" }

/**
 * Where a developer's invited person takes their login (0062). Passwordless,
 * like the other portals: the link they followed was the consent, and the
 * address is fixed to the one the office invited.
 */
export const DeveloperAcceptForm = ({ token, email }: { token: string; email: string }) => {
  const t = useTranslations("invite")
  const tDeveloper = useTranslations("portal.developer.invite")
  const [state, action, pending] = useActionState(acceptDeveloperInvitation, initial)
  const message = state.status === "error" ? t(`errors.${state.code}`) : null

  return (
    <form action={action} className="flex flex-col gap-5">
      <AuthLiveRegion message={message} />
      <input type="hidden" name="token" value={token} />
      {message && <AuthNotice tone="error">{message}</AuthNotice>}
      <AuthField id="email" label={t("email")}>
        <Input id="email" type="email" value={email} readOnly disabled dir="ltr" inputSize="xl" />
      </AuthField>
      <Button type="submit" size="xl" loading={pending} className="w-full">
        {pending ? tDeveloper("submitting") : tDeveloper("submit")}
      </Button>
    </form>
  )
}
