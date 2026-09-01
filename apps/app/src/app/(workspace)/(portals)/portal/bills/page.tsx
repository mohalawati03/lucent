import type { Metadata } from "next"
import { getTranslations } from "next-intl/server"

import { utilityBillVariant } from "@/components/portal/tenant/portal-status"
import { PageHeader } from "@/components/shared/page-header"
import { Badge } from "@/components/ui/badge"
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
import { formatDate, formatMoney } from "@/lib/format"
import { requirePortalContext } from "@/lib/portal/tenant-context"
import { createServerSupabase } from "@/lib/supabase/server"

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("portal.tenant")
  return { title: t("bills.title") }
}

type BillRow = {
  id: string
  type: string
  period_start: string
  period_end: string
  amount_baisa: number | string
  due_date: string | null
  status: string
  responsible: string
}

/**
 * THE UTILITY BILLS ON THIS UNIT — the office's /utilities register, read from
 * the other side of the same rows.
 *
 * Table, not a stack of cards: the shared primitive on the borderless plane,
 * money at the inline end, the status as a badge that carries its own word
 * (never hue alone, §8.4.1). Paid stays NEUTRAL here exactly as it is on the
 * staff list — the same bill must not be green to a tenant and colourless to
 * the office, and a settled bill is not a problem either way (§2.3).
 *
 * The read is untouched: utility_bills_tenant_portal_select (0006) admits a bill
 * only when its period overlaps a tenancy of theirs on that unit, so a prior
 * tenant's bills stay invisible. Latest period first.
 *
 * Below md the period folds into the type cell and "paid by" joins it, so a
 * phone still shows every fact the desktop row does — one column instead of
 * five clipped ones.
 */
export default async function TenantUtilityBills() {
  const [locale, t, ctx] = await Promise.all([
    resolveLocale(),
    getTranslations("portal.tenant"),
    requirePortalContext(),
  ])

  const supabase = await createServerSupabase()
  const { data, error } = await supabase
    .from("utility_bills")
    .select("id, type, period_start, period_end, amount_baisa, due_date, status, responsible")
    .is("deleted_at", null)
    .order("period_end", { ascending: false })

  if (error) console.error("[portal:bills]", error.message)

  const bills = (data ?? []) as BillRow[]

  void ctx // resolved for the guard; the list reads under RLS.

  return (
    <div className="flex w-full flex-col">
      <PageHeader title={t("bills.title")} titleHidden rule={false} />

      <Table label={t("bills.title")} minWidth="36rem" surface="plane">
        <TableHeader>
          <TableRow interactive={false}>
            <TableHead>{t("bills.cols.type")}</TableHead>
            <TableHead className="max-md:hidden">{t("bills.cols.period")}</TableHead>
            <TableHead money>{t("bills.cols.amount")}</TableHead>
            <TableHead>{t("bills.cols.status")}</TableHead>
            <TableHead className="max-lg:hidden">
              {t("bills.cols.responsible")}
            </TableHead>
          </TableRow>
        </TableHeader>

        {bills.length === 0 ? (
          <TableEmpty
            colSpan={5}
            title={t("bills.emptyTitle")}
            body={t("bills.emptyBody")}
          />
        ) : (
          <TableBody>
            {bills.map((b) => (
              <TableRow key={b.id}>
                <TableCell>
                  <span className="font-medium">{t(`utilityType.${b.type}`)}</span>
                  {/* The stepped-out columns, folded back into the row's own
                      cell at the width that dropped them. */}
                  <span className="numeric block text-xs text-muted-foreground md:hidden">
                    {formatDate(b.period_start, locale)} –{" "}
                    {formatDate(b.period_end, locale)}
                  </span>
                  <span className="block text-xs text-muted-foreground lg:hidden">
                    {t(`billResponsible.${b.responsible}`)}
                  </span>
                </TableCell>
                <TableCell numeric className="max-md:hidden">
                  {formatDate(b.period_start, locale)} –{" "}
                  {formatDate(b.period_end, locale)}
                </TableCell>
                <TableCell money>{formatMoney(b.amount_baisa, locale)}</TableCell>
                <TableCell>
                  <Badge variant={utilityBillVariant(b.status)}>
                    {t(`billStatus.${b.status}`)}
                  </Badge>
                </TableCell>
                <TableCell muted className="max-lg:hidden">
                  {t(`billResponsible.${b.responsible}`)}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        )}
      </Table>
    </div>
  )
}
