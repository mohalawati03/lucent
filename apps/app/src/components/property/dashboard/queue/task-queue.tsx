import { CheckCircle2Icon, TriangleAlertIcon } from "lucide-react"
import { getTranslations } from "next-intl/server"

import type { Locale } from "@/i18n/config"
import { getTaskQueueCached } from "@/lib/dashboard"
import { formatDate, formatMoney } from "@/lib/format"

import { CardCount, DashCard, DashCardHeader } from "../shell/card"
import { QUEUE_META, queueMessageValues } from "./queue-meta"
import { QueueRow } from "./queue-row"

/**
 * THE NEEDS-ATTENTION QUEUE — the most important element in the product (§8.1),
 * drawn as the first of the Figma's two list cards.
 *
 * It is a list card and not decoration: every row is a count, a problem in
 * plain language and the verb that resolves it, the rows arrive already in
 * urgency order from the data layer, and the read is LIVE, so work that has
 * been done is gone from the card on the next load rather than waiting on the
 * 15-minute precompute. Rows with a zero count are dropped entirely.
 *
 * Visible to EVERY role including staff: the counts come from a definer RPC
 * scoped to the org, the money totals are a separate manager-only call, so
 * passing isManager is the whole of the money gate here. An empty queue is a
 * satisfying state, not a blank one.
 *
 * The Figma's list card ends its header with "See All". This card does not have
 * one, because there is no single list behind it — six different destinations
 * are, one per row. The slot carries the total instead, which is the number a
 * person actually wants there.
 */
export const TaskQueue = async ({
  isManager,
  locale,
}: {
  isManager: boolean
  locale: Locale
}) => {
  const t = await getTranslations("property.dashboard.queue")

  // This band must not take the whole dashboard down when its live read fails
  // (§13: never block the page on one query). The data layer throws on an RPC
  // error, so a failure degrades to a calm inline notice inviting a refresh.
  let rows
  try {
    rows = await getTaskQueueCached(isManager)
  } catch (error) {
    console.error("[dashboard:queue]", (error as Error).message)
    return (
      <DashCard as="section" aria-labelledby="queue-heading">
        <DashCardHeader id="queue-heading" title={t("title")} />
        <div className="flex items-center gap-4">
          <span
            aria-hidden
            className="flex size-11 shrink-0 items-center justify-center rounded-circle bg-overdue-surface"
          >
            <TriangleAlertIcon className="size-6 text-overdue" />
          </span>
          <p className="text-base text-muted-foreground">{t("loadError")}</p>
        </div>
      </DashCard>
    )
  }

  const visible = rows.filter((row) => row.count > 0)
  const totalItems = visible.reduce((sum, row) => sum + row.count, 0)

  return (
    <DashCard as="section" aria-labelledby="queue-heading">
      <DashCardHeader
        id="queue-heading"
        title={t("title")}
        action={
          totalItems > 0 ? (
            <CardCount>{t("totalItems", { count: totalItems, n: String(totalItems) })}</CardCount>
          ) : undefined
        }
      />

      {visible.length === 0 ? (
        <div className="flex items-center gap-4">
          <span
            aria-hidden
            className="flex size-11 shrink-0 items-center justify-center rounded-circle bg-muted"
          >
            <CheckCircle2Icon className="size-6 text-muted-foreground" />
          </span>
          <div className="min-w-0">
            <p className="text-base font-medium text-foreground">{t("emptyTitle")}</p>
            <p className="text-2xs text-muted-foreground">{t("emptyBody")}</p>
          </div>
        </div>
      ) : (
        <ul className="flex flex-col gap-5">
          {visible.map((row, index) => {
            const meta = QUEUE_META[row.key]
            const total = isManager && row.totalBaisa !== null ? row.totalBaisa : null
            return (
              <li
                key={row.key}
                // The Figma's hairline under every row but the last: a list
                // that ends, rather than one that has been cut off.
                className={
                  index === visible.length - 1
                    ? undefined
                    : "border-b border-hairline pb-5"
                }
              >
                <QueueRow
                  Icon={meta.Icon}
                  tone={meta.tone}
                  problem={t(
                    `item.${meta.msg}`,
                    queueMessageValues(
                      row,
                      (iso) => formatDate(iso, locale),
                      (baisa) => formatMoney(baisa, locale)
                    )
                  )}
                  verb={t(`verb.${meta.msg}`)}
                  money={total !== null ? formatMoney(total, locale) : null}
                  href={row.href}
                />
              </li>
            )
          })}
        </ul>
      )}
    </DashCard>
  )
}
