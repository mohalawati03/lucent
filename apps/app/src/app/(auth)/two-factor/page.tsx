import { redirect } from "next/navigation"
import { ShieldCheckIcon } from "lucide-react"
import { getTranslations } from "next-intl/server"

import { AuthShell } from "@/components/auth/auth-shell"
import { getAssuranceLevel } from "@/lib/auth/mfa"
import { requireOrgContext } from "@/lib/org"
import { safeReturnPath } from "@/lib/preferences"

import { ChallengeForm } from "./challenge-form"

type Props = {
  searchParams: Promise<Record<string, string | string[] | undefined>>
}

/** The owner-gated settings tabs, so the step-up can say what it protects. */
const GATED_TABS: Record<string, "branding" | "organisation" | "numbering" | "gateways"> = {
  "/settings/branding": "branding",
  "/settings/organisation": "organisation",
  "/settings/numbering": "numbering",
  "/settings/gateways": "gateways",
}

/**
 * The login-time step-up screen (§16). Reached after a password sign-in when the
 * account holds a verified TOTP factor. It never traps anyone: if this session
 * is already at aal2, or the account has no factor to challenge, the page simply
 * forwards to `next`.
 *
 * It wears the SAME shell as sign-in — same canvas, same branded field, same
 * card — because it is the second half of one sign-in, not a checkpoint the
 * person was diverted to. The only thing that says "this is a lock" is the
 * shield above the heading, and that is a shape rather than an alarm colour.
 */
export default async function TwoFactorPage({ searchParams }: Props) {
  /* First, as before: an unknown subdomain 404s rather than forwarding. Cached
     per request, so the shell below pays nothing for asking again. */
  await requireOrgContext()
  const params = await searchParams
  const next = safeReturnPath(params.next)

  const { current, next: nextLevel } = await getAssuranceLevel()
  // Already stepped up, or nothing verified to step up to: don't block the door.
  if (current === "aal2" || nextLevel !== "aal2") redirect(next)

  const t = await getTranslations("twoFactor")

  // When an owner-gated settings tab sent the owner here, say so: the extra step
  // should read as protection for something they care about, not a wall.
  const gatedTab = GATED_TABS[next.split("?")[0]]
  const gateContext = gatedTab
    ? t("stepUpContext", { target: (await getTranslations("property.settings.tabs"))(gatedTab) })
    : null

  return (
    <AuthShell
      title={t("challengeTitle")}
      description={t("challengeIntro")}
      mark={<ShieldCheckIcon className="size-6" aria-hidden />}
    >
      <ChallengeForm next={next} gateContext={gateContext} />
    </AuthShell>
  )
}
