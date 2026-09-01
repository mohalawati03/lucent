import type { Metadata } from "next"
import Link from "next/link"
import { XIcon } from "lucide-react"
import { getTranslations } from "next-intl/server"

import {
  ChequeCalendar,
  type CalendarCheque,
} from "@/components/property/cheques/calendar/cheque-calendar"
import { resolveContractScope } from "@/components/property/cheques/query"
import { chequeStatuses, isoDay } from "@/components/property/cheques/status"
import { ChequeViewTabs } from "@/components/property/cheques/view-tabs"
import { CollectionPage } from "@/components/shared/collection-page"
import { resolveLocale } from "@/i18n/locale"
import { requireProductRole } from "@/lib/auth"
import { createServerSupabase } from "@/lib/supabase/server"

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("property.cheques")
  return { title: `${t("title")} · ${t("viewCalendar")}` }
}

type Search = {
  month?: string
  status?: string
  bank?: string
  building?: string
  owner?: string
}

/** Parse YYYY-MM into a (year, 0-based month), clamped, defaulting to this month. */
const parseMonth = (raw: string | undefined): { year: number; month: number } => {
  const now = new Date()
  const m = raw?.match(/^(\d{4})-(\d{2})$/)
  if (m) {
    const year = Number(m[1])
    const month = Number(m[2]) - 1
    if (year >= 1970 && year <= 9999 && month >= 0 && month <= 11) return { year, month }
  }
  return { year: now.getFullYear(), month: now.getMonth() }
}

const monthParam = (year: number, month: number): string =>
  `${year}-${String(month + 1).padStart(2, "0")}`

/**
 * The calendar view of the cheque register — the same rows the list shows, on
 * the day each is due. The QUERY is untouched: the month window, the scope
 * resolution, the status and bank narrowings and the per-day drill-in are the
 * ones this page has always run, and the grid itself is the same component,
 * restyled rather than replaced.
 *
 * What is new is the FRAME: the same CollectionPage header, the same ledger rule
 * under the title and the same Segmented view switch the list wears, so the two
 * views are two views of one page rather than two pages that happen to link to
 * each other.
 *
 * ── why there is no filter bar here ─────────────────────────────────────────
 * The calendar carries scope from wherever the reader arrived — a building, an
 * owner, a bank, a status — but it offers no controls of its own, and it never
 * has. A bar of five dropdowns that only this view could set would be a second
 * filtering surface for one dataset. So the scope is STATED, as the chip the
 * filter bar would have shown, with the one control that matters: remove it.
 */
export default async function ChequeCalendarPage({
  searchParams,
}: {
  searchParams: Promise<Search>
}) {
  await requireProductRole("property", "manager")
  const [locale, params, t] = await Promise.all([
    resolveLocale(),
    searchParams,
    getTranslations("property.cheques"),
  ])

  const { year, month } = parseMonth(params.month)
  const statusFilter =
    params.status && (chequeStatuses as readonly string[]).includes(params.status)
      ? params.status
      : ""
  const bankFilter = params.bank ?? ""
  const buildingFilter = params.building ?? ""
  const ownerFilter = params.owner ?? ""
  const scoped = Boolean(statusFilter || bankFilter || buildingFilter || ownerFilter)

  const supabase = await createServerSupabase()
  const scope = await resolveContractScope(supabase, {
    building: buildingFilter,
    owner: ownerFilter,
  })

  const monthStart = isoDay(new Date(year, month, 1))
  const monthEnd = isoDay(new Date(year, month + 1, 0))

  let query = supabase
    .from("cheques")
    .select("id, due_date, amount_baisa, status")
    .is("deleted_at", null)
    .gte("due_date", monthStart)
    .lte("due_date", monthEnd)

  if (scope) query = query.in("contract_id", scope)
  if (statusFilter) query = query.eq("status", statusFilter)
  if (bankFilter) query = query.eq("bank_name", bankFilter)

  const { data, error } = await query
  if (error) console.error("[cheques:calendar]", error.message)
  const cheques = (data ?? []) as CalendarCheque[]

  // Month navigation and the per-day drill-in keep the active scope filters.
  const scopeQs = () => {
    const qs = new URLSearchParams()
    if (statusFilter) qs.set("status", statusFilter)
    if (bankFilter) qs.set("bank", bankFilter)
    if (buildingFilter) qs.set("building", buildingFilter)
    if (ownerFilter) qs.set("owner", ownerFilter)
    return qs
  }
  const monthHref = (y: number, m: number) => {
    const qs = scopeQs()
    qs.set("month", monthParam(y, m))
    return `/cheques/calendar?${qs.toString()}`
  }
  const prev = month === 0 ? { y: year - 1, m: 11 } : { y: year, m: month - 1 }
  const next = month === 11 ? { y: year + 1, m: 0 } : { y: year, m: month + 1 }
  const now = new Date()

  // A day drills into the list filtered to that single date, carrying scope.
  const dayHref = (date: string) => {
    const qs = scopeQs()
    qs.set("from", date)
    qs.set("to", date)
    return `/cheques?${qs.toString()}`
  }

  const clearHref = `/cheques/calendar?month=${monthParam(year, month)}`

  return (
    <CollectionPage
      /* The chrome prints this section's name at 32px directly above (its route
         match covers /cheques/*), so the <h1> stays in the outline and comes
         off the screen rather than saying it twice — exactly as the list view
         of this same register does. The ledger rule goes with it, so the two
         cheque views open on one identical band: context line, view switch. */
      hideTitle
      rule={false}
      title={t("title")}
      description={t("calendarSubtitle")}
      secondaryActions={<ChequeViewTabs active="calendar" />}
      toolbar={
        scoped ? (
          /* The active-filter chip and its ×, in the filter bar's own shape and
             in the filter bar's own place, so a scoped calendar states its scope
             exactly where a scoped list states it. */
          <div className="no-print flex flex-wrap items-center gap-2 pb-4">
            <span className="inline-flex h-7 items-center rounded-full border border-brand-ink/30 bg-brand-wash px-2.5 text-xs text-brand-ink pointer-coarse:h-11 pointer-coarse:text-sm">
              {t("calendar.filteredNote")}
            </span>
            <Link
              href={clearHref}
              className="inline-flex h-7 shrink-0 items-center gap-1.5 rounded-full px-2 text-xs text-muted-foreground outline-none transition-colors hover:text-foreground hover:underline focus-visible:ring-2 focus-visible:ring-ring pointer-coarse:h-11 pointer-coarse:text-sm"
            >
              <XIcon className="size-3.5" aria-hidden />
              {t("filters.clear")}
            </Link>
          </div>
        ) : undefined
      }
    >
      <ChequeCalendar
        year={year}
        month={month}
        cheques={cheques}
        locale={locale}
        prevHref={monthHref(prev.y, prev.m)}
        nextHref={monthHref(next.y, next.m)}
        todayHref={monthHref(now.getFullYear(), now.getMonth())}
        dayHref={dayHref}
      />
    </CollectionPage>
  )
}
