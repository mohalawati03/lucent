import { getTranslations } from "next-intl/server"

import { AuthSwitch } from "@/components/auth/auth-switch"
import { LucentMark, LucentSignature } from "@/components/auth/lucent-signature"
import { LanguageSwitcher } from "@/components/theme/language-switcher"
import { ThemeToggle } from "@/components/theme/theme-toggle"
import { resolveLocale } from "@/i18n/locale"
import { marketingSiteUrl } from "@/lib/partners"
import { resolveThemeChoice } from "@/lib/theme-preference"

/*
 * THE PARTNER FRONT DOOR (founder, 2026-09-27: "match the sign up and sign in
 * page of the lease platform"). The workspace login's own shell — the deep
 * field on one side, the card on the other, the flood between sign-in and
 * sign-up — dressed in Lucent's identity instead of an office's: there is no
 * office on partners.<root>. The field says what the programme pays; the two
 * faces are the real sign-in and sign-up forms, each on its own address.
 *
 * Forgot / reset / verify are single screens: the same field and card, held
 * still (PartnerAuthFrame).
 */

/* the field resolves the rail ladder to its deep derivation in both palettes,
   exactly as AuthSwitch's NAVY_LADDER does for the workspace login */
const NAVY_LADDER = {
  "--rail": "var(--org-rail-dark)",
  "--rail-foreground": "var(--org-rail-ink-dark)",
  "--rail-muted-foreground": "var(--org-rail-muted-dark)",
  "--rail-accent": "var(--org-rail-hover-dark)",
  "--rail-border": "var(--org-rail-border-dark)",
  "--rail-active": "var(--org-rail-ink-dark)",
  "--rail-active-foreground": "var(--org-rail-active-ink-dark)",
} as React.CSSProperties

const loadPieces = async () => {
  const [locale, theme, t, tChrome] = await Promise.all([
    resolveLocale(),
    resolveThemeChoice(),
    getTranslations("partners"),
    getTranslations("chrome"),
  ])
  const programmeUrl = `${marketingSiteUrl()}/${locale}/affiliate`

  const field = (
    <div className="relative flex flex-col items-center gap-6 text-center">
      <span
        aria-hidden
        className="flex size-20 items-center justify-center rounded-3xl bg-rail-active text-rail-active-foreground"
      >
        <LucentMark className="size-11" />
      </span>
      <div className="flex flex-col items-center gap-3 text-center">
        <p className="heading text-3xl">{t("brand")}</p>
        <p className="mx-auto max-w-sm text-lg text-balance text-rail-muted-foreground">
          {t("auth.line")}
        </p>
      </div>
    </div>
  )

  const fieldFoot = (
    <LucentSignature
      href={programmeUrl}
      label={tChrome("poweredBy")}
      className="relative text-rail-muted-foreground"
    />
  )

  const face = (children: React.ReactNode) => (
    <div className="flex w-full min-w-0 flex-1 flex-col px-5 py-4 sm:px-8 sm:py-6">
      <header className="flex shrink-0 items-center justify-between gap-3">
        <span className="flex min-w-0 items-center gap-2.5 lg:hidden">
          <span
            aria-hidden
            className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-rail text-rail-foreground"
            style={NAVY_LADDER}
          >
            <LucentMark className="size-5" />
          </span>
          <span className="truncate text-sm font-medium">{t("brand")}</span>
        </span>
        <div className="ms-auto flex shrink-0 items-center gap-1">
          <LanguageSwitcher />
          <ThemeToggle initialTheme={theme} />
        </div>
      </header>
      <main className="flex min-w-0 flex-1 flex-col items-center justify-center py-6">
        <section className="flex w-full max-w-100 flex-col gap-6 rounded-card bg-card p-7 text-card-foreground max-sm:p-5">
          {children}
        </section>
      </main>
    </div>
  )

  return { t, field, fieldFoot, face }
}

export const PartnerAuthShell = async ({
  signIn,
  signUp,
  initial,
}: {
  signIn: React.ReactNode
  signUp: React.ReactNode
  initial: "signIn" | "signUp"
}) => {
  const { t, field, fieldFoot, face } = await loadPieces()

  return (
    /* at lg the page is one screen tall and each half scrolls on its own:
       the long sign-up face must not stretch the sign-in face with it */
    <div className="flex min-h-svh flex-col bg-canvas lg:h-svh">
      <div className="flex min-h-0 min-w-0 flex-1 overflow-hidden">
        <AuthSwitch
          field={field}
          fieldFoot={fieldFoot}
          /* both faces carry the controls: either can be the one a partner
             lands on, from /partners/login or /partners/signup */
          signIn={face(signIn)}
          signUp={face(signUp)}
          initialSignUp={initial === "signUp"}
          paths={{ signIn: "/partners/login", signUp: "/partners/signup" }}
          labels={{
            toSignUpTitle: t("auth.toSignUpTitle"),
            toSignUpBody: t("auth.toSignUpBody"),
            toSignUpCta: t("auth.toSignUpCta"),
            toSignInTitle: t("auth.toSignInTitle"),
            toSignInBody: t("auth.toSignInBody"),
            toSignInCta: t("auth.toSignInCta"),
          }}
        />
      </div>
    </div>
  )
}

/** The same front door held still, for the one-card screens. */
export const PartnerAuthFrame = async ({ children }: { children: React.ReactNode }) => {
  const { field, fieldFoot, face } = await loadPieces()

  return (
    <div className="flex min-h-svh flex-col bg-canvas">
      <div className="flex min-w-0 flex-1 overflow-hidden">
        {/* lg+: the field's giant circle at rest on the inline start, exactly
            where the switch leaves it (AuthSwitch's crown geometry) */}
        <div className="relative hidden min-w-0 flex-1 overflow-hidden lg:flex">
          <div className="w-1/2" />
          <div className="relative flex w-1/2 min-w-0 flex-col">{face(children)}</div>
          <div
            aria-hidden
            style={{
              width: "190svh",
              height: "190svh",
              top: "50%",
              insetInlineStart: "calc(var(--crown) - 190svh)",
              transform: "translateY(-50%)",
              ...NAVY_LADDER,
            }}
            className="absolute z-10 rounded-full bg-rail [--crown:52%] xl:[--crown:58%]"
          />
          <div
            className="absolute inset-y-0 start-0 z-20 flex w-[44%] flex-col items-center justify-center gap-16 px-10 text-rail-foreground"
            style={NAVY_LADDER}
          >
            {field}
            {fieldFoot}
          </div>
        </div>
        {/* below lg: the card alone, the signature under it */}
        <div className="flex min-w-0 flex-1 flex-col lg:hidden">
          <div className="flex min-w-0 flex-1 flex-col justify-center py-8">{face(children)}</div>
          <div className="flex shrink-0 justify-center pb-4">{fieldFoot}</div>
        </div>
      </div>
    </div>
  )
}
