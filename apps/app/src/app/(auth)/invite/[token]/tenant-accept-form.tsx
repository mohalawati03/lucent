"use client"

import { useActionState } from "react"
import { useTranslations } from "next-intl"

import { acceptTenantInvitation, type AcceptState } from "@/app/(auth)/invite/actions"
import { AuthField, AuthLiveRegion, AuthNotice } from "@/components/auth/auth-parts"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"

const initial: AcceptState = { status: "idle" }

/**
 * Where an invited tenant enters their portal (§10, §15). No password and no
 * name field: a tenant is passwordless (they arrive by magic link), and their
 * name is already on file with the office. The email is fixed to the invited
 * address and shown read-only — redemption binds to it. One button, because the
 * invitation link they followed was the whole of the consent.
 */
export const TenantAcceptForm = ({ token, email }: { token: string; email: string }) => {
  const t = useTranslations("invite")
  const tTenant = useTranslations("portal.tenant.invite.accept")
  const [state, action, pending] = useActionState(acceptTenantInvitation, initial)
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
        {pending ? tTenant("submitting") : tTenant("submit")}
      </Button>
    </form>
  )
}
