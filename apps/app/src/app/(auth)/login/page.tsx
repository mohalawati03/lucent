import { headers } from "next/headers"
import { redirect } from "next/navigation"
import { getTranslations } from "next-intl/server"

import { AuthShell } from "@/components/auth/auth-shell"
import { HeaderLanguage } from "@/components/theme/language-switcher"
import { HeaderThemeToggle } from "@/components/workspace/header-theme"
import { getPlatformAdmin } from "@/lib/admin"
import { getSessionUser } from "@/lib/auth"
import { availablePersonas } from "@/lib/demo-sandbox"
import { requireOrgContext } from "@/lib/org"
import { safeReturnPath } from "@/lib/preferences"
import { isAdminHost, isDemoHost } from "@/lib/supabase/org-lookup"

import type { LoginErrorCode } from "./actions"
import { DemoPicker } from "./demo-picker"
import { LoginForm } from "./login-form"

const ERROR_CODES = [
  "invalidInput",
  "invalidCredentials",
  "wrongWorkspace",
  "rateLimited",
  "link",
  "noAccess",
  "server",
] as const satisfies readonly LoginErrorCode[]

const isErrorCode = (value: unknown): value is LoginErrorCode =>
  typeof value === "string" && (ERROR_CODES as readonly string[]).includes(value)

type Props = {
  searchParams: Promise<Record<string, string | string[] | undefined>>
}

/**
 * The front door (§15). The organisation's own name and logo carry it — Lucent
 * appears once, small, under theirs (§6) — and the page teaches the workspace's
 * grammar before sign-in: the same canvas, the same porcelain card, the same
 * language and theme controls in the same corner.
 *
 * Two ways in from ONE email field: staff sign in with a password, portal users
 * with a link, and neither audience has to know which kind of account they were
 * given. Both are the same server action, untouched.
 *
 * The card carries no `title` from here, because this screen's heading changes
 * with the form's own state — "Sign in" becomes "Check your email" the moment a
 * link is sent — so the form owns the whole card body, heading included. Its
 * strings come from the client catalogue for the same reason: one of them
 * interpolates the address the reader just typed.
 */
export default async function LoginPage({ searchParams }: Props) {
  const params = await searchParams
  const next = safeReturnPath(params.next)
  const initialError = isErrorCode(params.error) ? params.error : null

  /* The reserved admin host is the one address this page serves with NO
     organisation: the proxy exempts /login from the /admin rewrite exactly so
     the platform surface has a door, and requireOrgContext() below would 404
     it. The variant is deliberately plain — Lucent's own name, no office
     palette, no portal or invitation affordances, no Google (the callback
     re-checks the roster anyway, but this door is password-first) — and a
     session already on the roster skips the form the way a workspace session
     skips theirs. */
  const requestHeaders = await headers()
  if (isAdminHost(requestHeaders.get("x-forwarded-host") ?? requestHeaders.get("host"))) {
    const admin = await getPlatformAdmin()
    if (admin) redirect(next)

    const t = await getTranslations("adminAuth")
    return (
      <div className="relative flex min-h-svh flex-col items-center justify-center bg-canvas px-5 py-10">
        {/* The workspace header's own two circles, standing quietly at the
            viewport's top end so the platform door speaks the same grammar as
            every page behind it. Anonymous by construction: both controls
            already work with no session — the theme toggle flips data-theme in
            a View Transition and persistTheme writes the cookie alone when
            there is no users row, and the language circle's action does the
            same before its redirect lands back here. Absolute, so the centred
            card never moves; logical `end`, so RTL mirrors it for free. */}
        <div className="absolute end-5 top-5 flex items-center gap-3">
          <HeaderLanguage />
          <HeaderThemeToggle />
        </div>
        <main className="flex w-full max-w-100 flex-col">
          <section className="flex w-full flex-col gap-6 rounded-card bg-card p-7 text-card-foreground max-sm:p-5">
            <p className="text-sm font-semibold tracking-tight text-muted-foreground">
              {t("brand")}
            </p>
            <LoginForm next={next} initialError={initialError} variant="admin" />
          </section>
        </main>
      </div>
    )
  }

  /* THE DEMO HOST (0046): the same branded card, but the form is replaced by
     the people a visitor can be. Nobody signs in here with a password — the
     role picker is the only door, and it always leads into the visitor's own
     private copy of the demo office, never the office itself. */
  if (isDemoHost(requestHeaders.get("x-forwarded-host") ?? requestHeaders.get("host"))) {
    await requireOrgContext()
    const personas = await availablePersonas()
    return (
      <AuthShell>
        <DemoPicker personas={personas} ended={params.ended === "1"} />
      </AuthShell>
    )
  }

  /* Exactly as before on every customer host: an unknown subdomain is a URL
     that does not exist, and it must 404 rather than redirect a signed-in
     visitor into a workspace this host does not name. Cached per request, so
     the shell below pays nothing for asking again. */
  await requireOrgContext()

  const user = await getSessionUser()
  if (user) redirect(next)

  return (
    <AuthShell>
      <LoginForm
        next={next}
        initialError={initialError}
        googleEnabled={process.env.AUTH_GOOGLE === "1"}
      />
    </AuthShell>
  )
}
