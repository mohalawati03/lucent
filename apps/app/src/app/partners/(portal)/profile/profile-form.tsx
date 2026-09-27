"use client"

import { useActionState, useEffect, useRef } from "react"
import { useTranslations } from "next-intl"
import { toast } from "sonner"

import { Button } from "@/components/ui/button"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"

import { partnerUpdateProfile, type PartnerFormState } from "../../actions"

type Profile = { full_name: string; phone: string; bank_name: string; iban: string }

/**
 * The partner's editable details, in the settings surface's own dress — the
 * staff profile form's flat card, its label-over-field rows two to a line,
 * the product's Save button and one toast per save — so the partner's
 * details page and an office manager's are the same kind of page.
 */
export const ProfileForm = ({ profile }: { profile: Profile }) => {
  const t = useTranslations("partners")
  const [state, action, pending] = useActionState(partnerUpdateProfile, {
    status: "idle",
  } as PartnerFormState)
  const fields = state.status === "error" ? (state.fields ?? {}) : {}
  const fieldError = (name: string) => (fields[name] ? t(`fieldErrors.${fields[name]}`) : null)
  const formError =
    state.status === "error" && state.code !== "invalidInput" ? t(`errors.${state.code}`) : null

  // One toast per save: each successful submit returns a new state object.
  const handled = useRef<PartnerFormState | null>(null)
  useEffect(() => {
    if (state.status !== "saved" || handled.current === state) return
    handled.current = state
    toast.success(t("profile.saved"))
  }, [state, t])

  const field = (
    name: "fullName" | "phone" | "bankName" | "iban",
    value: string,
    options: { ltr?: boolean; autoComplete?: string; hint?: boolean } = {}
  ) => {
    const error = fieldError(name)
    return (
      <div className="flex flex-col gap-1.5">
        <Label htmlFor={`profile-${name}`}>{t(`fields.${name}`)}</Label>
        <Input
          id={`profile-${name}`}
          name={name}
          defaultValue={value}
          dir={options.ltr ? "ltr" : undefined}
          autoComplete={options.autoComplete}
          required
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? `profile-${name}-error` : undefined}
        />
        {error ? (
          <p id={`profile-${name}-error`} role="alert" className="text-xs text-destructive-ink">
            {error}
          </p>
        ) : options.hint ? (
          <p className="text-xs text-muted-foreground">{t(`hints.${name}`)}</p>
        ) : null}
      </div>
    )
  }

  return (
    <form action={action} className="flex flex-col gap-6">
      <Card className="[--card-spacing:--spacing(6)] shadow-none">
        <CardHeader>
          <CardTitle className="text-sm">{t("profile.contactTitle")}</CardTitle>
          <p className="text-xs text-muted-foreground">{t("profile.contactBody")}</p>
        </CardHeader>
        <CardContent className="grid grid-cols-1 gap-5 sm:grid-cols-2">
          {field("fullName", profile.full_name, { autoComplete: "name" })}
          {field("phone", profile.phone, { ltr: true, autoComplete: "tel", hint: true })}
        </CardContent>
      </Card>

      <Card className="[--card-spacing:--spacing(6)] shadow-none">
        <CardHeader>
          <CardTitle className="text-sm">{t("profile.payoutTitle")}</CardTitle>
          <p className="text-xs text-muted-foreground">{t("profile.body")}</p>
        </CardHeader>
        <CardContent className="grid grid-cols-1 gap-5 sm:grid-cols-2">
          {field("bankName", profile.bank_name, { autoComplete: "off" })}
          {field("iban", profile.iban, { ltr: true, hint: true })}
        </CardContent>
      </Card>

      {formError ? (
        <p role="alert" className="text-sm text-destructive-ink">
          {formError}
        </p>
      ) : null}

      <div className="flex items-center gap-2">
        <Button type="submit" loading={pending}>
          {pending ? t("profile.saving") : t("profile.save")}
        </Button>
      </div>
    </form>
  )
}
