import Link from "next/link"
import { getTranslations } from "next-intl/server"
import { CalendarClockIcon, CoinsIcon, FileClockIcon } from "lucide-react"

import { resolveLocale } from "@/i18n/locale"
import type { Locale } from "@/i18n/config"
import { formatMoney } from "@/lib/format"
import { cn } from "@/lib/utils"

import {
  CARD_WASH_FOCUS,
  CARD_WASH_HOVER,
  DashCard,
  DashCardHeader,
  SeeAll,
} from "../shell/card"
import styles from "../shell/dashboard.module.css"
import type { UpcomingData, UpcomingEntry, UpcomingKind } from "./types"
import type { DashboardFilters } from "../analytics/types"
// The dashboard layer (§13) reads Band 4 LIVE, not from the precompute, so a
// resolved obligation drops off at once. It must export
// getUpcoming(filters): Promise<UpcomingData> returning the shape in ./types.
import { getUpcoming } from "@/lib/dashboard"

/**
 * NEXT 30 DAYS — the second of the Figma's two list cards. Manager+ only (the
 * page mounts it for those roles alone); read LIVE so a settled obligation
 * drops off at once, not fifteen minutes later.
 *
 * The design's row is thumbnail / title / timestamp / amount, and that is
 * exactly the shape of an obligation: the glyph says WHAT kind it is (a cheque,
 * a contract ending, rent falling due), the title says how many, the line
 * beneath is WHEN, and the amount at the inline-end is how much. So the band's
 * old day-grouped outline — day heading, then rows sliding under a sticky
 * shelf — collapses into one flat, date-ordered list, which is both the Figma's
 * shape and one fewer thing to read.
 *
 * Only problems carry colour (§8.4.1) and an obligation that is merely coming
 * is not a problem, so every glyph here is neutral. Nothing is disclosed that
 * the rows did not already show: same query, same filters, same money gate.
 */

const KIND: Record<UpcomingKind, typeof CalendarClockIcon> = {
  cheque: CalendarClockIcon,
  contract: FileClockIcon,
  rent: CoinsIcon,
}

/**
 * Where a row links. Cheques and rent land on their filtered list narrowed to
 * the day; a contract ending lands on the expiring-contracts view. There is no
 * rent-charge list route, so rent points at the contracts list as the nearest
 * built target.
 */
const hrefFor = (kind: UpcomingKind, date: string): string => {
  if (kind === "cheque") return `/cheques?from=${date}&to=${date}`
  if (kind === "contract") return "/contracts?status=expiring"
  return "/contracts"
}

const dayLabel = (iso: string, locale: Locale): string => {
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return iso
  return new Intl.DateTimeFormat(
    locale === "ar" ? "ar-OM-u-nu-latn-ca-gregory" : "en-GB",
    { weekday: "short", day: "numeric", month: "short" }
  ).format(d)
}

export const UpcomingBand = async ({ filters }: { filters: DashboardFilters }) => {
  const [t, locale] = await Promise.all([
    getTranslations("property.dashboard.upcoming"),
    resolveLocale(),
  ])
  const data: UpcomingData = await getUpcoming(filters)

  const entryLabel = (e: UpcomingEntry) =>
    t(e.kind, { count: e.count, n: String(e.count) })

  /* One flat, date-ordered list. The RPC already returns days ascending with
     only the days that carry something, so this is a flatten, not a sort. */
  const rows = data.days.flatMap((day) =>
    day.entries.map((entry) => ({ date: day.date, entry }))
  )
  const totalItems = rows.reduce((sum, r) => sum + r.entry.count, 0)

  return (
    <DashCard as="section" aria-labelledby="upcoming-heading">
      <DashCardHeader
        id="upcoming-heading"
        title={t("title")}
        action={
          rows.length > 0 ? (
            <SeeAll href="/cheques/calendar" label={t("seeAll")} />
          ) : undefined
        }
      />

      {rows.length === 0 ? (
        <p className="py-6 text-base text-muted-foreground">{t("empty")}</p>
      ) : (
        <>
          <p className="numeric sr-only">
            {t("totalItems", { count: totalItems, n: String(totalItems) })}
          </p>
          {/* Each card is its own height — a card padded out with 200px of
              nothing to match its neighbour reads as unfinished, and the row is
              legible ragged. What the panel does cap is a very long month: past
              its ceiling the list scrolls INSIDE the card rather than pushing
              the charts off the screen. */}
          <ul className={cn("flex flex-col gap-5", styles.scrollArea)}>
            {rows.map(({ date, entry }, index) => {
              const Icon = KIND[entry.kind]
              return (
                <li
                  key={`${date}-${entry.kind}`}
                  className={
                    index === rows.length - 1
                      ? undefined
                      : "border-b border-hairline pb-5"
                  }
                >
                  <Link
                    href={hrefFor(entry.kind, date)}
                    /* The row hovers in the dashboard's one wool-tinted wash
                       (note 39), not the cool sky-grey accent. */
                    className={`-mx-3 flex items-center gap-5 rounded-chip px-3 py-1 transition-colors duration-150 ${CARD_WASH_HOVER} ${CARD_WASH_FOCUS} pointer-coarse:min-h-11`}
                  >
                    <span
                      aria-hidden
                      className="flex size-11 shrink-0 items-center justify-center rounded-circle bg-muted"
                    >
                      <Icon className="size-6 text-muted-foreground" />
                    </span>
                    <span className="flex min-w-0 grow flex-col gap-2">
                      <span className="text-base text-foreground">
                        {entryLabel(entry)}
                      </span>
                      <span className="numeric text-2xs text-tertiary-foreground">
                        {dayLabel(date, locale)}
                      </span>
                    </span>
                    {entry.amountBaisa !== null && (
                      <span className="numeric shrink-0 text-lg font-semibold text-brand-ink tabular-nums">
                        {formatMoney(entry.amountBaisa, locale)}
                      </span>
                    )}
                  </Link>
                </li>
              )
            })}
          </ul>
        </>
      )}
    </DashCard>
  )
}

/** Suspense fallback, at the card's resting height, so nothing jumps. */
export const UpcomingBandSkeleton = () => (
  <div aria-hidden className="flex animate-pulse flex-col gap-4.5 rounded-card bg-card p-6">
    <div className="h-5 w-40 rounded bg-muted" />
    {[0, 1, 2, 3].map((i) => (
      <div key={i} className="flex items-center gap-5">
        <div className="size-11 shrink-0 rounded-circle bg-muted" />
        <div className="flex grow flex-col gap-2">
          <div className="h-4 w-40 max-w-full rounded bg-muted" />
          <div className="h-3 w-24 rounded bg-muted" />
        </div>
      </div>
    ))}
  </div>
)
