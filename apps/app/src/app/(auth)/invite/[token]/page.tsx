import { createHash } from "node:crypto"
import Link from "next/link"
import { redirect } from "next/navigation"
import { Building2Icon, Grid3x3Icon, KeyRoundIcon, UserPlusIcon } from "lucide-react"
import { getTranslations } from "next-intl/server"

import { AuthShell } from "@/components/auth/auth-shell"
import { AuthNotice } from "@/components/auth/auth-parts"
import { Button } from "@/components/ui/button"
import { resolveLocale } from "@/i18n/locale"
import { getSessionUser } from "@/lib/auth"
import { daysUntil } from "@/lib/format"
import { orgDisplayName, requireOrgContext } from "@/lib/org"
import { createAdminClient } from "@/lib/supabase/admin"

import { AcceptForm } from "./accept-form"
import { DeveloperAcceptForm } from "./developer-accept-form"
import { OwnerAcceptForm } from "./owner-accept-form"
import { TenantAcceptForm } from "./tenant-accept-form"

type Props = { params: Promise<{ token: string }> }

type Outcome =
  | { kind: "valid"; email: string; role: "staff" | "manager" | "owner" }
  | { kind: "tenant"; email: string }
  | { kind: "owner"; email: string }
  | { kind: "developer"; email: string }
  | { kind: "invalid" }
  | { kind: "expired" }
  | { kind: "revoked" }
  | { kind: "accepted" }
  | { kind: "portal" }

/**
 * The invitation landing (§8.12, §15). A public, magic-link-style page: the
 * token in the URL is a bearer credential, resolved to an invitation by its
 * sha256 under the service role (the raw token is never stored). The page only
 * reads and reports state; the write is the server action, also service-role.
 *
 * The invitation must belong to THIS workspace host, be open and unexpired, and
 * name a role this page can redeem. Neither the resolution nor the outcome
 * changed in this pass — only the room they are reported in, which is now the
 * same door sign-in uses: an invited colleague and a returning one should not
 * meet two different products.
 */
export default async function InvitePage({ params }: Props) {
  const { token } = await params
  const org = await requireOrgContext()
  const locale = await resolveLocale()
  const t = await getTranslations("invite")

  const tokenHash = createHash("sha256").update(token, "utf8").digest("hex")
  const admin = createAdminClient()
  const { data } = await admin
    .from("invitations")
    .select("email, role, org_id, accepted_at, revoked_at, expires_at")
    .eq("token_hash", tokenHash)
    .maybeSingle()

  const outcome: Outcome = (() => {
    if (!data || data.org_id !== org.id) return { kind: "invalid" }
    if (data.revoked_at) return { kind: "revoked" }
    if (data.accepted_at) return { kind: "accepted" }
    if ((daysUntil(data.expires_at as string) ?? 0) < 0) return { kind: "expired" }
    // Both portal invitations are redeemable here (§9, §10): a tenant lands in
    // their account, a landlord in their portfolio. Both are passwordless.
    if (data.role === "tenant_portal") return { kind: "tenant", email: data.email as string }
    if (data.role === "owner_portal") return { kind: "owner", email: data.email as string }
    if (data.role === "developer_portal") return { kind: "developer", email: data.email as string }
    // 'owner' (0041) is an OFFICE role: provisioning invites the org owner to
    // the same name-and-password form staff and managers use.
    if (data.role !== "staff" && data.role !== "manager" && data.role !== "owner") {
      return { kind: "portal" }
    }
    return {
      kind: "valid",
      email: data.email as string,
      role: data.role as "staff" | "manager" | "owner",
    }
  })()

  // An already-accepted invitation for a signed-in colleague is just a stale
  // link: send them into the workspace rather than showing a dead end.
  if (outcome.kind === "accepted") {
    const user = await getSessionUser()
    if (user) redirect("/")
  }

  const orgName = orgDisplayName(org, locale)
  const tTenant = await getTranslations("portal.tenant.invite.accept")
  const tOwner = await getTranslations("portal.owner.invite.accept")

  if (outcome.kind === "valid") {
    return (
      <AuthShell
        title={t("title", { org: orgName })}
        description={t("intro", { role: t(`roles.${outcome.role}`) })}
        mark={<UserPlusIcon className="size-6" aria-hidden />}
      >
        <AcceptForm token={token} email={outcome.email} />
      </AuthShell>
    )
  }

  if (outcome.kind === "tenant") {
    return (
      <AuthShell
        title={tTenant("title", { org: orgName })}
        description={tTenant("intro")}
        mark={<KeyRoundIcon className="size-6" aria-hidden />}
      >
        <TenantAcceptForm token={token} email={outcome.email} />
      </AuthShell>
    )
  }

  if (outcome.kind === "developer") {
    const tDeveloper = await getTranslations("portal.developer.invite")
    return (
      <AuthShell
        title={tDeveloper("title", { org: orgName })}
        description={tDeveloper("intro")}
        mark={<Grid3x3Icon className="size-6" aria-hidden />}
      >
        <DeveloperAcceptForm token={token} email={outcome.email} />
      </AuthShell>
    )
  }

  if (outcome.kind === "owner") {
    return (
      <AuthShell
        title={tOwner("title", { org: orgName })}
        description={tOwner("intro")}
        mark={<Building2Icon className="size-6" aria-hidden />}
      >
        <OwnerAcceptForm token={token} email={outcome.email} />
      </AuthShell>
    )
  }

  /* A link that cannot be used. It is stated once, in the destructive wash with
     its glyph — the same notice a wrong password gets, because it is the same
     kind of fact — and then the only thing left to do is offered. */
  return (
    <AuthShell title={t("cannotTitle")}>
      <div className="flex flex-col gap-5">
        <AuthNotice tone="error" announce>
          {t(`states.${outcome.kind}`)}
        </AuthNotice>
        <Button asChild variant="outline" size="xl" className="w-full">
          <Link href="/login">{t("toSignIn")}</Link>
        </Button>
      </div>
    </AuthShell>
  )
}
