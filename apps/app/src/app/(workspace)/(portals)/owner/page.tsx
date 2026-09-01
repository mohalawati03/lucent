import type { Metadata } from "next"
import { getTranslations } from "next-intl/server"

import { BuildingsTable } from "@/components/portal/owner/buildings-table"
import { PortfolioSummary } from "@/components/portal/owner/portfolio-summary"
import { StatementLauncher } from "@/components/portal/owner/statement/statement-launcher"
import type { TrendPoint } from "@/components/portal/owner/income-trend"
import { PortalEmpty } from "@/components/portal/portal-empty"
import { resolveLocale } from "@/i18n/locale"
import { requirePortalOwnerContext } from "@/lib/portal/owner-context"
import { createServerSupabase } from "@/lib/supabase/server"

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("portal.owner.portfolio")
  return { title: t("title") }
}

type MonthlyRow = {
  building_id: string
  month: string
  collected_share_baisa: number | string | null
  expected_share_baisa: number | string | null
  outstanding_share_baisa: number | string | null
}

const num = (v: number | string | null | undefined): number => {
  if (v === null || v === undefined) return 0
  const n = Number(v)
  return Number.isFinite(n) ? n : 0
}

/** The first-of-month key the owner_portal_monthly view emits. Built from UTC
 *  parts so "this month" here matches the statement route (currentMonth, UTC) and
 *  the single-building view (building-data.ts firstOfMonth, UTC): a payment near a
 *  month boundary must fall in one bucket, not be classified differently by which
 *  surface the owner is looking at. */
const monthKey = (d: Date): string =>
  `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}-01`

/** The widest range the trend card offers. The card itself lets a landlord fall
 *  back to the last six; twelve is what the page READS, because the same rows
 *  are already in hand — see the query below, which is unbounded by design. */
const TREND_MONTHS = 12

/**
 * THE LANDLORD'S LANDING, inside the office's own shell.
 *
 * ── the page no longer says hello ───────────────────────────────────────────
 * The chrome's header (workspace/page-title.tsx) prints "Hello, {first name}!"
 * at 32px over the portal's subtitle on exactly this route, so the greeting
 * block that used to open the page — an h1, a subtitle and a ledger rule — was
 * the same sentence twice, forty pixels lower and smaller. It goes, precisely as
 * the staff dashboard's did when the chrome grew a greeting. The <h1> STAYS, off
 * screen: the document still needs its heading, and the chrome's line is a <p>
 * by design (the page owns the outline, the chrome only labels it).
 *
 * ── and it is drawn as the workspace draws a dashboard ──────────────────────
 * One column of bands at the canvas's 12px gutter, parted by canvas and nothing
 * else: the two figures, the trend card, the statement picker, then the
 * portfolio as a real register. No section rules, no uppercase whispers, no
 * pastel chips — the office's own vocabulary, which is the whole point of the
 * move.
 */
