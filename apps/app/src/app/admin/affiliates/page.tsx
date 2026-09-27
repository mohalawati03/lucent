import Link from "next/link"
import { getTranslations } from "next-intl/server"

import { EmptyState } from "@/components/shared/empty-state"
import { PageHeader } from "@/components/shared/page-header"
import { Badge } from "@/components/ui/badge"
import type { Locale } from "@/i18n/config"
import { resolveLocale } from "@/i18n/locale"
import { listAffiliates } from "@/lib/admin-affiliates"
import { formatDate, formatMoney, formatNumber } from "@/lib/format"

const th =
  "sticky top-0 z-10 border-b border-border bg-card px-3 py-2 text-start text-xs font-semibold text-muted-foreground"
const td = "border-b border-border px-3 py-2.5 align-middle"

/**
 * The referral programme's partners (0047): who they are, whether they are
 * active, what their links have done, and what Lucent owes each of them —
 * pending, ready to pay, and paid. Flags count referrals the database marked
 * (the partner's own network or device, a self-referral).
 */
export default async function AdminAffiliatesPage() {
  const [locale, t, affiliates] = await Promise.all([
    resolveLocale() as Promise<Locale>,
    getTranslations("admin.affiliates"),
    listAffiliates(),
  ])

  return (
    <>
      <PageHeader title={t("title")} description={t("description")} />
      {affiliates === null ? (
        <div className="rounded-lg border border-dashed border-border bg-card px-4 py-6">
          <p className="max-w-prose text-sm text-muted-foreground">{t("unavailable")}</p>
        </div>
      ) : affiliates.length === 0 ? (
        <EmptyState title={t("emptyTitle")} body={t("emptyBody")} />
      ) : (
        <div className="overflow-hidden rounded-card bg-card">
          <table className="w-full text-sm">
            <thead>
              <tr>
                <th className={th}>{t("partner")}</th>
                <th className={th}>{t("code")}</th>
                <th className={th}>{t("status")}</th>
                <th className={`${th} text-end`}>{t("clicks")}</th>
                <th className={`${th} text-end`}>{t("signups")}</th>
                <th className={`${th} text-end`}>{t("converted")}</th>
                <th className={`${th} text-end`}>{t("pending")}</th>
                <th className={`${th} text-end`}>{t("ready")}</th>
                <th className={`${th} text-end`}>{t("paid")}</th>
              </tr>
            </thead>
            <tbody>
              {affiliates.map((a) => (
                <tr key={a.id} className="hover:bg-muted/40">
                  <td className={td}>
                    <Link href={`/admin/affiliates/${a.id}`} className="font-medium hover:underline">
                      {a.full_name}
                    </Link>
                    <div className="text-xs text-muted-foreground" dir="ltr">
                      {a.email} · {formatDate(a.created_at, locale)}
                    </div>
                  </td>
                  <td className={`${td} numeric`} dir="ltr">
                    {a.code}
                  </td>
                  <td className={td}>
                    <span className="flex flex-wrap gap-1">
                      <Badge variant={a.status === "active" ? "outline" : "overdue"}>
                        {t(`statuses.${a.status}`)}
                      </Badge>
                      {!a.email_verified ? <Badge variant="pending">{t("unverified")}</Badge> : null}
                      {a.flagged > 0 ? (
                        <Badge variant="bounced">{t("flagged", { count: a.flagged })}</Badge>
                      ) : null}
                    </span>
                  </td>
                  <td className={`${td} numeric text-end`}>{formatNumber(a.clicks, locale)}</td>
                  <td className={`${td} numeric text-end`}>{formatNumber(a.signups, locale)}</td>
                  <td className={`${td} numeric text-end`}>{formatNumber(a.converted, locale)}</td>
                  <td className={`${td} numeric text-end`} dir="ltr">{formatMoney(a.pending_baisa, locale)}</td>
                  <td className={`${td} numeric text-end font-medium`} dir="ltr">{formatMoney(a.eligible_baisa, locale)}</td>
                  <td className={`${td} numeric text-end`} dir="ltr">{formatMoney(a.paid_baisa, locale)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  )
}
