import Link from "next/link"
import { CalendarClockIcon } from "lucide-react"
import { getTranslations } from "next-intl/server"

import type { Locale } from "@/i18n/config"
import {
  getDashboardMetricsCached,
  getTaskQueueCached,
  type QueueRow,
} from "@/lib/dashboard"
import { formatDate, formatMoney } from "@/lib/format"

import { QUEUE_META, queueMessageValues } from "../queue/queue-meta"
import { CARD_WASH_HOVER } from "./card"

/**
 * THE TODAY BAND — the dashboard's own header, beneath the workspace header.
 *
 * ── who says hello ───────────────────────────────────────────────────────────
 *
 * The Figma's header row is a greeting over a subtitle, with a search pill and
 * two circular buttons at the inline-end. ALL OF THAT IS CHROME: the workspace
 * shell draws that row on every one of the fifty-eight pages, and on the root
 * it already says "Hello, {name}!" in the design's own 32px line. So this band
 * does not greet a second time. It carries what only the dashboard can say —
 * what day it is, what today needs, and the one figure falling due this week —
 * and it owns the document's h1, which the chrome deliberately does not (see
 * workspace/page-title.tsx: "the page already owns the document's h1").
 *
 * That h1 is the page's NAME and is visually hidden. The words a reader sees
 * here change with the data, and a heading that reads "6 things need your
 * attention" is a fact, not a landmark; the visible line under the date is the
 * design's 20px subtitle, in this page's own voice.
 *
 * ── honesty ──────────────────────────────────────────────────────────────────
 *
 * Every figure here is already on the page. The count and the lead item come
 * from the SAME live task-queue read the needs-attention card renders (shared
 * through React's request cache, so the RPC is still issued once), and the money
 * comes from the SAME precompute row the stat cards read.
 *
 * It renders for STAFF too, and for staff it names counts only:
 * getTaskQueue(isManager: false) nulls every money total and every money-bearing
 * destination at the data layer, and the precompute is not read at all for a
 * non-manager — so there is no path by which a staff member gains a financial
 * figure from this band. The lead item degrades to plain text when its
 * destination is one the caller's role cannot open.
 *
 * "Today" is the server's local date, the same basis the stat cards' month and
 * week windows use, so this band and the cards can never disagree about what
 * day it is.
 *
 * The due-this-week pill wears the SHAPE of the design's search control — a
 * white fully-round pill, 70 tall, carrying a 56px near-black circle at its
 * inline-end — so the row reads as the founder drew it while everything in it
 * is real.
 */
