import type { Metadata } from "next"
import { redirect } from "next/navigation"
import { Suspense } from "react"
import { getTranslations } from "next-intl/server"

import {
  AnalyticsCharts,
  AnalyticsChartsSkeleton,
} from "@/components/property/dashboard/analytics/analytics-band"
import { KpiStrip } from "@/components/property/dashboard/kpi/kpi-strip"
import {
  GreetingBand,
  GreetingBandSkeleton,
} from "@/components/property/dashboard/shell/greeting-band"
import {
  MaintenanceRequests,
  MaintenanceRequestsSkeleton,
} from "@/components/property/dashboard/requests/maintenance-requests"
import {
  LastTransactions,
  LastTransactionsSkeleton,
} from "@/components/property/dashboard/transactions/last-transactions"
import { DashboardFilters } from "@/components/property/dashboard/shell/dashboard-filters"
import {
  DEFAULT_PERIOD,
  resolveFilters,
} from "@/components/property/dashboard/shell/period"
import { KpiStripSkeleton } from "@/components/property/dashboard/shell/skeletons"
import { NpsPrompt } from "@/components/referral/nps-prompt"
import { SalesOverview } from "@/components/sales/sales-overview"
import { EmptyState } from "@/components/shared/empty-state"
import { resolveLocale } from "@/i18n/locale"
import { hasProductRole, PRODUCT, requireSessionUser } from "@/lib/auth"
import { displayName } from "@/lib/format"
import { hasModule } from "@/lib/modules"
import { readOnboarding } from "@/lib/onboarding/read-state"
import { getOrgContext } from "@/lib/org"
import { hasDemoClaim, hasSandboxClaim } from "@/lib/demo"
import { isNpsPromptEligible } from "@/lib/referral/eligibility"
import { createServerSupabase } from "@/lib/supabase/server"

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("property.dashboard")
  return { title: t("title") }
}

/**
 * THE DASHBOARD — the workspace root (§8.1: "This screen is the product"),
 * rebuilt in the founder's Figma.
 *
 * ── the shape ────────────────────────────────────────────────────────────────
 *
 * The reference is a header, a row of three stat cards, a wide chart beside a
 * narrow one, and a row of two list cards — all white cards floating on the warm
 * canvas with a 12px gutter between them, inside a 1236 content column. This
 * page is that layout, in that order, with Lucent's content in it:
 *
 *   HEADER            the date, what today needs, and the one figure falling
 *                     due this week (manager+). The greeting itself belongs to
 *                     the chrome, which draws the design's header row on every
 *                     page — this band does not say hello twice.
 *   ROW 1  3 cards    total properties · payments · collected      (manager+)
 *                     405 + 405 + 405 — the reference's Total Property /
 *                     Number of Sales / Total Sales, as their honest rentals
 *                     equivalents (see kpi-strip.tsx)
 *   ROW 2  2 charts   collections bars · COST-BREAKDOWN donut      (manager+)
 *                     816 + 408 — the donut is the expense mix by category
 *   ROW 3  2 lists    last transactions (manager+) · maintenance requests
 *                     (every role), the reference's own two list cards
 *
 * ── what the reference's three rows displaced ────────────────────────────────
 *
 * The founder's brief for this pass is the reference's structure, card for
 * card, and the reference has no slot for the needs-attention queue or the
 * next-30-days list that used to hold row 3. Both COMPONENTS are untouched
 * (queue/task-queue.tsx, upcoming/upcoming-band.tsx) and can be remounted
 * anywhere — the same treatment the occupancy trend and the activity feed
 * received in the previous pass. Their substance is not gone from the product:
 * the greeting band above still counts the queue and names its most urgent
 * item, and every queue destination is one rail click away. The outstanding
 * KPI likewise lives on in the reports hub's headline row.
 *
 * ── roles ────────────────────────────────────────────────────────────────────
 *
 * Staff see the header and the maintenance card, and no money at all: rows 1
 * and 2, the transactions card and the filters are simply not rendered for
 * them, mirroring the fact that the financial reads return a staff token
 * nothing at RLS (0011). Nothing is hidden with CSS.
 *
 * ── what it also carries ─────────────────────────────────────────────────────
 *
 * As the workspace root this page absorbed the old picker's three jobs: the
 * first-run redirect into onboarding, the ?denied= bounce notice, and the
 * no-role state. It deliberately does NOT call requireProductRole — that guard
 * redirects to /?denied=..., which from here would loop for ever; a role-less
 * session renders the no-access state instead of being bounced.
 *
 * Every band still streams behind its own <Suspense> so the queue paints before
 * the charts finish (§13).
 */
