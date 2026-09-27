import Link from "next/link"
import { getTranslations } from "next-intl/server"

import { MarkAllRead } from "@/components/admin/mark-all-read"
import { EmptyState } from "@/components/shared/empty-state"
import { PageHeader } from "@/components/shared/page-header"
import type { Locale } from "@/i18n/config"
import { resolveLocale } from "@/i18n/locale"
import { getNotificationFeed } from "@/lib/admin-affiliates"
import { formatDate } from "@/lib/format"
import { cn } from "@/lib/utils"

/**
 * Lucent's own notification centre (0047): new partners, referrals the moment
 * they happen, referred clients going yearly, commissions ready to pay, and
 * anything that looks like gaming the programme. The same events are emailed
 * to ADMIN_NOTIFY_EMAIL; this is where they stay.
 */
export default async function AdminNotificationsPage() {
  const [locale, t, feed] = await Promise.all([
    resolveLocale() as Promise<Locale>,
    getTranslations("admin.notifications"),
    getNotificationFeed(100),
  ])

  return (
    <>
      <PageHeader title={t("title")} description={t("description")} />
      {feed === null ? (
        <div className="rounded-lg border border-dashed border-border bg-card px-4 py-6">
          <p className="max-w-prose text-sm text-muted-foreground">{t("unavailable")}</p>
        </div>
      ) : feed.items.length === 0 ? (
        <EmptyState title={t("emptyTitle")} body={t("emptyBody")} />
      ) : (
        <div className="flex flex-col gap-3">
          <div className="flex items-center justify-between">
            <p className="text-sm text-muted-foreground">{t("unread", { count: feed.unread })}</p>
            {feed.unread > 0 ? <MarkAllRead label={t("markAllRead")} /> : null}
          </div>
          <ul className="flex flex-col gap-2">
            {feed.items.map((item) => {
              const title = locale === "ar" ? item.title_ar : item.title_en
              const body = locale === "ar" ? item.body_ar : item.body_en
              const suspicious = item.kind === "affiliate_suspicious"
              return (
                <li
                  key={item.id}
                  className={cn(
                    "flex flex-col gap-1 rounded-card bg-card px-5 py-3.5",
                    !item.read_at && "ring-1 ring-primary/30",
                    suspicious && "bg-overdue-surface"
                  )}
                >
                  <div className="flex flex-wrap items-baseline justify-between gap-2">
                    <span className={cn("font-medium", suspicious && "text-overdue")}>
                      {!item.read_at ? <span aria-hidden className="me-2 inline-block size-2 rounded-full bg-primary" /> : null}
                      {item.link ? (
                        <Link href={item.link} className="hover:underline">
                          {title}
                        </Link>
                      ) : (
                        title
                      )}
                    </span>
                    <span className="text-xs text-muted-foreground">{formatDate(item.created_at, locale)}</span>
                  </div>
                  {body ? <p className="text-sm text-muted-foreground">{body}</p> : null}
                </li>
              )
            })}
          </ul>
        </div>
      )}
    </>
  )
}