export const GreetingBand = async ({
  isManager,
  isOwner = false,
  locale,
}: {
  isManager: boolean
  /** 0064: the owner also hears, here, that their per-unit rate is about to rise. */
  isOwner?: boolean
  locale: Locale
}) => {
  const t = await getTranslations("property.dashboard.greeting")
  const tPage = await getTranslations("property.dashboard")
  const tQueue = await getTranslations("property.dashboard.queue")

  // A failed queue read must never take this band (or the page) down: it simply
  // states the day. The needs-attention card renders the error itself.
  const rows: QueueRow[] = await getTaskQueueCached(isManager, isOwner).catch(() => [])

  const visible = rows.filter((row) => row.count > 0)
  const totalItems = visible.reduce((sum, row) => sum + row.count, 0)
  // Already in urgency order from the data layer, so the first visible row is
  // the thing to start with.
  const lead = visible[0]

  // Manager-only, and only when the week actually carries something.
  const metrics = isManager ? await getDashboardMetricsCached() : null
  const dueWeekCount = metrics ? metrics.dueWeekCount : 0

  const leadLabel = lead
    ? tQueue(
        `item.${QUEUE_META[lead.key].msg}`,
        queueMessageValues(
          lead,
          (iso) => formatDate(iso, locale),
          (baisa) => formatMoney(baisa, locale)
        )
      )
    : null
  /* What the lead item does NOT cover. The chip used to open with the bare
     queue total — "52 · 3 cheques bounced" — and the founder could not tell
     what the 52 was: a naked figure beside a differently-scoped sentence reads
     as noise (note 40). The total still matters, so it is folded into WORDS
     as the remainder ("· 49 more"), and the sr-only sentence below still
     states it in full. */
  const remaining = lead ? totalItems - lead.count : 0

  return (
    /* ONE GROUP AT THE INLINE-START (founder note g): the due-this-week pill
       used to be pushed to the band's far edge by justify-between, stranding
       it mid-row once the page put the chart filters after this band. The two
       pills are facts of the same day, so they stand side by side at the
       start and the band simply ends there; the page's own header row keeps
       the filters at the inline-end. MONEY FIRST (founder, note 34): the
       "Due this week" pill leads at the inline-start, the attention chip
       follows — DOM order in a plain flex row, so the reading order and the
       tab order swap with it. */
    <header className="flex flex-wrap items-center gap-x-3 gap-y-4">
      <h1 className="sr-only">{tPage("title")}</h1>

      {/* The one money line, manager+ only and only when the week has something
          in it. Staff never reach this branch: metrics is null for them by
          construction above, and null at RLS besides. */}
      {/* the same chip grammar as the attention pill beside it (founder note
          g): one height, one radius, one card fill — a glyph, the figure, and
          the quiet label, all on a single line */}
      {metrics && dueWeekCount > 0 && (
        <Link
          href="/cheques"
          className={`flex h-11 shrink-0 items-center gap-2.5 rounded-pill bg-card ps-2 pe-4 text-sm transition-colors duration-200 ${CARD_WASH_HOVER}`}
        >
          <span
            aria-hidden
            /* THE GLYPH CIRCLE IS THE ORG'S COLOUR (brand law). It was
               --ink-fill, a fixed near-black that ignores Branding's Primary
               Colour entirely — the same mistake as a black "selected" fill.
               --primary is the org chain, so this circle is the twin of the
               header's search circle and re-themes with the account. */
            className="flex size-7 shrink-0 items-center justify-center rounded-circle bg-primary text-primary-foreground"
          >
            <CalendarClockIcon className="size-3.5" />
          </span>
          <span className="numeric font-semibold text-foreground tabular-nums">
            {formatMoney(metrics.dueWeekBaisa, locale)}
          </span>
          <span className="numeric text-2xs text-muted-foreground">
            {t("dueThisWeek", { count: dueWeekCount, n: String(dueWeekCount) })}
          </span>
        </Link>
      )}

      {/* One chip, not two sentences (founder): the date line is gone — every
          device already states the day — and the attention line is a compact
          pill carrying the one thing to start with, the way there, and the
          rest of the queue in words. The full queue still lives in its own
          card below. */}
      <div className="flex min-w-0 items-center">
        {totalItems === 0 ? (
          <span className="flex h-11 items-center rounded-pill bg-card px-4 text-sm text-muted-foreground">
            {t("allClear")}
          </span>
        ) : lead?.href ? (
          <Link
            href={lead.href}
            className={`flex h-11 min-w-0 items-center gap-2 rounded-pill bg-card px-4 text-sm transition-colors duration-200 ${CARD_WASH_HOVER}`}
          >
            <span className="sr-only">
              {t("needsAttention", { count: totalItems, n: String(totalItems) })}
            </span>
            <span className="min-w-0 truncate font-medium">{leadLabel}</span>
            {/* aria-hidden: a reader already heard the full total in the
                sentence above; this remainder is the sighted paraphrase. */}
            {remaining > 0 && (
              <span
                aria-hidden
                className="numeric shrink-0 text-2xs text-muted-foreground tabular-nums"
              >
                · {t("moreItems", { count: remaining, n: String(remaining) })}
              </span>
            )}
          </Link>
        ) : (
          <span className="flex h-11 min-w-0 items-center gap-2 rounded-pill bg-card px-4 text-sm">
            <span className="sr-only">
              {t("needsAttention", { count: totalItems, n: String(totalItems) })}
            </span>
            <span className="min-w-0 truncate font-medium">{leadLabel}</span>
            {remaining > 0 && (
              <span
                aria-hidden
                className="numeric shrink-0 text-2xs text-muted-foreground tabular-nums"
              >
                · {t("moreItems", { count: remaining, n: String(remaining) })}
              </span>
            )}
          </span>
        )}
      </div>
    </header>
  )
}

/** Suspense fallback at the band's resting height, so nothing jumps: two
 *  chip-sized pills, exactly the h-11 the real chips stand at — side by side
 *  at the inline-start, money-width first (note 34's order). */
export const GreetingBandSkeleton = () => (
  <div
    aria-hidden
    className="flex animate-pulse flex-wrap items-center gap-x-3 gap-y-4"
  >
    <div className="h-11 w-64 max-w-full rounded-pill bg-muted" />
    <div className="h-11 w-72 max-w-full rounded-pill bg-muted" />
  </div>
)
