import Link from "next/link"
import { getTranslations } from "next-intl/server"

import type { Locale } from "@/i18n/config"
import { getActivityFeed } from "@/lib/dashboard/activity"
import { notificationMeta } from "@/lib/notifications/meta"
import { entityHref, type NotificationRow } from "@/lib/notifications/types"
import { cn } from "@/lib/utils"

import {
  CARD_WASH_FOCUS,
  CARD_WASH_HOVER,
  DashCard,
  DashCardHeader,
} from "../shell/card"

/**
 * RECENT ACTIVITY, in the Figma's list-row anatomy: a round tinted thumbnail,
 * the title, a timestamp beneath it, hairlines between. The vertical rail that
 * used to run down the icon column is gone with the old skin — the design
 * separates rows with a rule, not a thread, and a rail plus a divider is two
 * lines doing one job.
 *
 * Every role gets this card. The rows come from public.notifications, which RLS
 * scopes to the reader themselves (notifications_self_select), so it can never
 * show a staff member something they were not already sent, and it carries no
 * money at all — only the trigger's own bilingual title and body.
 *
 * Marking read stays with the header's notification centre, which owns that
 * interaction; this is a read-only window onto the same rows, so the two can
 * never disagree about state.
 */

/** Western digits even in Arabic (§5), the convention lib/format.ts pins. */
const relativeTime = (iso: string, locale: Locale): string => {
  const rtf = new Intl.RelativeTimeFormat(locale === "ar" ? "ar-OM-u-nu-latn" : "en", {
    numeric: "auto",
  })
  const diffMs = new Date(iso).getTime() - Date.now()
  const abs = Math.abs(diffMs)
  const min = 60_000
  const hour = 60 * min
  const day = 24 * hour
  if (abs < hour) return rtf.format(Math.round(diffMs / min), "minute")
  if (abs < day) return rtf.format(Math.round(diffMs / hour), "hour")
  return rtf.format(Math.round(diffMs / day), "day")
}

export const ActivityTimeline = async ({
  locale,
  className,
}: {
  locale: Locale
  className?: string
}) => {
  const t = await getTranslations("property.dashboard.activity")
  const items = await getActivityFeed(6)

  const title = (n: NotificationRow) => (locale === "ar" ? n.title_ar : n.title_en)
  const body = (n: NotificationRow) => (locale === "ar" ? n.body_ar : n.body_en)

  return (
    <DashCard as="section" aria-labelledby="activity-heading" className={className}>
      <DashCardHeader id="activity-heading" title={t("title")} />
      {items.length === 0 ? (
        <p className="py-6 text-base text-muted-foreground">{t("empty")}</p>
      ) : (
        <ol className="flex flex-col gap-5">
          {items.map((n, index) => {
            const meta = notificationMeta(n.type)
            const { Icon } = meta
            return (
              <li
                key={n.id}
                className={
                  index === items.length - 1
                    ? undefined
                    : "border-b border-hairline pb-5"
                }
              >
                <Link
                  href={entityHref(n.entity_type, n.entity_id)}
                  /* The row hovers in the dashboard's one wool-tinted wash
                     (note 39), not the cool sky-grey accent. */
                  className={`-mx-3 flex items-start gap-5 rounded-chip px-3 py-1 transition-colors duration-150 ${CARD_WASH_HOVER} ${CARD_WASH_FOCUS} pointer-coarse:min-h-11`}
                >
                  <span
                    aria-hidden
                    className={cn(
                      "flex size-11 shrink-0 items-center justify-center rounded-circle",
                      meta.plate
                    )}
                  >
                    <Icon className={cn("size-6", meta.ink)} />
                  </span>

                  <span className="flex min-w-0 grow flex-col gap-2">
                    <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
                      <span className="text-base text-foreground">{title(n)}</span>
                      {!n.read_at && (
                        /* THE UNREAD CHIP IS THE ORG'S COLOUR, not the app's
                           ink. --ink-fill is a fixed near-black that never
                           moves when an office sets its Primary Colour in
                           Branding, so this chip was the one mark on the
                           dashboard that stayed black on a re-themed account.
                           --primary is the org chain (--org-primary /
                           --org-primary-dark), which is what the notification
                           centre's own unread dot already paints — one
                           product, one unread colour. */
                        <span className="rounded-chip bg-primary px-2 py-0.5 text-2xs font-medium text-primary-foreground">
                          {t("new")}
                        </span>
                      )}
                    </span>
                    {body(n) && (
                      <span className="line-clamp-2 text-2xs text-muted-foreground">
                        {body(n)}
                      </span>
                    )}
                    <span className="numeric text-2xs text-tertiary-foreground">
                      {relativeTime(n.created_at, locale)}
                    </span>
                  </span>
                </Link>
              </li>
            )
          })}
        </ol>
      )}
    </DashCard>
  )
}

/** Suspense fallback: the card at roughly its resting height. */
export const ActivityTimelineSkeleton = ({ className }: { className?: string }) => (
  <div
    aria-hidden
    className={cn(
      "flex animate-pulse flex-col gap-4.5 rounded-card bg-card p-6",
      className
    )}
  >
    <div className="h-5 w-40 rounded bg-muted" />
    {[0, 1, 2].map((i) => (
      <div key={i} className="flex gap-5">
        <div className="size-11 shrink-0 rounded-circle bg-muted" />
        <div className="flex flex-1 flex-col gap-2">
          <div className="h-4 w-40 max-w-full rounded bg-muted" />
          <div className="h-3 w-56 max-w-full rounded bg-muted" />
        </div>
      </div>
    ))}
  </div>
)
