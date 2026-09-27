"use client"

import { useActionState } from "react"
import { useTranslations } from "next-intl"

import {
  AuthCardHeading,
  AuthField,
  AuthLiveRegion,
  AuthNotice,
} from "@/components/auth/auth-parts"
import { Button } from "@/components/ui/button"
import { CheckboxField } from "@/components/ui/checkbox"
import { Input } from "@/components/ui/input"

import {
  partnerForgot,
  partnerResend,
  partnerReset,
  partnerSignIn,
  partnerSignUp,
  type PartnerFormState,
} from "./actions"

const IDLE: PartnerFormState = { status: "idle" }

/** The error line for a refused form, in the partner's language. */
const useErrorText = () => {
  const t = useTranslations("partners.errors")
  return (state: PartnerFormState) => (state.status === "error" ? t(state.code) : null)
}

const FieldError = ({ id, message }: { id: string; message: string | null }) =>
  message ? (
    <p id={id} className="text-xs text-destructive-ink">
      {message}
    </p>
  ) : null

export const SignInForm = ({ linkError }: { linkError: boolean }) => {
  const t = useTranslations("partners")
  const errorText = useErrorText()
  const [state, action, pending] = useActionState(partnerSignIn, IDLE)
  const [resendState, resendAction, resending] = useActionState(partnerResend, IDLE)
  const error = errorText(state) ?? (linkError ? t("errors.link") : null)

  return (
    <div className="flex flex-col gap-5">
      <form action={action} className="flex flex-col gap-5">
        <AuthLiveRegion message={error} />
        <AuthCardHeading title={t("signIn.title")} description={t("signIn.body")} />
        {error && <AuthNotice tone="error">{error}</AuthNotice>}
        <AuthField id="partner-email" label={t("fields.email")}>
          <Input id="partner-email" name="email" type="email" autoComplete="email" dir="ltr" required inputSize="xl" />
        </AuthField>
        <AuthField id="partner-password" label={t("fields.password")}>
          <Input id="partner-password" name="password" type="password" autoComplete="current-password" dir="ltr" required inputSize="xl" />
        </AuthField>
        <Button type="submit" size="xl" className="w-full" disabled={pending}>
          {pending ? t("signIn.submitting") : t("signIn.submit")}
        </Button>
      </form>

      {state.status === "error" && state.code === "unverified" && state.email ? (
        <form action={resendAction} className="flex flex-col gap-2">
          <input type="hidden" name="email" value={state.email} />
          {resendState.status === "sent" ? (
            <AuthNotice tone="sent">{t("verify.resent")}</AuthNotice>
          ) : (
            <Button type="submit" variant="outline" size="xl" className="w-full" disabled={resending}>
              {t("verify.resend")}
            </Button>
          )}
        </form>
      ) : null}

      <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
        <a href="/partners/forgot" className="text-muted-foreground underline-offset-4 hover:underline">
          {t("signIn.forgot")}
        </a>
        <a href="/partners/signup" className="font-medium underline-offset-4 hover:underline">
          {t("signIn.join")}
        </a>
      </div>
    </div>
  )
}

