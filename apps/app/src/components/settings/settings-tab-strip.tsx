import { getTranslations } from "next-intl/server"

import { SettingsTabs, type SettingsTab } from "@/components/settings/settings-tabs"
import { getSessionUser, hasProductRole } from "@/lib/auth"

/**
 * The settings tab strip, composed ONCE for every surface that belongs under
 * it (founder note 71). "My profile" lives OUTSIDE the /settings layout — it
 * is behind requireSessionUser() alone because a staff member needs their own
 * name and photo while the settings shell is manager-gated — so when it drew
 * only its own header, opening it REPLACED the strip and the founder had to
 * click Back to reach the next tab. The strip is not the layout's furniture;
 * it is the map of the whole settings surface, so any page that appears ON
 * that map renders it. This component owns the tab list, and the layout and
 * the profile page both mount it, which is what keeps the two copies from
 * drifting apart.
 *
 * It reads the session itself and renders NOTHING for a plain staff member:
 * on their profile page there is no settings surface to map, and a strip of
 * links that all bounce would be worse than no strip. Owner-only tabs are
 * simply absent for a manager, so the strip never advertises a page the
 * reader cannot open.
 */
export const SettingsTabStrip = async () => {
  const user = await getSessionUser()
  if (!user || !hasProductRole(user, "property", "manager")) return null

  const t = await getTranslations("property.settings")
  const isOwner = hasProductRole(user, "property", "owner")

  const tabs: SettingsTab[] = [
    { href: "/settings", label: t("tabs.team"), exact: true },
    // #10: the one tab whose page lives outside the /settings shell (see the
    // note above) — listed here anyway, first among the personal tabs,
    // because this strip is where a manager looks for anything they can
    // change, and prefix matching lights it up when the reader is there.
    { href: "/profile", label: t("tabs.profile") },
    // Manager+ (§8.5.1: the office configures where tenants transfer rent).
    { href: "/settings/payee", label: t("tabs.payee") },
    // §8.13: per-user email notification preferences.
    { href: "/settings/notifications", label: t("tabs.notifications") },
    // §16: each person may protect their own account with a second factor; the
    // org owner is additionally required to before the owner-only surfaces.
    { href: "/settings/security", label: t("tabs.security") },
    ...(isOwner
      ? [
          // §6: the logo and colours get their own clearly-named tab, first of
          // the owner tabs, so an owner scanning the strip finds "Branding".
          { href: "/settings/branding", label: t("tabs.branding") },
          { href: "/settings/organisation", label: t("tabs.organisation") },
          // §11: the office's commercial relationship with Lucent — plan,
          // renewal, cancellation and Lucent's own invoices — is the owner's
          // surface alone, like everything else money-shaped in this block.
          { href: "/settings/subscription", label: t("tabs.subscription") },
          { href: "/settings/numbering", label: t("tabs.numbering") },
          // §8.5.1: connecting a merchant account is the owner's own act.
          { href: "/settings/gateways", label: t("tabs.gateways") },
        ]
      : []),
  ]

  return <SettingsTabs tabs={tabs} />
}
