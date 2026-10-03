import Link from "next/link"
import { getTranslations } from "next-intl/server"

import { listAccountFlags } from "@/components/admin/data"
import { ReviewFlagButton } from "@/components/admin/review-flag-button"
import { EmptyState } from "@/components/shared/empty-state"
import { PageHeader } from "@/components/shared/page-header"
import type { Locale } from "@/i18n/config"
import { resolveLocale } from "@/i18n/locale"
import { displayName, formatNumber } from "@/lib/format"

/**
 * ACCOUNT REVIEW (0066, B3) — the quiet flags. None of them blocks anything
 * and none is an accusation: each says where to look, with the numbers behind
 * it, and one tap ("Reviewed") quiets it until its number doubles. Most will
 * be an old office with a genuinely long history — exactly the client Lucent
 * wants. No email goes out from here and nothing is suspended; the hard
 * blocks in the database are the enforcement, and the product is the rest.
 */
export default async function AdminReviewPage() {
  const locale = (await resolveLocale()) as Locale
  const t = await getTranslations("admin.review")
  const flags = await listAccountFlags()

  return (
    <>
      <PageHeader title={t("title")} description={t("description")} />

      {flags === null ? (
        <div className="rounded-lg border border-dashed border-border bg-card px-4 py-6">
          <p className="max-w-prose text-sm text-muted-foreground">{t("unavailable")}</p>
        </div>
      ) : flags.length === 0 ? (
        <EmptyState title={t("emptyTitle")} body={t("emptyBody")} />
      ) : (
        <ul className="grid grid-cols-1 gap-3 lg:grid-cols-2">
          {flags.map((f) => (
            <li
              key={`${f.orgId}-${f.flag}`}
              className="flex flex-col gap-3 rounded-lg border border-border bg-card px-4 py-4"
            >
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="flex min-w-0 flex-col gap-1">
                  <Link
                    href={`/admin/organizations/${f.orgId}`}
                    className="font-medium text-foreground hover:underline"
                  >
                    {displayName(f.nameEn, f.nameAr, locale)}
                  </Link>
                  <span className="text-sm font-medium text-brand-ink">{t(`flags.${f.flag}.title`)}</span>
                </div>
                <ReviewFlagButton orgId={f.orgId} flag={f.flag} metric={f.metric} />
              </div>
              <p className="text-sm text-muted-foreground">{t(`flags.${f.flag}.why`)}</p>
              <dl className="flex flex-wrap gap-x-6 gap-y-1 text-sm">
                {Object.entries(f.detail).map(([key, value]) => (
                  <div key={key} className="flex gap-1.5">
                    <dt className="text-muted-foreground">{t(`figures.${key}`)}:</dt>
                    <dd className="numeric tabular-nums text-foreground">{formatNumber(value, locale)}</dd>
                  </div>
                ))}
              </dl>
            </li>
          ))}
        </ul>
      )}
    </>
  )
}
