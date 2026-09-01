import { redirect } from "next/navigation"

import { AuthShell } from "@/components/auth/auth-shell"
import { getSessionUser } from "@/lib/auth"
import { requireOrgContext } from "@/lib/org"
import { safeReturnPath } from "@/lib/preferences"

import type { LoginErrorCode } from "./actions"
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
  /* Before anything else, exactly as before: an unknown subdomain is a URL that
     does not exist, and it must 404 rather than redirect a signed-in visitor
     into a workspace this host does not name. Cached per request, so the shell
     below pays nothing for asking again. */
  await requireOrgContext()
  const params = await searchParams
  const next = safeReturnPath(params.next)

  const user = await getSessionUser()
  if (user) redirect(next)

  return (
    <AuthShell>
      <LoginForm
        next={next}
        initialError={isErrorCode(params.error) ? params.error : null}
        googleEnabled={process.env.AUTH_GOOGLE === "1"}
      />
    </AuthShell>
  )
}
