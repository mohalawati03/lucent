import { BuildingIcon, LanguagesIcon, MailOpenIcon } from "lucide-react"
import { getTranslations } from "next-intl/server"

import { LanguageSwitcher } from "@/components/theme/language-switcher"
import { ThemeToggle } from "@/components/theme/theme-toggle"
import { lucentSuiteUrl } from "@/components/workspace/links"
import { OrgLogo } from "@/components/workspace/org-logo"
import { resolveLocale } from "@/i18n/locale"
import { orgDisplayName, requireOrgContext } from "@/lib/org"
import { resolveThemeChoice } from "@/lib/theme-preference"

import { AuthCardHeading } from "./auth-parts"
import { AuthSwitch } from "./auth-switch"
import { LucentSignature } from "./lucent-signature"

/**
 * The front door (§15), rebuilt around the founder's auth-switch: the
 * office's navy field is now the card's MOVING PART. At rest it stands at the
 * inline start with sign-in beside it; choose "start a workspace" and the
 * whole field sweeps across the card to stand over sign-in, revealing the
 * workspace face where it stood. The sweep itself lives in auth-switch.tsx;
 * everything on both faces is still rendered here, on the server, in the
 * reader's own language.
 *
 * THE WORKSPACE FACE IS HONEST. Lucent has no self-serve signup: a workspace
 * is set up WITH us, carrying the office's name, and portal people join by
 * invitation. So the second face says exactly that — what starting looks
 * like, and the one button that actually starts it (the conversation) —
 * rather than a form pretending an account is about to exist.
 *
 * Two of the shell's old props (title/description/mark) survive for the other
 * auth screens (invite, error states) that still render a single card.
 */

type Props = {
  title?: string
  description?: string
  mark?: React.ReactNode
  children: React.ReactNode
}

