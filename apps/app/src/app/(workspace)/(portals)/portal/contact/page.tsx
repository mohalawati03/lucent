import type { Metadata } from "next"
import { MailIcon, PhoneIcon } from "lucide-react"
import { getTranslations } from "next-intl/server"

import { PageHeader } from "@/components/shared/page-header"
import { RecordCard, RecordCardHeader } from "@/components/shared/record-card"
import { resolveLocale } from "@/i18n/locale"
import { requirePortalTenant } from "@/lib/auth"
import { orgDisplayName, requireOrgContext } from "@/lib/org"
import { formatOmaniPhone } from "@/lib/phone"

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("portal.tenant")
  return { title: t("contact.title") }
}

/**
 * HOW TO REACH THE OFFICE.
 *
 * The card is now `RecordCard` — the workspace's own borderless 27px plane at
 * its 24px padding, with the record page's title row — rather than the 20px
 * ui/card with a ledger-ruled header this page drew when the portal had a
 * design of its own. The chrome above prints "Contact" at 32px, so the page's
 * h1 stays in the outline and comes off the screen.
 *
 * The rows themselves are unchanged in substance and in security: the office's
 * OWN phone and email out of the org context, nothing about a person, and each
 * channel a full-width tap row whose glyph rides the org's wash (§6
 * white-label). min-h-11 states the 44px target the padding was already
 * producing, so a thumb has the same row a mouse does.
 */
export default async function TenantContact() {
  const [locale, t, org] = await Promise.all([
    resolveLocale(),
    getTranslations("portal.tenant"),
    requireOrgContext(),
    requirePortalTenant(),
  ])

  const orgName = orgDisplayName(org, locale)
  const hasContact = Boolean(org.phone || org.email)

  return (
    <div className="flex w-full flex-col">
      <PageHeader title={t("contact.title")} titleHidden rule={false} />

      <RecordCard className="gap-3">
        <RecordCardHeader title={orgName} />

        {org.phone && (
          <a
            href={`tel:${org.phone.replace(/\s+/g, "")}`}
            className="-mx-2 flex min-h-11 items-center gap-3 rounded-lg px-2 py-2 text-sm text-foreground transition-colors hover:bg-brand-wash/60"
          >
            <span
              aria-hidden
              className="flex size-9 shrink-0 items-center justify-center rounded-circle bg-brand-wash"
            >
              <PhoneIcon className="size-4 text-brand-ink" />
            </span>
            {/* Re-grouped as +968 XXXX XXXX at display time (note 74b) — the
                stored value keeps whatever spacing the office typed, and a
                non-Omani number passes through untouched. The tel: href above
                stays the raw digits either way. */}
            <span className="numeric">{formatOmaniPhone(org.phone)}</span>
          </a>
        )}

        {org.email && (
          <a
            href={`mailto:${org.email}`}
            className="-mx-2 flex min-h-11 items-center gap-3 rounded-lg px-2 py-2 text-sm text-foreground transition-colors hover:bg-brand-wash/60"
          >
            <span
              aria-hidden
              className="flex size-9 shrink-0 items-center justify-center rounded-circle bg-brand-wash"
            >
              <MailIcon className="size-4 text-brand-ink" />
            </span>
            <span className="break-all">{org.email}</span>
          </a>
        )}

        {!hasContact && (
          <p className="text-sm text-muted-foreground">{t("contact.noDetails")}</p>
        )}

        {/* The office's own phone and email above are the way to reach them —
            stated plainly, with nothing promised beyond what exists (§10). It
            sits inside the card now rather than loose on the canvas: it is a
            note ABOUT these two rows, and the workspace does not leave a
            sentence floating between planes. */}
        <p className="text-2xs text-tertiary-foreground">{t("contact.note")}</p>
      </RecordCard>
    </div>
  )
}
