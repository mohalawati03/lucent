import Link from "next/link"
import { getTranslations } from "next-intl/server"

import { AdminNav } from "@/components/admin/admin-nav"
import {
  listCancellationIntents,
  listOrganizations,
  parseCancellationReason,
  type AdminOrg,
} from "@/components/admin/data"
import { EmptyState } from "@/components/shared/empty-state"
import { PageHeader } from "@/components/shared/page-header"
import { Badge } from "@/components/ui/badge"
import type { Locale } from "@/i18n/config"
import { resolveLocale } from "@/i18n/locale"
import { PRODUCT } from "@/lib/auth"
import { displayName, formatDate } from "@/lib/format"
import { cn } from "@/lib/utils"

/**
 * The Cancellations page (0042): the founder's call-them-back list. Two
 * sections, in the order they can still be acted on — LEAVING, clients whose
 * term ends on purpose (cancel_at_period_end and not yet cancelled), each with
 * the parsed reason and the owner's contact front and centre, because the one
 * useful thing to do with a pending cancellation is to pick up the phone
 * before the date; and CANCELLED, the quiet history of clients already gone.
 *
 * The reason arrives as the frozen '<code> — <free text>' convention and is
 * parsed in the data layer; a legacy value shows honestly as "other" with the
 * customer's own words kept whole. Pre-0041 the intent columns are not there
 * at all and the page stands down to one dashed note, the same voice the
 * subscribers page uses for a table that has not arrived yet.
 */
