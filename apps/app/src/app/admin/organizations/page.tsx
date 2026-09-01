import Link from "next/link"
import { getTranslations } from "next-intl/server"

import { AdminNav } from "@/components/admin/admin-nav"
import { CreateOrgDialog } from "@/components/admin/create-org-dialog"
import { listOrganizations } from "@/components/admin/data"
import { ReasonDialog } from "@/components/admin/reason-dialog"
import {
  reactivateOrganization,
  suspendOrganization,
} from "@/components/admin/actions"
import { StatusBadge } from "@/components/admin/status-badge"
import { EmptyState } from "@/components/shared/empty-state"
import { PageHeader } from "@/components/shared/page-header"
import type { Locale } from "@/i18n/config"
import { resolveLocale } from "@/i18n/locale"
import { PRODUCT } from "@/lib/auth"
import { displayName, formatDate } from "@/lib/format"
import { cn } from "@/lib/utils"

/**
 * The organisation register (§11): a dense, sortable-by-recency table with the
 * commercial facts a platform admin needs at a glance — status, unit count, the
 * workspace state, billing cycle — and the create / suspend / reactivate controls,
 * each of which routes through a stated-reason RPC that audits itself. The
 * workspace enable/disable and impersonation live one click deeper, on the org's page.
 *
 * Last-login and in-app activity are deliberately absent: those are the customer's
 * data, readable only under a live support/impersonation session (0006), never on
 * this cross-org list. The register shows what Lucent sells and runs, not what a
 * tenant does.
 */
export default async function AdminOrganizationsPage() {
  const locale = (await resolveLocale()) as Locale
  const t = await getTranslations("admin.orgs")
  const tStatus = await getTranslations("admin.status")
  const tActions = await getTranslations("admin.actions")

  const orgs = await listOrganizations()

  const th =
    "sticky top-0 z-10 border-b border-border bg-card px-3 py-2 text-start text-xs font-semibold text-muted-foreground"
  const td = "border-b border-border px-3 py-2.5 align-middle"

  return (
    <>
      <AdminNav active="organizations" />
      <PageHeader
        title={t("title")}
        description={t("description")}
        actions={<CreateOrgDialog />}
      />

      {orgs.length === 0 ? (
        <EmptyState
          title={t("emptyTitle")}
          body={t("emptyBody")}
          action={<CreateOrgDialog />}
        />
      ) : (
        <div className="flex flex-col gap-3">
          <p className="text-sm text-muted-foreground">
            {t("count", { count: orgs.length })}
          </p>
          <div className="overflow-x-auto rounded-lg border border-border">
            <table className="w-full min-w-[52rem] border-collapse text-sm">
              <thead>
                <tr>
                  <th scope="col" className={th}>
                    {t("colName")}
                  </th>
                  <th scope="col" className={th}>
                    {t("colStatus")}
                  </th>
                  <th scope="col" className={cn(th, "text-end")}>
                    {t("colUnits")}
                  </th>
                  <th scope="col" className={th}>
                    {t("colProducts")}
                  </th>
                  <th scope="col" className={th}>
                    {t("colCycle")}
                  </th>
                  <th scope="col" className={th}>
                    {t("colCreated")}
                  </th>
                  <th scope="col" className={cn(th, "text-end")}>
                    {t("colActions")}
                  </th>
                </tr>
              </thead>
              <tbody>
                {orgs.map((org) => {
                  const name = displayName(org.nameEn, org.nameAr, locale)
                  const writable =
                    org.status !== "read_only" && org.status !== "cancelled"
                  // The ONE workspace subscription: the property row in
                  // org_products (storage unchanged, framing org-level).
                  const workspace =
                    org.products.find((p) => p.product === PRODUCT) ?? null
                  return (
                    <tr key={org.id} className="hover:bg-accent/40">
                      <td className={td}>
                        <Link
                          href={`/admin/organizations/${org.id}`}
                          className="flex flex-col gap-0.5 rounded-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                        >
                          <span className="font-medium text-foreground">
                            {name}
                          </span>
                          <span className="numeric text-xs text-muted-foreground">
                            {org.slug}
                          </span>
                        </Link>
                      </td>
                      <td className={td}>
                        <StatusBadge
                          status={org.status}
                          label={tStatus(org.status)}
                        />
                      </td>
                      <td className={cn(td, "text-end")}>
                        <span className="numeric tabular-nums text-foreground">
                          {new Intl.NumberFormat(
                            locale === "ar" ? "ar-OM-u-nu-latn" : "en-OM"
                          ).format(org.billedUnits)}
                        </span>
                      </td>
                      <td className={td}>
                        {workspace === null ? (
                          <span className="text-xs text-muted-foreground">
                            {t("noProducts")}
                          </span>
                        ) : (
                          <span
                            className={cn(
                              "inline-flex items-center rounded-md border px-1.5 py-0.5 text-xs",
                              workspace.status === "active" ||
                                workspace.status === "trial"
                                ? "border-border text-foreground"
                                : "border-dashed border-border text-muted-foreground"
                            )}
                          >
                            {tStatus(workspace.status)}
                          </span>
                        )}
                      </td>
                      <td className={td}>
                        <span className="text-xs text-muted-foreground">
                          {org.billingCycle === "annual"
                            ? t("cycleAnnual")
                            : t("cycleMonthly")}
                        </span>
                      </td>
                      <td className={cn(td, "numeric whitespace-nowrap text-xs text-muted-foreground")}>
                        {formatDate(org.createdAt, locale)}
                      </td>
                      <td className={cn(td, "text-end")}>
                        <div className="flex items-center justify-end gap-2">
                          {writable ? (
                            <ReasonDialog
                              triggerLabel={tActions("suspend")}
                              triggerVariant="outline"
                              triggerSize="sm"
                              title={tActions("suspendTitle")}
                              body={tActions("suspendBody")}
                              confirmLabel={tActions("suspend")}
                              confirmVariant="destructive"
                              reasonLabel={tActions("reason")}
                              reasonPlaceholder={tActions("reasonPlaceholder")}
                              action={suspendOrganization.bind(null, org.id)}
                            />
                          ) : (
                            <ReasonDialog
                              triggerLabel={tActions("reactivate")}
                              triggerVariant="outline"
                              triggerSize="sm"
                              title={tActions("reactivateTitle")}
                              body={tActions("reactivateBody")}
                              confirmLabel={tActions("reactivate")}
                              reasonLabel={tActions("reason")}
                              reasonPlaceholder={tActions("reasonPlaceholder")}
                              action={reactivateOrganization.bind(null, org.id)}
                            />
                          )}
                          <Link
                            href={`/admin/organizations/${org.id}`}
                            className="inline-flex h-7 items-center rounded-md border border-border px-2 text-xs font-medium text-foreground transition-colors hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring pointer-coarse:h-11 pointer-coarse:px-3"
                          >
                            {t("view")}
                          </Link>
                        </div>
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </>
  )
}