export default async function WorkspaceDashboard({
  searchParams,
}: {
  searchParams: Promise<{
    period?: string
    building?: string
    denied?: string
    reason?: string
  }>
}) {
  const user = await requireSessionUser()
  const [locale, params] = await Promise.all([resolveLocale(), searchParams])
  const t = await getTranslations("property.dashboard")
  const tHome = await getTranslations("home")
  const isManager = hasProductRole(user, PRODUCT, "manager")

  // First-run seam (owned by the deleted picker before the flatten): an owner
  // whose office has not finished onboarding lands in the wizard, not on an
  // empty dashboard. Managers and staff are never sent there — the wizard's
  // writes are owner work.
  if (hasProductRole(user, PRODUCT, "owner")) {
    const { completedAt } = await readOnboarding()
    if (!completedAt) redirect("/onboarding")
  }

  // No role yet: render the answer instead of redirecting (see the note above —
  // this page is where requireProductRole SENDS people, so it must never bounce
  // them itself). RLS would hand a role-less session empty cards anyway; saying
  // why is kinder than a blank dashboard.
  if (!hasProductRole(user, PRODUCT, "staff")) {
    return (
      <div className="mx-auto w-full max-w-2xl pt-8">
        <EmptyState
          title={tHome("noAccessTitle")}
          body={tHome("noAccessBody")}
        />
      </div>
    )
  }

  // The ?denied= bounce notice: requireProductRole sent this person back here
  // from a surface their role does not reach. &reason=level means the area is
  // manager+; a bare denied means no role at all (which normally also fails the
  // no-role branch above and never reaches this line).
  const deniedNotice = params.denied
    ? params.reason === "level"
      ? tHome("deniedLevel")
      : tHome("denied")
    : null

  // 0071: an office on the sales plan sees the sales side only — no
  // collections, cheques or occupancy — so its root is the sales overview.
  const org = await getOrgContext()
  if (!hasModule(org?.modules, "rental")) {
    return (
      <div className="flex w-full flex-col gap-3 lg:gap-2.5">
        {deniedNotice && (
          <p role="status" className="rounded-card bg-card px-6 py-4 text-base text-foreground">
            {deniedNotice}
          </p>
        )}
        <SalesOverview locale={locale} />
      </div>
    )
  }

  const { period, building, bandFilters } = resolveFilters(params)

  // The stat cards and the list cards are whole-org by design (precompute +
  // newest-first samples) while the filters narrow only the charts. When a
  // non-default filter is active, that boundary is made explicit — otherwise
  // a narrowed dashboard reads as a broken filter.
  const filtersActive = building !== "" || period !== DEFAULT_PERIOD

  // §8.17: the quiet day-90 referral prompt. The server decides eligibility
  // (org age >= 90 days AND no response from this user in the last year); the
  // component only renders when it says yes. A cheap indexed read, and a
  // nicety, so it never blocks the dashboard — a failure resolves to "do not
  // show".
  // Never poll the PUBLIC demo persona for a referral score: the visitor is
  // not a customer, and answering would only hit the demo write-block. Read
  // the demo claim off the session token, the same way the layout does.
  const supabaseForClaim = await createServerSupabase()
  const { data: claimSession } = await supabaseForClaim.auth.getSession()
  const npsEligible =
    !hasDemoClaim(claimSession.session?.access_token) &&
    // A visitor in a private demo copy (0046) is not an office Lucent can ask.
    !hasSandboxClaim(claimSession.session?.access_token) &&
    (await isNpsPromptEligible())

  // Buildings feed the global building filter, offered to managers only (§8.1:
  // the filters drive the charts and the upcoming card, which are manager+).
  let buildings: { id: string; name: string }[] = []
  if (isManager) {
    const supabase = await createServerSupabase()
    const { data } = await supabase
      .from("buildings")
      .select("id, name_en, name_ar")
      .is("deleted_at", null)
      .neq("kind", "standalone")
    buildings = ((data ?? []) as {
      id: string
      name_en: string
      name_ar: string | null
    }[]).map((b) => ({ id: b.id, name: displayName(b.name_en, b.name_ar, locale) }))
  }

  return (
    /* One column of rows at the design's 12px gutter. No max-width of its own:
       the canvas is what holds the page's measure now, and it is the shell that
       draws the canvas. */
    <div className="flex w-full flex-col gap-3 lg:h-full lg:min-h-0 lg:gap-2.5">
      {/* ONE header row (the reference has no stacked alert + filter rows,
          and on a 900px laptop the second row is the height row 3 needs):
          the day's alerts hold the start side, the chart filters the end. */}
      <div className="flex flex-wrap items-center gap-x-6 gap-y-3">
        <div className="min-w-0 grow">
          <Suspense fallback={<GreetingBandSkeleton />}>
            <GreetingBand isManager={isManager} locale={locale} />
          </Suspense>
        </div>
        {isManager && (
          <DashboardFilters buildings={buildings} building={building} period={period} />
        )}
      </div>

      {/* The bounce notice: quiet, factual, dismissed by navigating on.
          role="status" so a screen reader hears why the page changed under it. */}
      {deniedNotice && (
        <p
          role="status"
          className="rounded-card bg-card px-6 py-4 text-base text-foreground"
        >
          {deniedNotice}
        </p>
      )}

      {/* §8.17 · the once-a-year, day-90 referral prompt, quiet and dismissible. */}
      {npsEligible && <NpsPrompt />}

      {isManager && filtersActive && (
        <p className="text-2xs text-tertiary-foreground">{t("wholeOrgNote")}</p>
      )}

      {/* ROW 1 · the three stat cards, manager and owner only (§8.1). */}
      {isManager && (
        <Suspense fallback={<KpiStripSkeleton />}>
          <KpiStrip locale={locale} />
        </Suspense>
      )}

      {/* ROW 2 · the bar chart beside the donut, at the reference's own 816:408
          — which is exactly 2fr:1fr once the 12px gutter is taken out of the
          1236 content column, so a three-column grid with a two-column span
          lands on the drawing's numbers without a single magic width.
          AnalyticsCharts emits its two cards as siblings (Suspense renders no
          wrapper), so they take their spans here. Manager+ only. */}
      {isManager && (
        <div className="grid grid-cols-1 items-start gap-3 xl:grid-cols-3 xl:items-stretch">
          <Suspense fallback={<AnalyticsChartsSkeleton />}>
            <AnalyticsCharts filters={bandFilters} />
          </Suspense>
        </div>
      )}

      {/* ROW 3 · the reference's two list cards, at its 566:658 (measured off
          the export, where the row is 427.25 + 9.06 + 496.7 of 933.01). LAST
          TRANSACTIONS takes the narrower start slot — a plate, a name, a
          receipt-and-date line and the amount at the inline-end in the brand
          colour — and MAINTENANCE REQUESTS the wider one, exactly as the
          drawing assigns them.

          The maintenance card is every role's (requests are operational, not
          financial); the transactions card is manager+ money, so a staff
          session gets one full-width card rather than an empty column. */}
      <div
        className={
          isManager
            ? "grid grid-cols-1 items-start gap-3 lg:min-h-38 lg:flex-1 xl:grid-cols-[566fr_658fr] xl:items-stretch"
            : "grid grid-cols-1 gap-3 lg:min-h-38 lg:flex-1"
        }
      >
        {isManager && (
          <Suspense fallback={<LastTransactionsSkeleton />}>
            <LastTransactions />
          </Suspense>
        )}
        <Suspense fallback={<MaintenanceRequestsSkeleton />}>
          <MaintenanceRequests />
        </Suspense>
      </div>

      {/* NOTHING BELOW ROW 3. The founder's brief is the reference's structure
          and nothing else: the needs-attention queue, the next-30-days list,
          the occupancy trend and the activity feed all keep their components
          and their queries (queue/, upcoming/, analytics/, activity/) and can
          be remounted anywhere — see the file comment for where their
          substance still surfaces. */}
    </div>
  )
}
