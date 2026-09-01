import type { Metadata } from "next"
import { Suspense } from "react"
import Link from "next/link"
import {
  BuildingIcon,
  CoinsIcon,
  DoorClosedIcon,
  LayoutDashboardIcon,
  ReceiptTextIcon,
  ScrollTextIcon,
  WalletIcon,
  type LucideIcon,
} from "lucide-react"
import { getTranslations } from "next-intl/server"

import {
  ReportsSummaryBand,
  ReportsSummarySkeleton,
} from "@/components/property/reports/overview/overview-band"
import { SummaryExports } from "@/components/property/reports/summary-exports"
import { PageHeader } from "@/components/shared/page-header"
import { requireProductRole } from "@/lib/auth"
import { cn } from "@/lib/utils"

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("property.reports")
  return { title: t("title") }
}

/**
 * The one card dress of the picker (founder note 8): a borderless plane on the
 * warm canvas, exactly the dashboard card's geometry (p-5, rounded-card, the
 * DashCard surface), with the ListCard's own hover — the surface takes the
 * brand wash, colour only, nothing travels. The whisper of brand shadow that
 * note 66 had already halved went entirely with the founder's shadow sweep
 * (no shadows anywhere in the platform but the sidebar), so the wash carries
 * the hover alone. The border these cards used to warm on hover is gone with
 * the border itself.
 */
const PICKER_CARD = cn(
  "flex h-full flex-col gap-2 rounded-card bg-card p-5",
  "transition-colors duration-200 hover:bg-brand-wash/60",
  "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
)

/**
 * THE REPORTS LANDING (§8.9, founder notes 8/18/19/65/66): the SUMMARY report
 * is the page. Note 19 asks for one report that is "a summary of everything…
 * and it should be the DEFAULT report", so the landing opens straight onto the
 * summary band — the overview's own language with more charts in it (note 18)
 * — streamed under <Suspense> so the header and the picker paint immediately
 * (§13).
 *
 * The picker below is the way to a deeper cut, and the summary leads it as the
 * FLAGSHIP option (note 65): one full-width card across the top, the other
 * reports tiling beneath. It opens /reports/summary — the summary's OWN route
 * — because its old link pointed back at this very page, and a link to "here"
 * navigates nowhere: choosing the option visibly did nothing (note 66). Now
 * every option in the picker opens a route that renders its report. The owner
 * statement keeps its pointer seat: it is produced from an owner's page, not
 * from a route here.
 *
 * Manager+ only, exactly as before: every report here is financial (§2), the
 * route gates before anything renders, and the nav entry is hidden from staff.
 * The band's reads all run under the caller's session, so RLS holds underneath.
 */
/**
 * THE NEUTRAL CHIP (founder, round 10, superseding the brand pair): every
 * report card's icon wears the EXACT treatment of the dashboard's
 * maintenance-requests chip (property/dashboard/requests/
 * maintenance-requests.tsx) — the neutral muted plate carrying a
 * muted-foreground glyph. The brand-wash circles of the last round are
 * retired here: the founder read them as the wrong colour for this section,
 * and §8.4.1's own reasoning agrees — a report card is work furniture, not a
 * signal, so the chip is told apart by its glyph, and the card's own words
 * carry the identity. White-label is unaffected: the neutrals are the
 * product's own (ruling 2) and repaint with the palette, never with the org.
 * The card hover keeps its brand wash — the chip staying neutral under it is
 * exactly how the maintenance chip sits inside a brand-washed dashboard row.
 */
const REPORT_CHIP = "bg-muted text-muted-foreground"

export default async function ReportsHubPage() {
  await requireProductRole("property", "manager")
  const t = await getTranslations("property.reports")

  const cards: { key: string; href: string; Icon: LucideIcon }[] = [
    { key: "rentRoll", href: "/reports/rent-roll", Icon: BuildingIcon },
    { key: "collections", href: "/reports/collections", Icon: CoinsIcon },
    { key: "vacancy", href: "/reports/vacancy", Icon: DoorClosedIcon },
    { key: "chequeRegister", href: "/reports/cheque-register", Icon: ReceiptTextIcon },
    { key: "expenseSummary", href: "/reports/expense-summary", Icon: WalletIcon },
    { key: "ownerStatement", href: "/owners", Icon: ScrollTextIcon },
  ]

  return (
    <div className="mx-auto w-full max-w-7xl">
      {/* The landing IS the summary report (note 19), so it carries the
          summary's own print control (note 66): the same PDF the /reports/
          summary route offers, one popover, both languages. */}
      <PageHeader
        title={t("title")}
        description={t("subtitle")}
        actions={<SummaryExports />}
      />

      <Suspense fallback={<ReportsSummarySkeleton />}>
        <ReportsSummaryBand />
      </Suspense>

      <section aria-labelledby="reports-picker-heading" className="mt-6">
        {/* The quiet 2xs tertiary label the overview's corners wear (note 65),
            in place of the shouting caps band this heading used to be. */}
        <h2
          id="reports-picker-heading"
          className="px-1 pb-3 text-2xs font-medium text-tertiary-foreground"
        >
          {t("picker.label")}
        </h2>
        <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {/* The flagship (notes 19/65): the default report spans the full
              width of the picker, icon and title and body on one line where
              the room allows, and the tiles queue beneath it. */}
          <li className="sm:col-span-2 lg:col-span-3">
            <Link
              href="/reports/summary"
              className={cn(PICKER_CARD, "sm:flex-row sm:items-center sm:gap-4")}
            >
              {/* The brand chip, same as every tile below (note 39). */}
              <span
                className={cn(
                  "flex size-10 shrink-0 items-center justify-center rounded-circle",
                  REPORT_CHIP
                )}
              >
                <LayoutDashboardIcon className="size-5" aria-hidden />
              </span>
              <span className="flex min-w-0 flex-col gap-1">
                {/* The "Default" tag is gone (note 39): the flagship card
                    already says "default" by SPANNING the picker's full first
                    row, and the badge restated it in words. */}
                <span className="text-lg font-medium text-foreground">
                  {t("hub.summary.title")}
                </span>
                <span className="text-sm text-muted-foreground">
                  {t("hub.summary.body")}
                </span>
              </span>
            </Link>
          </li>

          {cards.map(({ key, href, Icon }) => (
            <li key={key}>
              <Link href={href} className={PICKER_CARD}>
                {/* The same chip on every tile, flagship included: the section
                    is one calm colour, and the card's own words say which
                    report it is. */}
                <span
                  className={cn(
                    "flex size-10 items-center justify-center rounded-circle",
                    REPORT_CHIP
                  )}
                >
                  <Icon className="size-5" aria-hidden />
                </span>
                {/* text-lg, the DashCardHeader's own title size (note 65), so a
                    picker card names itself at the same weight a summary card
                    does. */}
                <span className="text-lg font-medium text-foreground">
                  {t(`hub.${key}.title`)}
                </span>
                <span className="text-sm text-muted-foreground">
                  {t(`hub.${key}.body`)}
                </span>
              </Link>
            </li>
          ))}
        </ul>
      </section>
    </div>
  )
}
