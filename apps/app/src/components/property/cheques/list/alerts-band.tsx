import Link from "next/link"
import { getTranslations } from "next-intl/server"
import {
  AlertTriangleIcon,
  CalendarClockIcon,
  ClockAlertIcon,
  LandmarkIcon,
} from "lucide-react"

import { Button } from "@/components/ui/button"
import { cn } from "@/lib/utils"

import type { DueBucket } from "../status"

/**
 * The alerts affordance (§8.2 "Alerts at 7 days and 1 day before due date").
 *
 * DISPLAY, not dispatch. This band makes the open cheques that need attention
 * visible and one-click filterable: overdue (open and past due), due tomorrow
 * (the 1-day alert), due within 7 days (the 7-day alert), and the ready-to-
 * deposit narrowing the dashboard queue already links into. Clicking a chip
 * filters the list to that bucket, and clicking the active one clears it. The
 * scheduled email and in-app notification that actually FIRE these alerts are
 * step 12 (§8.13); nothing here sends anything.
 *
 * ── always on screen (founder note 61) ──────────────────────────────────────
 * The band used to drop zero-count chips and vanish entirely on a calm week —
 * which read not as calm but as MISSING: beside the calendar view's dense
 * month grid, the table opened with "no needs attention or anything". So the
 * band now stands on every visit. A zero is stated as a zero, in quiet ink
 * with the status hue withheld (only problems get colour, §8.4.1), so a calm
 * week reads as "0 overdue" — an answer — rather than as an absence.
 *
 * ── the ready-to-deposit chip ───────────────────────────────────────────────
 * `ready=1` is a narrowing this page's server already executes (pending AND
 * due today or earlier — dashboard_queue_counts' own predicate). The chip's
 * href is built from `hrefFor(null)`, the page's own base URL with every
 * scope filter kept and the due bucket dropped, so the two chip families can
 * never disagree about scope. Once applied, the filter states itself in the
 * chip row below (ChequesFilterBar's `ready` flag chip carries the ×), which
 * is also why this chip needs no active fill of its own.
 *
 * ── onto the dashboard's language ───────────────────────────────────────────
 * No bordered card, no title band: the chips are porcelain pills floating on
 * the warm page, sharing the band's full measure as equal quiet cells (note
 * 63). Hover is the house brand wash — the outline variant's own
 * `hover:bg-brand-wash/60` — never the icy `--accent` blue the founder caught
 * (control dress: hovers stay in the wool/ink family).
 *
 * THE CHOSEN BUCKET IS A FILLED PILL, not a wash: `--primary` with its
 * measured foreground, the same state the dashboard's period switch paints.
 * Only the ICONS carry status hue, and each chip states its bucket in words
 * beside the count, so nothing here rides on hue.
 */
export const ChequeAlertsBand = async ({
  counts,
  active,
  hrefFor,
}: {
  counts: { overdue: number; tomorrow: number; week: number }
  active: DueBucket
  hrefFor: (bucket: DueBucket) => string
}) => {
  const t = await getTranslations("property.cheques")

  const chips: {
    bucket: Exclude<DueBucket, null>
    count: number
    Icon: typeof ClockAlertIcon
    tone: string
  }[] = [
    { bucket: "overdue", count: counts.overdue, Icon: ClockAlertIcon, tone: "text-overdue" },
    {
      bucket: "tomorrow",
      count: counts.tomorrow,
      Icon: AlertTriangleIcon,
      tone: "text-overdue",
    },
    { bucket: "week", count: counts.week, Icon: CalendarClockIcon, tone: "text-pending" },
  ]

  /* The page's own base URL (scope filters kept, due bucket dropped) with the
     ready narrowing on it — the same param cheques/page.tsx reads as
     `params.ready === "1"`, so this link and the server can never drift. */
  const [readyPath, readyQuery] = hrefFor(null).split("?")
  const readyParams = new URLSearchParams(readyQuery ?? "")
  readyParams.set("ready", "1")
  const readyHref = `${readyPath}?${readyParams.toString()}`

  const pill =
    /* The dashboard's pill: porcelain on the warm page, no edge, the canvas
       doing the separating. `border-0` explicitly, because `outline` supplies
       one and tailwind-merge only drops a border width against another border
       width. flex-1: the pills share the band's full measure as equal quiet
       cells (note 63). The hover is the outline variant's own brand wash —
       stated here so no icy `--accent` can creep back in (founder note f). */
    "flex-1 rounded-[var(--radius-pill)] border-0 bg-card px-5 font-normal hover:bg-brand-wash/60"

  return (
    <section
      aria-label={t("alerts.title")}
      // no-print: an alert band is a screen control; on paper the register is
      // the document.
      className="no-print mb-3 flex flex-col gap-2"
    >
      <div className="flex flex-wrap items-center gap-2">
        <span className="label-caps pe-1 text-tertiary-foreground">
          {t("alerts.title")}
        </span>
        {chips.map(({ bucket, count, Icon, tone }) => {
          const isActive = active === bucket
          return (
            <Button
              key={bucket}
              asChild
              variant="outline"
              className={cn(
                pill,
                isActive &&
                  "bg-primary text-primary-foreground hover:bg-primary-hover"
              )}
            >
              <Link
                href={hrefFor(isActive ? null : bucket)}
                aria-current={isActive ? "true" : undefined}
              >
                {/* a zero is calm: the glyph keeps quiet ink and the count
                    reads as plain text — the status hue is earned by a count */}
                <Icon
                  className={cn(
                    !isActive && (count > 0 ? tone : "text-muted-foreground")
                  )}
                  aria-hidden
                />
                <span
                  className={cn(
                    "numeric tabular-nums",
                    !isActive && count === 0 && "text-muted-foreground"
                  )}
                >
                  {t(`alerts.${bucket}`, { count })}
                </span>
              </Link>
            </Button>
          )
        })}
        {/* ready to deposit: a scope the server already executes; its applied
            state is stated (and cleared) by the filter chip row below */}
        <Button asChild variant="outline" className={pill}>
          <Link href={readyHref}>
            <LandmarkIcon className="text-muted-foreground" aria-hidden />
            <span>{t("alerts.ready")}</span>
          </Link>
        </Button>
      </div>
      <p className="text-2xs text-tertiary-foreground">{t("alerts.note")}</p>
    </section>
  )
}
