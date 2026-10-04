import Link from "next/link"
import { getTranslations } from "next-intl/server"

import { ProspectDialog } from "@/components/admin/prospect-dialog"
import { EmptyState } from "@/components/shared/empty-state"
import { PageHeader } from "@/components/shared/page-header"
import { Badge } from "@/components/ui/badge"
import type { Locale } from "@/i18n/config"
import { PROSPECT_STAGES, pipelineForecast, type Prospect, type ProspectStage } from "@/lib/admin-prospects"
import { formatDate, formatMoney, formatNumber } from "@/lib/format"
import { cn } from "@/lib/utils"

const th =
  "sticky top-0 z-10 border-b border-border bg-card px-3 py-2 text-start text-xs font-semibold text-muted-foreground"
const td = "border-b border-border px-3 py-2.5 align-middle"

const STAGE_BADGE: Record<ProspectStage, "outline" | "pending" | "cleared" | "default"> = {
  lead: "pending",
  contacted: "default",
  demo: "default",
  proposal: "default",
  won: "cleared",
  lost: "outline",
}

/** wa.me wants the full international number: an 8-digit Omani number gains 968. */
const whatsappHref = (phone: string) => {
  const digits = phone.replace(/\D/g, "").replace(/^00/, "")
  return `https://wa.me/${digits.length === 8 ? `968${digits}` : digits}`
}

/** Today in Muscat, as YYYY-MM-DD — the calendar the next actions are kept in. */
const muscatToday = () =>
  new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Muscat" }).format(new Date())

/**
 * Lucent's sales pipeline (0052): the header with "Add prospect", the stage
 * filter, the due line, and the table — each row opening its prospect. Every
 * demo request from the website lands here as a lead due tomorrow; calls,
 * WhatsApp and Instagram enquiries are added by hand with their source. Open
 * prospects first, the most overdue next action on top: the list is the
 * founder's day.
 *
 * Kept apart from the page so the board can be measured with sample rows —
 * the admin desk itself is behind two-factor authentication.
 */
