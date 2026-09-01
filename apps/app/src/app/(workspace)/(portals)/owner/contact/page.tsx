import type { Metadata } from "next"
import { getTranslations } from "next-intl/server"

import { OfficeContact } from "@/components/portal/owner/contact/office-contact"
import { PageHeader } from "@/components/shared/page-header"
import { requirePortalOwner } from "@/lib/auth"

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("portal.owner")
  return { title: t("contact.title") }
}

/**
 * How to reach the office. Same header rule as every other page under the shell:
 * the chrome prints "Contact" above, so the <h1> stays in the outline and comes
 * off the screen, and the band is parted from the card by canvas rather than by
 * a rule.
 */
export default async function OwnerContact() {
  const [t] = await Promise.all([
    getTranslations("portal.owner"),
    // Identity before rendering: resolve the owner of this host, or redirect.
    requirePortalOwner(),
  ])

  return (
    <div className="flex w-full flex-col">
      <PageHeader title={t("contact.title")} titleHidden rule={false} />
      <div className="flex flex-col gap-3">
        <OfficeContact />
      </div>
    </div>
  )
}