export default async function AdminCancellationsPage() {
  const locale = (await resolveLocale()) as Locale
  const t = await getTranslations("admin.cancellations")
  const tDetail = await getTranslations("admin.detail")

  // The direct intents read is the availability signal — a merged row cannot
  // distinguish "no cancellation pending" from "the columns are not there" —
  // and the SAME rows are threaded into listOrganizations, so the page can
  // never say "nobody leaving" off one fetch while judging availability off
  // another.
  const intents = await listCancellationIntents()
  const orgs = await listOrganizations({ intents })

  const leaving = orgs.filter(
    (org) => org.cancelAtPeriodEnd && org.status !== "cancelled"
  )
  const cancelled = orgs.filter((org) => org.status === "cancelled")

  const reasonOf = (org: AdminOrg) =>
    parseCancellationReason(org.cancellationReason)

  const contactBlock = (org: AdminOrg, prominent: boolean) => {
    const contact = org.ownerContact
    if (!contact) {
      return (
        <span className="text-sm text-muted-foreground">{t("noContact")}</span>
      )
    }
    const name = displayName(contact.name, contact.nameAr, locale)
    return (
      <div className="flex flex-col gap-0.5">
        {name !== "" && (
          <span
            className={cn(
              "text-sm",
              prominent ? "font-medium text-foreground" : "text-foreground"
            )}
          >
            {name}
          </span>
        )}
        {/* An address and a number are latin-and-digits and must not reorder
            under an RTL page direction. */}
        {contact.email && (
          <span dir="ltr" className="numeric text-sm text-foreground">
            {contact.email}
          </span>
        )}
        {contact.phone && (
          <span dir="ltr" className="numeric text-sm text-foreground">
            {contact.phone}
          </span>
        )}
        {contact.source === "invited" && (
          <span className="text-xs text-muted-foreground">
            {tDetail("ownerInvited")}
          </span>
        )}
        {contact.source === "checkout" && (
          <span className="text-xs text-muted-foreground">
            {tDetail("ownerFromCheckout")}
          </span>
        )}
      </div>
    )
  }

  const reasonBlock = (org: AdminOrg) => {
    const reason = reasonOf(org)
    if (!reason) {
      return (
        <span className="text-sm text-muted-foreground">{t("noReason")}</span>
      )
    }
    return (
      <span className="flex flex-wrap items-center gap-2">
        <Badge variant="outline">{t(`reason_${reason.code}`)}</Badge>
        {reason.text && (
          <span className="text-sm text-foreground">{reason.text}</span>
        )}
      </span>
    )
  }

  return (
    <>
      <AdminNav active="cancellations" />
      <PageHeader title={t("title")} description={t("description")} />

      {intents === null ? (
        /* 0041 not applied to this database yet: the intent columns simply
           are not there. A quiet note, not an error — nothing is wrong, the
           page is just early. */
        <div className="rounded-lg border border-dashed border-border bg-card px-4 py-6">
          <p className="max-w-prose text-sm text-muted-foreground">
            {t("unavailable")}
          </p>
        </div>
      ) : (
        <div className="flex flex-col gap-10">
          {/* ── leaving ─────────────────────────────────────────────────── */}
          <section className="flex flex-col gap-3" aria-labelledby="cancellations-leaving">
            <div>
              <h2 id="cancellations-leaving" className="heading text-base">
                {t("leavingTitle")}
              </h2>
              <p className="pt-1 text-sm text-muted-foreground">
                {t("leavingDescription")}
              </p>
            </div>

            {leaving.length === 0 ? (
              <EmptyState
                title={t("leavingEmptyTitle")}
                body={t("leavingEmptyBody")}
              />
            ) : (
              <div className="flex flex-col gap-3">
                {leaving.map((org) => (
                  <article
                    key={org.id}
                    className="flex flex-col gap-4 rounded-lg border border-border bg-card px-4 py-4"
                  >
                    <div className="flex flex-wrap items-center gap-3">
                      <Link
                        href={`/admin/organizations/${org.id}`}
                        className="heading text-base text-foreground underline-offset-4 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                      >
                        {displayName(org.nameEn, org.nameAr, locale)}
                      </Link>
                      <span
                        dir="ltr"
                        className="numeric text-xs text-muted-foreground"
                      >
                        {org.slug}
                      </span>
                    </div>

                    <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                      <div className="flex flex-col gap-1">
                        <span className="label-caps text-muted-foreground">
                          {t("endsOn")}
                        </span>
                        <span className="numeric tabular-nums text-sm text-foreground">
                          {formatDate(org.currentPeriodEnd, locale)}
                        </span>
                      </div>
                      <div className="flex flex-col gap-1">
                        <span className="label-caps text-muted-foreground">
                          {t("requestedAt")}
                        </span>
                        <span className="numeric tabular-nums text-sm text-foreground">
                          {formatDate(org.cancellationRequestedAt, locale)}
                        </span>
                      </div>
                      <div className="col-span-2 flex flex-col gap-1">
                        <span className="label-caps text-muted-foreground">
                          {t("reason")}
                        </span>
                        {reasonBlock(org)}
                      </div>
                    </div>

                    {/* The call-back block: the whole point of the section.
                        A sunken band so the eye lands on who to ring. */}
                    <div className="flex flex-col gap-1 rounded-md bg-muted/40 px-3 py-2.5">
                      <span className="label-caps text-muted-foreground">
                        {t("contact")}
                      </span>
                      {contactBlock(org, true)}
                    </div>
                  </article>
                ))}
              </div>
            )}
          </section>

          {/* ── cancelled ───────────────────────────────────────────────── */}
          <section className="flex flex-col gap-3" aria-labelledby="cancellations-history">
            <div>
              <h2 id="cancellations-history" className="heading text-base">
                {t("cancelledTitle")}
              </h2>
              <p className="pt-1 text-sm text-muted-foreground">
                {t("cancelledDescription")}
              </p>
            </div>

            {cancelled.length === 0 ? (
              <EmptyState
                title={t("cancelledEmptyTitle")}
                body={t("cancelledEmptyBody")}
              />
            ) : (
              <div className="overflow-x-auto rounded-lg border border-border">
                <table className="w-full min-w-[48rem] border-collapse text-sm">
                  <thead>
                    <tr>
                      <th scope="col" className={th}>
                        {t("colOrg")}
                      </th>
                      <th scope="col" className={th}>
                        {t("colCancelledOn")}
                      </th>
                      <th scope="col" className={th}>
                        {t("colReason")}
                      </th>
                      <th scope="col" className={th}>
                        {t("colContact")}
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {cancelled.map((org) => {
                      // org_products.cancelled_at is stamped only by the admin
                      // path (admin_set_product_status) — the self-serve flow
                      // never writes it. There the sweep flips the org to
                      // cancelled once current_period_end passes, so the
                      // period end IS the cancellation date to within a day,
                      // and the merged row's currentPeriodEnd stands in when
                      // the product row carries no stamp.
                      const cancelledAt =
                        org.products.find((p) => p.product === PRODUCT)
                          ?.cancelledAt ?? org.currentPeriodEnd
                      return (
                        <tr key={org.id} className="hover:bg-accent/40">
                          <td className={td}>
                            <Link
                              href={`/admin/organizations/${org.id}`}
                              className="flex flex-col gap-0.5 rounded-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                            >
                              <span className="font-medium text-foreground">
                                {displayName(org.nameEn, org.nameAr, locale)}
                              </span>
                              <span
                                dir="ltr"
                                className="numeric text-xs text-muted-foreground"
                              >
                                {org.slug}
                              </span>
                            </Link>
                          </td>
                          <td
                            className={cn(
                              td,
                              "numeric whitespace-nowrap text-xs text-muted-foreground"
                            )}
                          >
                            {formatDate(cancelledAt, locale)}
                          </td>
                          <td className={td}>{reasonBlock(org)}</td>
                          <td className={td}>{contactBlock(org, false)}</td>
                        </tr>
                      )
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </div>
      )}
    </>
  )
}

const th =
  "sticky top-0 z-10 border-b border-border bg-card px-3 py-2 text-start text-xs font-semibold text-muted-foreground"
const td = "border-b border-border px-3 py-2.5 align-middle"
