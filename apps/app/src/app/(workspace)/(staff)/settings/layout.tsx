import { getTranslations } from "next-intl/server"

import { SettingsTabStrip } from "@/components/settings/settings-tab-strip"
import { PageHeader } from "@/components/shared/page-header"
import { hasProductRole, requireProductRole } from "@/lib/auth"

/**
 * The settings shell (§8.12). Manager+ reaches it at all; the org-profile and
 * numbering tabs are owner-only, so a manager is shown Team alone and the two
 * owner pages guard themselves as well (defence in depth on top of RLS).
 *
 * The tab list itself lives in SettingsTabStrip (note 71): "My profile" is a
 * settings tab whose page sits OUTSIDE this layout, and it must show the same
 * strip — one component, mounted by both, is what keeps the map identical
 * wherever the reader is standing on it.
 */
export default async function SettingsLayout({
  children,
}: {
  children: React.ReactNode
}) {
  const user = await requireProductRole("property", "manager")
  const t = await getTranslations("property.settings")
  const isOwner = hasProductRole(user, "property", "owner")

  return (
    <div className="mx-auto max-w-3xl">
      {/* The subtitle names only the tabs the reader actually has: the owner
          hears about the organisation profile and numbering, a manager does
          not — those tabs are absent for them. */}
      <PageHeader
        title={t("title")}
        description={isOwner ? t("subtitle") : t("subtitleManager")}
      />
      <SettingsTabStrip />
      {children}
    </div>
  )
}