export default async function OwnerPortfolio() {
  const [locale, t, ctx] = await Promise.all([
    resolveLocale(),
    getTranslations("portal.owner.portfolio"),
    requirePortalOwnerContext(),
  ])

  const { owner, buildings } = ctx

  // Every money figure on this page is read straight from owner_portal_monthly,
  // which is already share-adjusted AND period-correct (each month's row joined
  // building_owners on the share in force that month). The eq(owner_id) is
  // belt-and-braces over the view's own can_read_owner_scope predicate; there is
  // no building id from the client anywhere, so a building the landlord does not
  // hold contributes nothing. No share arithmetic happens here.
  //
  // `expected_share_baisa` joins the select this round and nothing else changes:
  // it is a column of the SAME view, already granted to `authenticated` at the
  // table level and already behind the same can_read_owner_scope predicate — it
  // was simply never asked for. The eq(owner_id) stays exactly where it is; it
  // is what stops an office manager's session, which passes the second arm of
  // that predicate, from summing every owner in the org.
  //
  // The read stays UNBOUNDED on month. The trend takes the trailing twelve, but
  // the `outstanding` figure below is deliberately all-time, so a .gte() here
  // would quietly redefine a stat this card does not own.
  const supabase = await createServerSupabase()
  const { data, error } = await supabase
    .from("owner_portal_monthly")
    .select(
      "building_id, month, collected_share_baisa, expected_share_baisa, outstanding_share_baisa"
    )
    .eq("owner_id", owner.id)

  if (error) console.error("[portal:owner]", error.message)
  const rows = (data ?? []) as unknown as MonthlyRow[]

  const now = new Date()
  const thisMonth = monthKey(now)

  // Combined income this month across every building, and the same figure per
  // building for its row.
  const incomeByBuilding = new Map<string, number>()
  let incomeThisMonth = 0
  let outstanding = 0
  for (const row of rows) {
    const collected = num(row.collected_share_baisa)
    outstanding += num(row.outstanding_share_baisa)
    if (row.month === thisMonth) {
      incomeThisMonth += collected
      incomeByBuilding.set(
        row.building_id,
        (incomeByBuilding.get(row.building_id) ?? 0) + collected
      )
    }
  }

  // The combined twelve-month trend, one point per calendar month ending this
  // one so a month with no income still shows as a gap rather than being
  // dropped — and TWO figures a month now (founder), the pair the office's own
  // collections chart draws:
  //
  //   expected  — the landlord's share of the rent DUE that month (the view's
  //               owner_portal_rent_charges leg: charges bucketed by due_date,
  //               waived and deleted ones excluded, at the share in force on the
  //               due date). What the buildings were contracted to earn them.
  //   collected — the landlord's share of the rent RECEIVED that month.
  //
  // They answer from different tables, so a month can collect MORE than it
  // expected when arrears land late; that is why the two bars stand side by side
  // and are never stacked. Both are GROSS of the management fee — the fee and
  // owner-billable expenses come off later, in the statement — which is what the
  // card's note now says out loud so the chart cannot be read against the
  // statement's net payable and appear wrong.
  const collectedByMonth = new Map<string, number>()
  const expectedByMonth = new Map<string, number>()
  for (const row of rows) {
    collectedByMonth.set(
      row.month,
      (collectedByMonth.get(row.month) ?? 0) + num(row.collected_share_baisa)
    )
    expectedByMonth.set(
      row.month,
      (expectedByMonth.get(row.month) ?? 0) + num(row.expected_share_baisa)
    )
  }
  const trend: TrendPoint[] = []
  for (let i = TREND_MONTHS - 1; i >= 0; i--) {
    const key = monthKey(new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - i, 1)))
    trend.push({
      month: key,
      expectedBaisa: expectedByMonth.get(key) ?? 0,
      collectedBaisa: collectedByMonth.get(key) ?? 0,
    })
  }

  return (
    <div className="flex w-full flex-col gap-3">
      {/* The chrome prints the greeting; the document keeps its heading. */}
      <h1 className="sr-only">{t("title")}</h1>

      {buildings.length === 0 ? (
        <PortalEmpty title={t("emptyTitle")} body={t("emptyBody")} />
      ) : (
        <>
          <PortfolioSummary
            incomeThisMonthBaisa={incomeThisMonth}
            outstandingBaisa={outstanding}
            trend={trend}
            locale={locale}
          />

          {/* Combined statement across every building (§9: per period, combined).
              No buildingId ⇒ the whole portfolio; the picker hands the route a
              from/to so an owner is not stuck with only the current month. */}
          <StatementLauncher />

          {/* The register, headed the way every card on the canvas is headed —
              20px medium ink, no rule, the canvas doing the parting. */}
          <section className="flex min-w-0 flex-col gap-3">
            <h2 className="text-lg font-medium text-foreground">
              {t("buildingsHeading")}
            </h2>
            <BuildingsTable
              buildings={buildings}
              incomeByBuilding={incomeByBuilding}
              locale={locale}
            />
          </section>
        </>
      )}
    </div>
  )
}
