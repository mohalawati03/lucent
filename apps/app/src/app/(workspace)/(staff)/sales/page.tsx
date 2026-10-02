import type { Metadata } from "next"
import Link from "next/link"
import { GlobeIcon, PlusIcon } from "lucide-react"
import { getTranslations } from "next-intl/server"

import { CollectionPage } from "@/components/shared/collection-page"
import { Button } from "@/components/ui/button"
import { StatusChip, type StatusTone } from "@/components/ui/status-chip"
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
import { requireProductRole } from "@/lib/auth"
import { displayName, formatDate, formatMoney } from "@/lib/format"
import { getOrgContext } from "@/lib/org"
import { createServerSupabase } from "@/lib/supabase/server"
import { cn } from "@/lib/utils"

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("sales.listings")
  return { title: t("title") }
}

type Row = {
  id: string
  sale_number: string
  status: "for_sale" | "under_offer" | "sold" | "withdrawn"
  asking_price_baisa: number
  sold_price_baisa: number | null
  title_en: string | null
  title_ar: string | null
  published: boolean
  created_at: string
  agent_user_id: string | null
  units: {
    unit_number: string
    type: string
    buildings: { name_en: string; name_ar: string | null; kind: string } | null
  } | null
  agent: { name: string; name_ar: string | null } | null
}

const TONE: Record<Row["status"], StatusTone> = {
  for_sale: "neutral",
  under_offer: "pending",
  sold: "cleared",
  withdrawn: "neutral",
}

const VIEWS = ["open", "sold", "withdrawn", "all"] as const
type View = (typeof VIEWS)[number]

/**
 * THE LISTINGS REGISTER (the website's /sales page). Every property the
 * office has for sale, whoever's it is: everyone sees every listing, and the
 * agent column says whose it is. Opening one leads to its own page, where only
 * that agent (or a manager) can change it.
 */
export default async function SalesPage({
  searchParams,
}: {
  searchParams: Promise<{ view?: string; mine?: string }>
}) {
  const user = await requireProductRole("property", "staff")
  const [org, locale, params] = await Promise.all([getOrgContext(), resolveLocale(), searchParams])
  const t = await getTranslations("sales.listings")
  const tType = await getTranslations("property.units.type")
  const canWrite = !org?.isReadOnly

  const view: View = (VIEWS as readonly string[]).includes(params.view ?? "") ? (params.view as View) : "open"
  const mine = params.mine === "1"

  const supabase = await createServerSupabase()
  let query = supabase
    .from("unit_sale_listings")
    .select(
      "id, sale_number, status, asking_price_baisa, sold_price_baisa, title_en, title_ar, published, created_at, agent_user_id, units(unit_number, type, buildings(name_en, name_ar, kind)), agent:users!unit_sale_listings_agent_user_id_fkey(name, name_ar)"
    )
    .is("deleted_at", null)
    .order("created_at", { ascending: false })
    .limit(500)
  if (view === "open") query = query.in("status", ["for_sale", "under_offer"])
  if (view === "sold") query = query.eq("status", "sold")
  if (view === "withdrawn") query = query.eq("status", "withdrawn")
  if (mine) query = query.eq("agent_user_id", user.id)
  const { data, error } = await query
  if (error) console.error("[sales:list]", error.message)
  const rows = (data ?? []) as unknown as Row[]

  const href = (next: { view?: View; mine?: boolean }) => {
    const qs = new URLSearchParams()
    const v = next.view ?? view
    const m = next.mine ?? mine
    if (v !== "open") qs.set("view", v)
    if (m) qs.set("mine", "1")
    const s = qs.toString()
    return s ? `/sales?${s}` : "/sales"
  }

  const property = (row: Row) => {
    const title = locale === "ar" ? row.title_ar || row.title_en : row.title_en || row.title_ar
    if (title) return title
    const unit = row.units
    if (!unit) return row.sale_number
    const b = unit.buildings
    if (!b || b.kind === "standalone") return unit.unit_number
    return `${unit.unit_number} · ${displayName(b.name_en, b.name_ar, locale)}`
  }

  const addButton = canWrite ? (
    <Button asChild>
      <Link href="/sales/new">
        <PlusIcon aria-hidden />
        {t("add")}
      </Link>
    </Button>
  ) : undefined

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
      action={addButton}
      secondaryActions={
        <Button asChild variant="outline">
          <a href="/listings" target="_blank" rel="noreferrer">
            <GlobeIcon aria-hidden />
            {t("publicSite")}
          </a>
        </Button>
      }
      toolbar={
        <div className="flex flex-wrap items-center gap-2" role="navigation" aria-label={t("filters")}>
          {VIEWS.map((v) => (
            <Link key={v} href={href({ view: v })} className={pill(view === v)} aria-current={view === v ? "page" : undefined}>
              {t(`views.${v}`)}
            </Link>
          ))}
          <span className="mx-1 h-5 w-px bg-hairline" aria-hidden />
          <Link href={href({ mine: !mine })} className={pill(mine)} aria-pressed={mine}>
            {t("mine")}
          </Link>
        </div>
      }
    >
      <Table surface="plane" label={t("title")} className="table-fixed">
        <TableHeader>
          <TableRow interactive={false}>
            <TableHead>{t("cols.property")}</TableHead>
            <TableHead className="max-md:hidden md:w-32">{t("cols.type")}</TableHead>
            <TableHead money className="md:w-36">{t("cols.price")}</TableHead>
            <TableHead className="md:w-36">{t("cols.status")}</TableHead>
            <TableHead className="max-lg:hidden lg:w-44">{t("cols.agent")}</TableHead>
            <TableHead className="max-xl:hidden xl:w-32">{t("cols.listed")}</TableHead>
          </TableRow>
        </TableHeader>
        {rows.length === 0 ? (
          <TableEmpty
            colSpan={6}
            title={view === "open" && !mine ? t("empty.title") : t("empty.filteredTitle")}
            body={view === "open" && !mine ? t("empty.body") : undefined}
            action={view === "open" && !mine ? addButton : undefined}
            variant={view === "open" && !mine ? "empty" : "filtered"}
          />
        ) : (
          <TableBody>
            {rows.map((row) => (
              <TableRow key={row.id}>
                <TableCell>
                  <Link
                    href={`/sales/${row.id}`}
                    title={property(row)}
                    className="block truncate font-medium text-brand-ink hover:underline"
                  >
                    {property(row)}
                  </Link>
                  <span className="numeric flex items-center gap-1.5 text-xs text-muted-foreground">
                    {row.sale_number}
                    {row.published && (
                      <span className="inline-flex items-center gap-1">
                        · <GlobeIcon className="size-3" aria-hidden />
                        {t("published")}
                      </span>
                    )}
                  </span>
                </TableCell>
                <TableCell className="max-md:hidden">{row.units ? tType(row.units.type) : "–"}</TableCell>
                <TableCell money className="font-medium">
                  {formatMoney(row.status === "sold" && row.sold_price_baisa != null ? row.sold_price_baisa : row.asking_price_baisa, locale)}
                </TableCell>
                <TableCell>
                  <StatusChip status={TONE[row.status]} label={t(`status.${row.status}`)} />
                </TableCell>
                <TableCell className="max-lg:hidden">
                  <span className="block truncate">
                    {row.agent ? displayName(row.agent.name, row.agent.name_ar, locale) : t("noAgent")}
                  </span>
                </TableCell>
                <TableCell className="numeric max-xl:hidden">{formatDate(row.created_at, locale)}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        )}
      </Table>
    </CollectionPage>
  )
}
