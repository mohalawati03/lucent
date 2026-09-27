"use client"

import { useActionState } from "react"
import { useTranslations } from "next-intl"

import { AuthField, AuthNotice } from "@/components/auth/auth-parts"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"

import { partnerUpdateProfile, type PartnerFormState } from "../../actions"

type Profile = { full_name: string; phone: string; bank_name: string; iban: string }

export const ProfileForm = ({ profile }: { profile: Profile }) => {
  const t = useTranslations("partners")
  const [state, action, pending] = useActionState(partnerUpdateProfile, { status: "idle" } as PartnerFormState)
  const fields = state.status === "error" ? (state.fields ?? {}) : {}
  const fieldError = (name: string) => (fields[name] ? t(`fieldErrors.${fields[name]}`) : null)

  const field = (
    name: "fullName" | "phone" | "bankName" | "iban",
    value: string,
    ltr = false
  ) => (
    <AuthField id={`profile-${name}`} label={t(`fields.${name}`)}>
      <Input
        id={`profile-${name}`}
        name={name}
        defaultValue={value}
        dir={ltr ? "ltr" : undefined}
        required
        inputSize="xl"
        aria-invalid={!!fieldError(name) || undefined}
      />
      {fieldError(name) ? <p className="text-xs text-destructive-ink">{fieldError(name)}</p> : null}
    </AuthField>
  )

  return (
    <form action={action} className="flex flex-col gap-4">
      {state.status === "saved" ? <AuthNotice tone="sent" announce>{t("profile.saved")}</AuthNotice> : null}
      {state.status === "error" && state.code !== "invalidInput" ? (
        <AuthNotice tone="error" announce>{t(`errors.${state.code}`)}</AuthNotice>
      ) : null}
      {field("fullName", profile.full_name)}
      {field("phone", profile.phone, true)}
      {field("bankName", profile.bank_name)}
      {field("iban", profile.iban, true)}
      <Button type="submit" size="xl" disabled={pending} className="self-start">
        {pending ? t("profile.saving") : t("profile.save")}
      </Button>
    </form>
  )
}
