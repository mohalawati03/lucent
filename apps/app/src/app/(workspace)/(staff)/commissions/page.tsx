import type { Metadata } from "next"
import Link from "next/link"
import { getTranslations } from "next-intl/server"

import { CommissionToggle } from "@/components/sales/commission-toggle"
import { CollectionPage } from "@/components/shared/collection-page"
import { RecordCard, RecordCardHeader } from "@/components/shared/record-card"
import { StatusChip } from "@/components/ui/status-chip"
import {
  Table,
  TableBody,
  TableCell,
  TableEmpty,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table"
import { resolveLocale } from "@/i18n/locale"
import { hasProductRole, requireProductRole } from "@/lib/auth"
import { displayName, formatDate, formatMoney, formatPercent } from "@/lib/format"
import { getOrgContext } from "@/lib/org"
import { createServerSupabase } from "@/lib/supabase/server"
import { cn } from "@/lib/utils"

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("sales.commissions")
  return { title: t("title") }
}

const PERIODS = ["month", "lastMonth", "year", "all"] as const
type Period = (typeof PERIODS)[number]

const periodStart = (period: Period): string | null => {
  const now = new Date()
  if (period === "month") return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1)).toISOString()
  if (period === "lastMonth") return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 1, 1)).toISOString()
  if (period === "year") return new Date(Date.UTC(now.getUTCFullYear(), 0, 1)).toISOString()
  return null
}

const periodEnd = (period: Period): string | null =>
  period === "lastMonth"
    ? new Date(Date.UTC(new Date().getUTCFullYear(), new Date().getUTCMonth(), 1)).toISOString()
    : null

type Line = {
  id: string
  listing_id: string
  agent_user_id: string | null
  role: "listing" | "closing" | "both"
  share_percent: number
  amount_baisa: number
  status: "pending" | "collected"
  created_at: string
  agent: { name: string; name_ar: string | null } | null
  unit_sale_listings: {
    sale_number: string
    title_en: string | null
    title_ar: string | null
    sold_price_baisa: number | null
  } | null
}

/**
 * COMMISSIONS (the website's /sales page: "Who sold what, the split between
 * the agent who listed and the agent who closed, pending against collected,
 * and each agent's performance"). A manager sees the office and settles each
 * share; an agent sees their own.
 */
