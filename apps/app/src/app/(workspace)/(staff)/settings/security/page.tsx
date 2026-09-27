import type { Metadata } from "next"
import { getTranslations } from "next-intl/server"

import { EnrollmentFlow } from "@/components/auth/mfa/enrollment-flow"
import { DemoNote } from "@/components/demo/demo-note"
import { getAssuranceLevel, listFactors } from "@/lib/auth/mfa"
import { requireProductRole } from "@/lib/auth"
import { getOrgContext } from "@/lib/org"

/** The browser-tab title, the tab's own name (the buildings-page pattern). */
export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("property.settings.tabs")
  return { title: t("security") }
}

/**
 * The two-factor enrolment surface (spec §16). Reachable by anyone who reaches
 * the settings shell (manager and owner); an owner sent here by the sensitive-
 * surface gate arrives with ?enrol=required and sees a mandatory prompt. The
 * page itself is NEVER gated on aal2 — it is the place a stepped-down owner or a
 * platform admin comes to REACH aal2, so gating it would brick the very people
 * it exists for.
 *
 * The heavy lifting lives in the shared EnrollmentFlow client component, which
 * the admin two-factor block renders too, so both audiences step up through one
 * code path.
 */
export default async function SecuritySettingsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>
}) {
  // Membership only — no owner gate and no aal2 gate. Managers may protect their
  // own account; owners are additionally required to by the sensitive surfaces.
  await requireProductRole("property", "manager")

  // An authenticator belongs on a real account; a demo persona's dies with the
  // visitor's tab (0046), so the page explains two-factor instead of enrolling.
  if ((await getOrgContext())?.isDemo) {
    const tDemo = await getTranslations("demo.settings")
    return <DemoNote title={tDemo("securityTitle")} body={tDemo("securityBody")} />
  }

  const params = await searchParams
  const enrolRequired = params.enrol === "required"
  // The sensitive surface that sent the owner here names itself via ?next=, so
  // the gate explainer can say where they continue to after setup (and why the
  // Security tab lit up when they clicked, say, Branding). Allowlisted: an
  // unrecognised value simply falls back to the generic line.
  const GATED_TABS: Record<string, "branding" | "organisation" | "numbering" | "gateways"> = {
    "/settings/branding": "branding",
    "/settings/organisation": "organisation",
    "/settings/numbering": "numbering",
    "/settings/gateways": "gateways",
  }
  const nextParam = typeof params.next === "string" ? params.next : ""
  const gatedTab = GATED_TABS[nextParam.split("?")[0]]
  // Arrived from the login-time recovery branch, which has already spent exactly
  // one recovery code to prove identity. The lost authenticator's factor still
  // exists, so without this flag the flow would show the CHALLENGE card again and
  // demand a SECOND code (a dead end on the last code). postRecovery routes the
  // user straight to enrolling a fresh factor instead.
  const postRecovery = params.recovered === "1"

  const [factors, aal] = await Promise.all([listFactors(), getAssuranceLevel()])
  const hasVerified = factors.some((f) => f.status === "verified")

  const t = await getTranslations("security")
  const tTabs = await getTranslations("property.settings.tabs")
  const gateTarget = gatedTab ? tTabs(gatedTab) : undefined

  return (
    // gap-6 (note 29): the title block and the enrolment cards were touching,
    // and this page carries enough weight to deserve the overview's air.
    <section className="flex flex-col gap-6">
      <div className="flex flex-col gap-1.5">
        <h2 className="heading text-base">{t("title")}</h2>
        <p className="text-sm text-muted-foreground">{t("subtitle")}</p>
      </div>
      <EnrollmentFlow
        factors={factors}
        steppedUp={aal.current === "aal2"}
        hasVerified={hasVerified}
        variant="workspace"
        enrolRequired={enrolRequired}
        gateTarget={gateTarget}
        postRecovery={postRecovery}
      />
    </section>
  )
}