export const SignUpForm = ({ termsUrl }: { termsUrl: string }) => {
  const t = useTranslations("partners")
  const errorText = useErrorText()
  const [state, action, pending] = useActionState(partnerSignUp, IDLE)
  const fields = state.status === "error" ? (state.fields ?? {}) : {}
  const fieldError = (name: string) => (fields[name] ? t(`fieldErrors.${fields[name]}`) : null)
  const error = state.status === "error" && state.code !== "invalidInput" ? errorText(state) : null

  const text = (
    name: "fullName" | "email" | "phone" | "idNumber" | "bankName" | "iban",
    options: { type?: string; autoComplete?: string; ltr?: boolean; hint?: boolean }
  ) => (
    <AuthField id={`partner-${name}`} label={t(`fields.${name}`)} hint={options.hint ? t(`hints.${name}`) : undefined}>
      <Input
        id={`partner-${name}`}
        name={name}
        type={options.type ?? "text"}
        autoComplete={options.autoComplete}
        dir={options.ltr ? "ltr" : undefined}
        required
        inputSize="xl"
        aria-invalid={!!fieldError(name) || undefined}
        aria-describedby={[fieldError(name) ? `partner-${name}-error` : null, options.hint ? `partner-${name}-hint` : null]
          .filter(Boolean)
          .join(" ") || undefined}
      />
      <FieldError id={`partner-${name}-error`} message={fieldError(name)} />
    </AuthField>
  )

  return (
    <form action={action} className="flex flex-col gap-5" noValidate>
      <AuthLiveRegion message={error} />
      <AuthCardHeading title={t("signUp.title")} description={t("signUp.body")} />
      {error && <AuthNotice tone="error">{error}</AuthNotice>}

      <fieldset className="flex flex-col gap-4">
        <legend className="label-caps mb-3 text-muted-foreground">{t("signUp.account")}</legend>
        {text("fullName", { autoComplete: "name" })}
        {text("email", { type: "email", autoComplete: "email", ltr: true })}
        {text("phone", { type: "tel", autoComplete: "tel", ltr: true, hint: true })}
        <AuthField id="partner-password" label={t("fields.password")} hint={t("hints.password")}>
          <Input
            id="partner-password"
            name="password"
            type="password"
            autoComplete="new-password"
            dir="ltr"
            required
            minLength={10}
            inputSize="xl"
            aria-invalid={!!fieldError("password") || undefined}
            aria-describedby="partner-password-hint"
          />
          <FieldError id="partner-password-error" message={fieldError("password")} />
        </AuthField>
      </fieldset>

      <fieldset className="flex flex-col gap-4">
        <legend className="label-caps mb-3 text-muted-foreground">{t("signUp.payout")}</legend>
        {text("idNumber", { ltr: true, hint: true })}
        {text("bankName", { autoComplete: "off" })}
        {text("iban", { ltr: true, hint: true })}
      </fieldset>

      {/* honeypot — bots fill it, people never see it */}
      <div className="sr-only" aria-hidden="true">
        <input name="website" type="text" tabIndex={-1} autoComplete="off" />
      </div>

      <div className="flex flex-col gap-1.5">
        <CheckboxField name="terms" label={t.rich("signUp.terms", {
          terms: (chunks) => (
            <a href={termsUrl} target="_blank" rel="noopener" className="underline underline-offset-4">
              {chunks}
            </a>
          ),
        })} />
        <FieldError id="partner-terms-error" message={fieldError("terms")} />
      </div>

      <Button type="submit" size="xl" className="w-full" disabled={pending}>
        {pending ? t("signUp.submitting") : t("signUp.submit")}
      </Button>
      <p className="text-center text-sm text-muted-foreground">
        {t("signUp.haveAccount")}{" "}
        <a href="/partners/login" className="font-medium text-foreground underline-offset-4 hover:underline">
          {t("signUp.signIn")}
        </a>
      </p>
    </form>
  )
}

export const ResendForm = ({ email }: { email: string | null }) => {
  const t = useTranslations("partners.verify")
  const [state, action, pending] = useActionState(partnerResend, IDLE)
  if (!email) return null
  return state.status === "sent" ? (
    <AuthNotice tone="sent">{t("resent")}</AuthNotice>
  ) : (
    <form action={action}>
      <input type="hidden" name="email" value={email} />
      <Button type="submit" variant="outline" size="xl" className="w-full" disabled={pending}>
        {t("resend")}
      </Button>
    </form>
  )
}

export const ForgotForm = () => {
  const t = useTranslations("partners")
  const errorText = useErrorText()
  const [state, action, pending] = useActionState(partnerForgot, IDLE)
  const error = errorText(state)

  if (state.status === "sent") {
    return (
      <div className="flex flex-col gap-5">
        <AuthCardHeading title={t("forgot.sentTitle")} description={t("forgot.sentBody")} />
        <a href="/partners/login" className="text-sm font-medium underline-offset-4 hover:underline">
          {t("forgot.back")}
        </a>
      </div>
    )
  }

  return (
    <form action={action} className="flex flex-col gap-5">
      <AuthLiveRegion message={error} />
      <AuthCardHeading title={t("forgot.title")} description={t("forgot.body")} />
      {error && <AuthNotice tone="error">{error}</AuthNotice>}
      <AuthField id="partner-email" label={t("fields.email")}>
        <Input id="partner-email" name="email" type="email" autoComplete="email" dir="ltr" required inputSize="xl" />
      </AuthField>
      <Button type="submit" size="xl" className="w-full" disabled={pending}>
        {t("forgot.submit")}
      </Button>
      <a href="/partners/login" className="text-sm text-muted-foreground underline-offset-4 hover:underline">
        {t("forgot.back")}
      </a>
    </form>
  )
}

export const ResetForm = () => {
  const t = useTranslations("partners")
  const errorText = useErrorText()
  const [state, action, pending] = useActionState(partnerReset, IDLE)
  const error = errorText(state)

  return (
    <form action={action} className="flex flex-col gap-5">
      <AuthLiveRegion message={error} />
      <AuthCardHeading title={t("reset.title")} description={t("reset.body")} />
      {error && <AuthNotice tone="error">{error}</AuthNotice>}
      <AuthField id="partner-password" label={t("fields.newPassword")} hint={t("hints.password")}>
        <Input id="partner-password" name="password" type="password" autoComplete="new-password" dir="ltr" required minLength={10} inputSize="xl" aria-describedby="partner-password-hint" />
      </AuthField>
      <AuthField id="partner-confirm" label={t("fields.confirmPassword")}>
        <Input id="partner-confirm" name="confirm" type="password" autoComplete="new-password" dir="ltr" required inputSize="xl" />
      </AuthField>
      <Button type="submit" size="xl" className="w-full" disabled={pending}>
        {t("reset.submit")}
      </Button>
    </form>
  )
}