export async function ProspectsBoard({
  prospects,
  stageParam,
  open,
  locale,
  basePath = "/admin/prospects",
}: {
  /** null: the pipeline is not deployed on this database yet */
  prospects: Prospect[] | null
  stageParam?: string
  open?: string
  locale: Locale
  basePath?: string
}) {
  const t = await getTranslations("admin.prospects")

  const stage = (PROSPECT_STAGES as readonly string[]).includes(stageParam ?? "")
    ? (stageParam as ProspectStage)
    : null
  const today = muscatToday()

  const header = (
    <PageHeader
      title={t("title")}
      description={t("description")}
      actions={<ProspectDialog prospect={null} triggerLabel={t("add")} triggerVariant="default" />}
    />
  )

  if (prospects === null) {
    return (
      <>
        {header}
        <div className="rounded-lg border border-dashed border-border bg-card px-4 py-6">
          <p className="max-w-prose text-sm text-muted-foreground">{t("unavailable")}</p>
        </div>
      </>
    )
  }

  const counts = new Map<string, number>()
  for (const p of prospects) counts.set(p.stage, (counts.get(p.stage) ?? 0) + 1)
  const shown = stage ? prospects.filter((p) => p.stage === stage) : prospects
  const forecast = pipelineForecast(prospects)
  const due = prospects.filter(
    (p) =>
      p.stage !== "won" && p.stage !== "lost" && p.next_action_date !== null && p.next_action_date <= today
  ).length

  const next = (p: Prospect) => {
    if (!p.next_action_date) return <span className="text-muted-foreground">–</span>
    const closed = p.stage === "won" || p.stage === "lost"
    const overdue = !closed && p.next_action_date < today
    const isToday = !closed && p.next_action_date === today
    return (
      <span className={cn(overdue && "font-medium text-overdue", isToday && "font-medium")}>
        {formatDate(p.next_action_date, locale)}
        {overdue ? <span className="block text-xs">{t("overdue")}</span> : null}
        {isToday ? <span className="block text-xs text-muted-foreground">{t("today")}</span> : null}
      </span>
    )
  }

  return (
    <>
      {header}

      <nav aria-label={t("stageFilter")} className="mb-4 flex flex-wrap gap-1.5">
        {[null, ...PROSPECT_STAGES].map((value) => {
          const active = value === stage
          const count = value === null ? prospects.length : (counts.get(value) ?? 0)
          return (
            <Link
              key={value ?? "all"}
              href={value === null ? basePath : `${basePath}?stage=${value}`}
              aria-current={active ? "page" : undefined}
              className={cn(
                "rounded-full px-3 py-1.5 text-sm transition-colors",
                active
                  ? "bg-primary text-primary-foreground"
                  : "bg-card text-muted-foreground hover:text-foreground"
              )}
            >
              {value === null ? t("all") : t(`stage.${value}`)}
              <span className="numeric ms-1.5 opacity-70">{formatNumber(count, locale)}</span>
            </Link>
          )
        })}
      </nav>

      {due > 0 ? <p className="mb-4 text-sm text-muted-foreground">{t("dueLine", { count: due })}</p> : null}

      {/* 0071: what the open pipeline would bring each month, every prospect
          at the plan it was asked about — 29 selling, 49 managing rentals, 39
          for one not asked yet. */}
      {forecast.open > 0 ? (
        <p className="mb-4 text-sm text-muted-foreground">
          {t("forecastLine", {
            count: forecast.open,
            amount: formatMoney(forecast.monthBaisa, locale),
            sales: formatNumber(forecast.sales, locale),
            rental: formatNumber(forecast.rental, locale),
            unknown: formatNumber(forecast.unknown, locale),
          })}
        </p>
      ) : null}

      {shown.length === 0 ? (
        <EmptyState title={t("emptyTitle")} body={t("emptyBody")} />
      ) : (
        <div className="overflow-x-auto rounded-card bg-card">
          <table className="w-full min-w-[56rem] text-sm">
            <thead>
              <tr>
                <th className={th}>{t("columns.prospect")}</th>
                <th className={th}>{t("columns.contact")}</th>
                <th className={`${th} text-end`}>{t("columns.units")}</th>
                <th className={th}>{t("columns.plan")}</th>
                <th className={th}>{t("columns.source")}</th>
                <th className={th}>{t("columns.stage")}</th>
                <th className={th}>{t("columns.next")}</th>
                <th className={th}>
                  <span className="sr-only">{t("columns.actions")}</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {shown.map((p) => (
                <tr key={p.id} className="hover:bg-muted/40">
                  <td className={td}>
                    <span className="font-medium">{p.name}</span>
                    <span className="block text-xs text-muted-foreground">
                      {[p.office_name, p.area].filter(Boolean).join(" · ") || "–"}
                    </span>
                  </td>
                  <td className={td}>
                    {p.phone ? (
                      <a
                        href={whatsappHref(p.phone)}
                        target="_blank"
                        rel="noopener noreferrer"
                        dir="ltr"
                        className="numeric hover:underline"
                      >
                        {p.phone}
                      </a>
                    ) : null}
                    {p.email ? (
                      <a
                        href={`mailto:${p.email}`}
                        dir="ltr"
                        className="block text-xs text-muted-foreground hover:underline"
                      >
                        {p.email}
                      </a>
                    ) : null}
                  </td>
                  <td className={`${td} numeric text-end`}>
                    {p.unit_count === null ? "–" : formatNumber(p.unit_count, locale)}
                  </td>
                  <td className={td}>{t(`plan_interest.${p.plan_interest ?? "unknown"}`)}</td>
                  <td className={td}>
                    {t(`source.${p.source}`)}
                    <span className="block text-xs text-muted-foreground">{formatDate(p.created_at, locale)}</span>
                  </td>
                  <td className={td}>
                    <Badge variant={STAGE_BADGE[p.stage]}>{t(`stage.${p.stage}`)}</Badge>
                  </td>
                  <td className={td}>{next(p)}</td>
                  <td className={`${td} text-end`}>
                    <ProspectDialog prospect={p} triggerLabel={t("open")} defaultOpen={open === p.id} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  )
}