export const AuthShell = async ({ title, description, mark, children }: Props) => {
  const [org, locale, theme, tChrome, tAuth] = await Promise.all([
    requireOrgContext(),
    resolveLocale(),
    resolveThemeChoice(),
    getTranslations("chrome"),
    getTranslations("auth"),
  ])

  const orgName = orgDisplayName(org, locale)
  /* The dashboard's own subtitle, deliberately: the first line this person
     reads after signing in is the line they were looking at while they did. */
  const line = tChrome("greetingSubtitle")
  const suiteUrl = lucentSuiteUrl()

  /* ── the sweeping field's branded content — plain navy, no ring texture:
        the founder retired the concentric circles ─────────────────────────── */
  const field = (
    <>
      <div className="relative flex flex-col items-center gap-6 text-center">
        {org.logoUrl ? (
          <span className="flex max-w-64 items-center justify-center rounded-3xl bg-rail-active p-5">
            <OrgLogo src={org.logoUrl} alt={orgName} className="h-14 w-auto object-contain" />
          </span>
        ) : (
          <span
            aria-hidden
            className="flex size-20 items-center justify-center rounded-3xl bg-rail-active text-3xl font-semibold text-rail-active-foreground"
          >
            {orgName.slice(0, 1)}
          </span>
        )}
        <div className="flex flex-col items-center gap-3 text-center">
          <p className="heading text-3xl">{orgName}</p>
          <p className="mx-auto max-w-sm text-lg text-balance text-rail-muted-foreground">{line}</p>
        </div>
      </div>
    </>
  )

  const fieldFoot = (
    <LucentSignature
      href={suiteUrl}
      label={tChrome("poweredBy")}
      className="relative text-rail-muted-foreground"
    />
  )

  /* ── the sign-in face: header, card, mobile footer ────────────────────── */
  const controls = (
    <div className="ms-auto flex shrink-0 items-center gap-1">
      <LanguageSwitcher />
      <ThemeToggle initialTheme={theme} />
    </div>
  )

  const orgBadge = (
    <div className="flex min-w-0 items-center gap-2.5 lg:hidden">
      {org.logoUrl ? (
        <OrgLogo src={org.logoUrl} alt={orgName} className="h-9 w-auto object-contain" />
      ) : (
        <>
          <span
            aria-hidden
            className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-rail text-base font-semibold text-rail-foreground"
          >
            {orgName.slice(0, 1)}
          </span>
          <span className="truncate text-sm font-medium">{orgName}</span>
        </>
      )}
    </div>
  )

  const signInFace = (
    <div className="flex size-full min-w-0 flex-col px-5 py-4 sm:px-8 sm:py-6">
      <header className="flex shrink-0 items-center justify-between gap-3">
        {orgBadge}
        {controls}
      </header>
      <main className="flex min-w-0 flex-1 flex-col items-center justify-center py-6">
        <section className="flex w-full max-w-100 flex-col gap-6 rounded-card bg-card p-7 text-card-foreground max-sm:p-5">
          {title && <AuthCardHeading title={title} description={description} mark={mark} />}
          {children}
        </section>
      </main>
      {/* no footer here: the mobile "Powered by Lucent" is the switch's own
          bottom line now (auth-switch renders fieldFoot under BOTH faces at
          the page's bottom centre), so the face printing a second copy
          mid-stack — and only on this face — would double it. */}
    </div>
  )

  /* ── the workspace face ───────────────────────────────────────────────── */
  const signUpFace = (
    <div className="flex size-full min-w-0 flex-col px-5 py-4 sm:px-8 sm:py-6">
      <main className="flex min-w-0 flex-1 flex-col items-center justify-center py-6">
        <section className="flex w-full max-w-100 flex-col gap-6 rounded-card bg-card p-7 text-card-foreground max-sm:p-5">
          <AuthCardHeading title={tAuth("signup.title")} description={tAuth("signup.body")} />
          <ul className="flex flex-col gap-3.5">
            {(
              [
                { icon: BuildingIcon, key: "point1" },
                { icon: LanguagesIcon, key: "point2" },
                { icon: MailOpenIcon, key: "point3" },
              ] as const
            ).map(({ icon: Icon, key }) => (
              <li key={key} className="flex items-start gap-3">
                <span
                  aria-hidden
                  className="mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-lg bg-brand-wash text-brand-ink"
                >
                  <Icon className="size-4" />
                </span>
                <span className="text-sm leading-relaxed text-muted-foreground">
                  {tAuth(`signup.${key}`)}
                </span>
              </li>
            ))}
          </ul>
          <a
            href={`${suiteUrl}/contact`}
            className="inline-flex h-12 w-full items-center justify-center gap-2 rounded-full bg-primary px-6 text-sm font-medium text-primary-foreground transition-opacity hover:opacity-90"
          >
            {tAuth("signup.cta")}
          </a>
          <p className="text-2xs text-tertiary-foreground">{tAuth("signup.inviteHint")}</p>
        </section>
      </main>
    </div>
  )

  /* FULL-BLEED (founder): no page padding, no rounded canvas, no shadow —
     the navy side runs to the browser's own edges, top to bottom, side to
     side. Empty corners were the padding's fault, not the panel's. */
  return (
    <div className="flex min-h-svh flex-col bg-canvas">
      <div className="flex min-w-0 flex-1 overflow-hidden">
        <AuthSwitch
          field={field}
          fieldFoot={fieldFoot}
          signIn={signInFace}
          signUp={signUpFace}
          labels={{
            toSignUpTitle: tAuth("switch.toSignUpTitle"),
            toSignUpBody: tAuth("switch.toSignUpBody"),
            toSignUpCta: tAuth("switch.toSignUpCta"),
            toSignInTitle: tAuth("switch.toSignInTitle"),
            toSignInBody: tAuth("switch.toSignInBody"),
            toSignInCta: tAuth("switch.toSignInCta"),
          }}
        />
      </div>
    </div>
  )
}
