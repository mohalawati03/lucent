import { getTranslations } from "next-intl/server"

import { ClientsRegister, type ClientRow } from "@/components/admin/clients-register"
import { CreateOrgDialog } from "@/components/admin/create-org-dialog"
import { listOrganizations, listSubscriptionMeters } from "@/components/admin/data"
import { EmptyState } from "@/components/shared/empty-state"
import { PageHeader } from "@/components/shared/page-header"
import type { Locale } from "@/i18n/config"
import { resolveLocale } from "@/i18n/locale"
import { meterMonth, paidMonths } from "@/lib/billing/pricing"
import { displayName, formatDate, formatMoney } from "@/lib/format"

/**
 * The Clients register (§11, reframed by 0042): every client Lucent serves,
 * with the commercial facts AND the person to call — owner contact off the
 * 0042 directory with the checkout request as fallback, cycle, units, status,
 * renewal date and the monthly value of the account. Filtering (status, cycle,
 * free text over name / address / owner) happens in the browser inside
 * ClientsRegister: the server formats every row once, in the reader's locale,
 * and hands the register the whole small-N set.
 *
 * Suspend / reactivate / impersonate live on the client's own page now — the
 * register is for finding and comparing, the detail page is for acting.
 * Last-login and in-app activity stay deliberately absent: those are the
 * customer's data, readable only under a live support session (0006).
 */
export default async function AdminOrganizationsPage() {
  const locale = (await resolveLocale()) as Locale
  const t = await getTranslations("admin.orgs")
  const tDetail = await getTranslations("admin.detail")

  const [orgs, meters] = await Promise.all([listOrganizations(), listSubscriptionMeters()])

  const nf = new Intl.NumberFormat(
    locale === "ar" ? "ar-OM-u-nu-latn" : "en-OM"
  )

  const rows: ClientRow[] = orgs.map((org) => {
    const ownerName = org.ownerContact
      ? displayName(org.ownerContact.name, org.ownerContact.nameAr, locale)
      : ""
    return {
      id: org.id,
      name: displayName(org.nameEn, org.nameAr, locale),
      slug: org.slug,
      status: org.status,
      cycle: org.billingCycle,
      unitsLabel: nf.format(org.billedUnits),
      periodEnd: formatDate(org.currentPeriodEnd, locale),
      // The monthly-equivalent worth of the account, off the meter (0064):
      // the bracket or agreed rate, the 25 / 250 OMR minimum and maximum, and
      // an annual term's ten paid months spread over twelve. A database
      // without the meter prices the billed count at list terms.
      monthlyEquivalent: t("amountPerMonth", {
        amount: formatMoney(
          meters?.get(org.id)?.mrrBaisa ??
            Math.round((meterMonth(org.billedUnits).amountBaisa * paidMonths(org.billingCycle)) / (org.billingCycle === "annual" ? 12 : 1)),
          locale
        ),
      }),
      ownerName: ownerName === "" ? null : ownerName,
      ownerEmail: org.ownerContact?.email ?? null,
      ownerPhone: org.ownerContact?.phone ?? null,
      // Where the contact came from: a pending invitation or the checkout
      // form's own entry reads differently from an accepted owner, and the
      // register should say so in the same words the detail page uses.
      ownerCaption:
        org.ownerContact?.source === "invited"
          ? tDetail("ownerInvited")
          : org.ownerContact?.source === "checkout"
            ? tDetail("ownerFromCheckout")
            : null,
      // Both languages of the org and owner names, so a search in either
      // script finds the row whatever locale the session displays.
      searchText: [
        org.nameEn,
        org.nameAr,
        org.ownerContact?.name,
        org.ownerContact?.nameAr,
      ]
        .filter(Boolean)
        .join(" "),
      // A cancelled org's standing flag is history, not a pending exit — the
      // badge belongs only on a row that is still on its way out.
      cancelPending: org.cancelAtPeriodEnd && org.status !== "cancelled",
    }
  })

  return (
    <>
      <PageHeader
        title={t("title")}
        description={t("description")}
        actions={<CreateOrgDialog />}
      />

      {rows.length === 0 ? (
        <EmptyState
          title={t("emptyTitle")}
          body={t("emptyBody")}
          action={<CreateOrgDialog />}
        />
      ) : (
        <ClientsRegister rows={rows} />
      )}
    </>
  )
}