export default async function CommissionsPage({ searchParams }: { searchParams: Promise<{ period?: string }> }) {
  const user = await requireProductRole("property", "staff")
  const [org, locale, params] = await Promise.all([getOrgContext(), resolveLocale(), searchParams])
  const t = await getTranslations("sales.commissions")
  const isManager = hasProductRole(user, "property", "manager")
  const canSettle = isManager && !org?.isReadOnly
  const period: Period = (PERIODS as readonly string[]).includes(params.period ?? "") ? (params.period as Period) : "year"

  const supabase = await createServerSupabase()
  let query = supabase
    .from("sale_commissions")
    .select(
      "id, listing_id, agent_user_id, role, share_percent, amount_baisa, status, created_at, agent:users!sale_commissions_agent_user_id_fkey(name, name_ar), unit_sale_listings(sale_number, title_en, title_ar, sold_price_baisa)"
    )
    .order("created_at", { ascending: false })
    .limit(1000)
  const from = periodStart(period)
  const to = periodEnd(period)
  if (from) query = query.gte("created_at", from)
  if (to) query = query.lt("created_at", to)
  const { data, error } = await query
  if (error) console.error("[commissions:list]", error.message)
  const lines = (data ?? []) as unknown as Line[]

  // Each agent's results: properties sold (a listing they listed or closed),
  // the sales they closed, and their commission pending against collected.
  type Perf = { name: string; listings: Set<string>; volume: number; pending: number; collected: number }
  const perf = new Map<string, Perf>()
  for (const line of lines) {
    const key = line.agent_user_id ?? "office"
    const name = line.agent ? displayName(line.agent.name, line.agent.name_ar, locale) : t("office")
    const row = perf.get(key) ?? { name, listings: new Set<string>(), volume: 0, pending: 0, collected: 0 }
    row.listings.add(line.listing_id)
    if (line.role !== "listing") row.volume += Number(line.unit_sale_listings?.sold_price_baisa ?? 0)
    if (line.status === "collected") row.collected += Number(line.amount_baisa)
    else row.pending += Number(line.amount_baisa)
    perf.set(key, row)
  }
  const agents = [...perf.values()].sort((a, b) => b.collected + b.pending - (a.collected + a.pending))
  const totals = agents.reduce(
    (acc, a) => ({ pending: acc.pending + a.pending, collected: acc.collected + a.collected }),
    { pending: 0, collected: 0 }
  )

  const pill = (active: boolean) =>
    cn(
      "rounded-full px-3 py-1 text-sm transition-colors",
      active ? "bg-primary text-primary-foreground" : "bg-card text-muted-foreground hover:bg-brand-wash"
    )

  return (
    <CollectionPage
      hideTitle
      rule={false}
      title={t("title")}
      toolbar={
        <div className="flex flex-wrap items-center gap-2">
          {PERIODS.map((p) => (
            <Link key={p} href={p === "year" ? "/commissions" : `/commissions?period=${p}`} className={pill(period === p)}>
              {t(`periods.${p}`)}
            </Link>
          ))}
          <span className="numeric ms-auto text-sm text-muted-foreground">
            {t("totalsLine", {
              pending: formatMoney(totals.pending, locale),
              collected: formatMoney(totals.collected, locale),
            })}
          </span>
        </div>
      }
    >
      <div className="flex flex-col gap-4">
        <RecordCard as="section">
          <RecordCardHeader title={isManager ? t("byAgent") : t("yours")} />
          {agents.length === 0 ? (
            <p className="text-sm text-muted-foreground">{t("none")}</p>
          ) : (
            <Table surface="plane" label={t("byAgent")} className="table-fixed" scroller={false}>
              <TableHeader>
                <TableRow interactive={false}>
                  <TableHead>{t("cols.agent")}</TableHead>
                  <TableHead money className="md:w-28">{t("cols.sold")}</TableHead>
                  <TableHead money className="max-md:hidden md:w-40">{t("cols.volume")}</TableHead>
                  <TableHead money className="md:w-36">{t("cols.pending")}</TableHead>
                  <TableHead money className="md:w-36">{t("cols.collected")}</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {agents.map((a) => (
                  <TableRow key={a.name}>
                    <TableCell className="font-medium">{a.name}</TableCell>
                    <TableCell money>{a.listings.size}</TableCell>
                    <TableCell money className="max-md:hidden">{formatMoney(a.volume, locale)}</TableCell>
                    <TableCell money>{formatMoney(a.pending, locale)}</TableCell>
                    <TableCell money className="font-medium">{formatMoney(a.collected, locale)}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </RecordCard>

        <Table surface="plane" label={t("lines")} className="table-fixed">
          <TableHeader>
            <TableRow interactive={false}>
              <TableHead>{t("cols.property")}</TableHead>
              <TableHead className="max-md:hidden md:w-44">{t("cols.agent")}</TableHead>
              <TableHead className="max-lg:hidden lg:w-36">{t("cols.split")}</TableHead>
              <TableHead money className="md:w-36">{t("cols.amount")}</TableHead>
              <TableHead className="md:w-32">{t("cols.status")}</TableHead>
              {canSettle && <TableHead className="md:w-40" />}
            </TableRow>
          </TableHeader>
          {lines.length === 0 ? (
            <TableEmpty colSpan={canSettle ? 6 : 5} title={t("none")} variant="empty" />
          ) : (
            <TableBody>
              {lines.map((line) => {
                const l = line.unit_sale_listings
                const title = l ? (locale === "ar" ? l.title_ar || l.title_en : l.title_en || l.title_ar) || l.sale_number : "–"
                return (
                  <TableRow key={line.id}>
                    <TableCell>
                      <Link href={`/sales/${line.listing_id}`} className="block truncate font-medium text-brand-ink hover:underline">
                        {title}
                      </Link>
                      <span className="numeric block text-xs text-muted-foreground">{formatDate(line.created_at, locale)}</span>
                    </TableCell>
                    <TableCell className="max-md:hidden">
                      <span className="block truncate">
                        {line.agent ? displayName(line.agent.name, line.agent.name_ar, locale) : t("office")}
                      </span>
                    </TableCell>
                    <TableCell className="max-lg:hidden text-muted-foreground">
                      {t(`role.${line.role}`)} · {formatPercent(line.share_percent, locale, 0)}
                    </TableCell>
                    <TableCell money className="font-medium">{formatMoney(line.amount_baisa, locale)}</TableCell>
                    <TableCell>
                      <StatusChip
                        status={line.status === "collected" ? "cleared" : "pending"}
                        label={t(`status.${line.status}`)}
                      />
                    </TableCell>
                    {canSettle && (
                      <TableCell>
                        <CommissionToggle id={line.id} collected={line.status === "collected"} />
                      </TableCell>
                    )}
                  </TableRow>
                )
              })}
            </TableBody>
          )}
        </Table>
      </div>
    </CollectionPage>
  )
}
