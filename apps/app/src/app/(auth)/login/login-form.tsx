"use client"

import { useActionState, useState } from "react"
import { MailCheckIcon } from "lucide-react"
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

import { signIn, signInWithGoogle, type LoginErrorCode, type LoginState } from "./actions"

type Props = {
  next: string
  initialError: LoginErrorCode | null
  /* rendered only once the founder has enabled the provider in Supabase and
     set AUTH_GOOGLE=1 — a dead social button is worse than none */
  googleEnabled?: boolean
  /* "admin" is the reserved admin host's door: the same form posting to the
     same action, but introduced in Lucent's own words rather than the
     office's — there is no office here, and the intro must not pretend one */
  variant?: "workspace" | "admin"
}

type Mode = "password" | "magicLink"

/* "Remember me" here means the ADDRESS, not the session: the key holds the
   last email that signed in with the box ticked, so the returning reader only
   types a password. Auth lifetime is Supabase's business, untouched. */
const REMEMBER_KEY = "lucent-login-email"

/**
 * Sign in, and the magic link's landing, in one card.
 *
 * Back to the STACKED form: one email field, password beneath it, the primary
 * button, then the emailed link as the quiet secondary under a hairline. The
 * founder's animated switch lives a level up now — auth-switch.tsx sweeps the
 * whole card between THIS face and the start-a-workspace face — and the two
 * ways in stopped being tabs, which read as a gate this form never had.
 *
 * The server contract (§15) is untouched: one form, two submits named mode,
 * and the action still answers sent whether or not the address exists, so
 * this screen cannot be used to test who a client's tenants are.
 */
export const LoginForm = ({
  next,
  initialError,
  googleEnabled = false,
  variant = "workspace",
}: Props) => {
  const t = useTranslations("auth")

  const initial: LoginState = initialError
    ? { status: "error", code: initialError }
    : { status: "idle" }

  const [state, formAction, pending] = useActionState(signIn, initial)
  /* The remembered address is read lazily, the same way pdf-options-button
     reads its stored page size: localStorage exists only in the browser, so
     the server renders the field empty and the client's first render adopts
     the saved value — `value` is a prop hydration leaves to the client, so
     the two renders never fight. */
  const [email, setEmail] = useState(() =>
    typeof window === "undefined"
      ? ""
      : (window.localStorage.getItem(REMEMBER_KEY) ?? "")
  )
  const [dismissed, setDismissed] = useState(false)
  const [mode, setMode] = useState<Mode>("password")
  const [remember, setRemember] = useState(true)

  const sent = state.status === "sent" && !dismissed
  const error = state.status === "error" ? t(`errors.${state.code}`) : null

  if (sent) {
    return (
      <div className="flex flex-col gap-6">
        <AuthLiveRegion message={t("sentTitle")} />
        <span
          aria-hidden
          className="flex size-12 items-center justify-center rounded-2xl bg-brand-wash text-brand-ink"
        >
          <MailCheckIcon className="size-6" />
        </span>
        <AuthCardHeading title={t("sentTitle")} description={t("sentBody", { email })} />
        <p className="text-sm text-muted-foreground">{t("sentHint")}</p>
        <Button
          type="button"
          variant="outline"
          size="xl"
          onClick={() => setDismissed(true)}
          className="w-full"
        >
          {t("backToSignIn")}
        </Button>
      </div>
    )
  }

  return (
    <form
      action={formAction}
      onSubmit={() => {
        setDismissed(false)
        /* Written on the ATTEMPT, not on success — a wrong password is still
           this address trying to get in, and the next visit should start from
           it. Unticking is an instruction to forget, so honour it now too. */
        if (remember) window.localStorage.setItem(REMEMBER_KEY, email)
        else window.localStorage.removeItem(REMEMBER_KEY)
      }}
      className="flex flex-col gap-5"
    >
      <AuthLiveRegion message={error} />
      <AuthCardHeading
        title={t("signInTitle")}
        description={t(variant === "admin" ? "adminIntro" : "signInIntro")}
      />
      <input type="hidden" name="next" value={next} />

      {error && <AuthNotice tone="error">{error}</AuthNotice>}

      <div className="flex flex-col gap-4">
        <AuthField id="email" label={t("email")}>
          {/* An email address and a password are Latin whatever the interface
              language is, so the field stays ltr under rtl (§5). */}
          <Input
            id="email"
            name="email"
            type="email"
            inputSize="xl"
            autoComplete="username"
            required
            dir="ltr"
            value={email}
            onChange={(event) => setEmail(event.target.value)}
          />
        </AuthField>

        <AuthField id="password" label={t("password")}>
          <Input
            id="password"
            name="password"
            type="password"
            inputSize="xl"
            autoComplete="current-password"
            dir="ltr"
          />
        </AuthField>
      </div>

      <CheckboxField
        label={t("rememberMe")}
        checked={remember}
        onCheckedChange={(value) => setRemember(value === true)}
      />

      <Button
        type="submit"
        name="mode"
        value="password"
        size="xl"
        onClick={() => setMode("password")}
        disabled={pending}
        loading={pending && mode === "password"}
        className="w-full"
      >
        {pending && mode === "password" ? t("submitting") : t("submit")}
      </Button>

      {/* Google, through the same server-action grammar as everything else
          in this form: the action asks Supabase for the provider URL and
          redirects — no browser client, and the callback's own noAccess gate
          still decides whether the account belongs to this workspace. */}
      {googleEnabled && (
        <Button
          type="submit"
          formAction={signInWithGoogle}
          formNoValidate
          variant="outline"
          size="xl"
          className="w-full"
        >
          <svg viewBox="0 0 24 24" aria-hidden className="size-4">
            <path
              fill="currentColor"
              d="M21.35 11.1H12v3.2h5.4c-.5 2.5-2.6 3.9-5.4 3.9a6.2 6.2 0 1 1 0-12.4c1.6 0 3 .6 4.1 1.6l2.4-2.4A9.6 9.6 0 1 0 12 21.6c5.5 0 9.5-3.9 9.5-9.5 0-.3 0-.7-.15-1Z"
            />
          </svg>
          {t("google")}
        </Button>
      )}
    </form>
  )
}
