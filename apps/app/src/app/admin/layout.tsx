import { getTranslations } from "next-intl/server"

import { EnrollmentFlow } from "@/components/auth/mfa/enrollment-flow"
import { requirePlatformAdmin } from "@/lib/admin"
import { listFactors } from "@/lib/auth/mfa"

/**
 * The bare shell for Lucent's own level-1 admin surface (spec §11). It carries
 * NONE of the customer workspace's chrome — no product switcher, no org
 * branding, no sidebar — because it belongs to no organisation. It is reachable
 * only through the proxy's admin-host rewrite (a customer host is refused before
 * it ever gets here), and the gate below is the second lock: a non-admin gets a
 * plain 404, and an admin who has not cleared 2FA is blocked with a reason
 * rather than waved through.
 */
export default async function AdminLayout({ children }: { children: React.ReactNode }) {
  const gate = await requirePlatformAdmin()
  const t = await getTranslations("adminAuth")

  if (!gate.ok) {
    // Reaching here means the caller IS a platform admin (requirePlatformAdmin
    // 404s a non-admin) but has not cleared aal2 this session. The whole /admin
    // subtree sits under this gated layout, so this block is the ONLY place an
    // admin can reach to step up — it hosts the enrolment/step-up flow inline.
    // On success the flow refreshes; the gate then passes and the surface loads.
    // The session is definitionally aal1 here (the gate refused aal2), so the
    // only thing to learn is whether a factor already exists: enrol vs. step up.
    const factors = await listFactors()
    const hasVerified = factors.some((f) => f.status === "verified")

    return (
      <div className="mx-auto flex min-h-svh w-full max-w-xl flex-col justify-center gap-6 px-6 py-12">
        <div className="flex flex-col gap-2 text-center">
          <h1 className="text-xl font-semibold">{t("twoFactorRequiredTitle")}</h1>
          <p className="text-muted-foreground">{t("twoFactorRequiredBody")}</p>
        </div>
        <EnrollmentFlow
          factors={factors}
          steppedUp={false}
          hasVerified={hasVerified}
          variant="admin"
        />
      </div>
    )
  }

  return (
    <div className="flex min-h-svh flex-col">
      <header className="flex items-center gap-3 border-b border-border bg-card px-4 py-3 md:px-8">
        <span className="font-semibold tracking-tight">{t("brand")}</span>
        <span className="ms-auto text-sm text-muted-foreground">{gate.admin.email}</span>
      </header>
      <main id="main" className="flex-1 px-4 py-6 md:px-8">
        {children}
      </main>
    </div>
  )
}
