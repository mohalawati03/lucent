import type { Metadata } from "next"
import Link from "next/link"
import { PlusIcon } from "lucide-react"
import { getTranslations } from "next-intl/server"

import { CollectionPage } from "@/components/shared/collection-page"
import { Button } from "@/components/ui/button"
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
import { requireProductRole } from "@/lib/auth"
import { displayName, formatDate, formatMoney } from "@/lib/format"
import { getOrgContext } from "@/lib/org"
import { createServerSupabase } from "@/lib/supabase/server"
import { cn } from "@/lib/utils"

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("sales.buyers")
  return { title: t("title") }
}

type Row = {
  id: string
  name: string
  phone: string | null
  wants_types: string[]
  areas: string[]
  budget_max_baisa: number | null
  status: "active" | "won" | "lost"
  updated_at: string
  agent: { name: string; name_ar: string | null } | null
}

const VIEWS = ["active", "won", "lost", "all"] as const
type View = (typeof VIEWS)[number]

/**
 * THE CUSTOMER LIST (the website's /sales page: "Your customer list is the
 * most valuable thing you own. Today it lives in the manager's phone.") Every
 * buyer the office is working, what they want, and who looks after them.
 */
export default async function BuyersPage({
  searchParams,
}: {
  searchParams: Promise<{ view?: string; mine?: string; q?: string }>
}) {
  const user = await requireProductRole("property", "staff")
  const [org, locale, params] = await Promise.all([getOrgContext(), resolveLocale(), searchParams])
  const t = await getTranslations("sales.buyers")
  const tType = await getTranslations("property.units.type")
  const tStatus = await getTranslations("sales.buyerStatus")
  const canWrite = !org?.isReadOnly

  const view: View = (VIEWS as readonly string[]).includes(params.view ?? "") ? (params.view as View) : "active"
  const mine = params.mine === "1"
  const q = (params.q ?? "").trim().slice(0, 60)

  const supabase = await createServerSupabase()
  let query = supabase
    .from("buyers")
    .select(
      "id, name, phone, wants_types, areas, budget_max_baisa, status, updated_at, agent:users!buyers_agent_user_id_fkey(name, name_ar)"
    )
    .is("deleted_at", null)
    .order("updated_at", { ascending: false })
    .limit(500)
  if (view !== "all") query = query.eq("status", view)
  if (mine) query = query.eq("agent_user_id", user.id)
  if (q) query = query.or(`name.ilike.%${q.replace(/[%,()]/g, "")}%,phone.ilike.%${q.replace(/[%,()]/g, "")}%`)
  const { data, error } = await query
  if (error) console.error("[buyers:list]", error.message)
  const rows = (data ?? []) as unknown as Row[]

  const href = (next: { view?: View; mine?: boolean }) => {
    const qs = new URLSearchParams()
    const v = next.view ?? view
    const m = next.mine ?? mine
    if (v !== "active") qs.set("view", v)
    if (m) qs.set("mine", "1")
    if (q) qs.set("q", q)
    const s = qs.toString()
    return s ? `/buyers?${s}` : "/buyers"
  }
  const pill = (active: boolean) =>
    cn(
      "rounded-full px-3 py-1 text-sm transition-colors",
      active ? "bg-primary text-primary-foreground" : "bg-card text-muted-foreground hover:bg-brand-wash"
    )

  const addButton = canWrite ? (
    <Button asChild>
      <Link href="/buyers/new">
        <PlusIcon aria-hidden />
        {t("add")}
      </Link>
    </Button>
  ) : undefined

  const wants = (row: Row) =>
    [
      row.wants_types.length ? row.wants_types.map((w) => tType(w)).join(", ") : null,
      row.areas.length ? row.areas.join(", ") : null,
    ]
      .filter(Boolean)
      .join(" · ") || t("anything")

  return (
    <CollectionPage
      hideTitle
      rule={false}
      title={t("title")}
      action={addButton}
      toolbar={
        <div className="flex flex-wrap items-center gap-2">
          {VIEWS.map((v) => (
            <Link key={v} href={href({ view: v })} className={pill(view === v)} aria-current={view === v ? "page" : undefined}>
              {t(`views.${v}`)}
            </Link>
          ))}
          <span className="mx-1 h-5 w-px bg-hairline" aria-hidden />
          <Link href={href({ mine: !mine })} className={pill(mine)} aria-pressed={mine}>
            {t("mine")}
          </Link>
          <form action="/buyers" className="ms-auto">
            {view !== "active" && <input type="hidden" name="view" value={view} />}
            {mine && <input type="hidden" name="mine" value="1" />}
            <input
              type="search"
              name="q"
              defaultValue={q}
              placeholder={t("search")}
              aria-label={t("search")}
              className="h-9 w-56 rounded-full border border-input bg-card px-3 text-sm"
            />
          </form>
        </div>
      }
    >
      <Table surface="plane" label={t("title")} className="table-fixed">
        <TableHeader>
          <TableRow interactive={false}>
            <TableHead>{t("cols.name")}</TableHead>
            <TableHead className="max-md:hidden">{t("cols.wants")}</TableHead>
            <TableHead money className="md:w-36">{t("cols.budget")}</TableHead>
            <TableHead className="max-lg:hidden lg:w-40">{t("cols.agent")}</TableHead>
            <TableHead className="md:w-28">{t("cols.status")}</TableHead>
            <TableHead className="max-xl:hidden xl:w-32">{t("cols.updated")}</TableHead>
          </TableRow>
        </TableHeader>
        {rows.length === 0 ? (
          <TableEmpty
            colSpan={6}
            title={view === "active" && !mine && !q ? t("empty.title") : t("empty.filteredTitle")}
            body={view === "active" && !mine && !q ? t("empty.body") : undefined}
            action={view === "active" && !mine && !q ? addButton : undefined}
            variant={view === "active" && !mine && !q ? "empty" : "filtered"}
          />
        ) : (
          <TableBody>
            {rows.map((row) => (
              <TableRow key={row.id}>
                <TableCell>
                  <Link href={`/buyers/${row.id}`} className="block truncate font-medium text-brand-ink hover:underline">
                    {row.name}
                  </Link>
                  {row.phone && (
                    <bdi dir="ltr" className="numeric block text-xs text-muted-foreground">
                      {row.phone}
                    </bdi>
                  )}
                </TableCell>
                <TableCell className="max-md:hidden">
                  <span className="block truncate text-muted-foreground" title={wants(row)}>
                    {wants(row)}
                  </span>
                </TableCell>
                <TableCell money>
                  {row.budget_max_baisa != null ? formatMoney(row.budget_max_baisa, locale) : "–"}
                </TableCell>
                <TableCell className="max-lg:hidden">
                  <span className="block truncate">
                    {row.agent ? displayName(row.agent.name, row.agent.name_ar, locale) : "–"}
                  </span>
                </TableCell>
                <TableCell>
                  <StatusChip
                    status={row.status === "won" ? "cleared" : "neutral"}
                    label={tStatus(row.status)}
                  />
                </TableCell>
                <TableCell className="numeric max-xl:hidden">{formatDate(row.updated_at, locale)}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        )}
      </Table>
    </CollectionPage>
  )
}
