import { MailIcon, PhoneIcon } from "lucide-react"
import { getTranslations } from "next-intl/server"

import { RecordCard, RecordCardHeader } from "@/components/shared/record-card"
import { resolveLocale } from "@/i18n/locale"
import { orgDisplayName, requireOrgContext } from "@/lib/org"
import { formatOmaniPhone } from "@/lib/phone"

/**
 * The landlord's "contact the office" card (§9). A simple, honest affordance:
 * the office's own public phone and email (carried on the org branding blob), as
 * tel: and mailto: links — the direct channel, stated plainly with nothing
 * promised beyond it. Read-only.
 *
 * The plane is the workspace's own (shared/record-card): porcelain, borderless,
 * headed by the office's name at the card-title rung with no ledger rule — the
 * canvas is what parts it from the note below. Each channel stays a full-width
 * tap row whose glyph rides the org's wash, which is the one non-neutral colour
 * on the page and comes from the branding chain, so a Branding save repaints it
 * in both palettes (§6 white-label).
 *
 * pointer-coarse:min-h-11 on the rows: on a phone these two lines ARE the page,
 * and a 36px row is not a target.
 */
export const OfficeContact = async () => {
  const [locale, t, org] = await Promise.all([
    resolveLocale(),
    getTranslations("portal.owner"),
    requireOrgContext(),
  ])

  const orgName = orgDisplayName(org, locale)
  const hasContact = Boolean(org.phone || org.email)

  return (
    <>
      <RecordCard as="section">
        <RecordCardHeader title={orgName} />
        <div className="flex flex-col gap-1">
          {org.phone && (
            <a
              href={`tel:${org.phone.replace(/\s+/g, "")}`}
              className="-mx-2 flex items-center gap-3 rounded-md px-2 py-2 text-sm text-foreground transition-colors duration-150 motion-reduce:transition-none hover:bg-brand-wash/60 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none pointer-coarse:min-h-11"
            >
              <span
                aria-hidden
                className="flex size-9 shrink-0 items-center justify-center rounded-circle bg-brand-wash"
              >
                <PhoneIcon className="size-4 text-brand-ink" />
              </span>
              {/* Re-grouped as +968 XXXX XXXX at display time (note 74b) — the
                  stored value keeps whatever spacing the office typed, and a
                  non-Omani number passes through untouched. The tel: href
                  above stays the raw digits either way. */}
              <span className="numeric">{formatOmaniPhone(org.phone)}</span>
            </a>
          )}

          {org.email && (
            <a
              href={`mailto:${org.email}`}
              className="-mx-2 flex items-center gap-3 rounded-md px-2 py-2 text-sm text-foreground transition-colors duration-150 motion-reduce:transition-none hover:bg-brand-wash/60 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none pointer-coarse:min-h-11"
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
        </div>
      </RecordCard>

      {/* The office's own phone and email above are the way to reach them —
          stated plainly, with nothing promised beyond what exists (§9). */}
      <p className="text-sm text-muted-foreground">{t("contact.note")}</p>
    </>
  )
}
