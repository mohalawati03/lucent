import type { Metadata } from "next"
import Link from "next/link"
import { ReceiptTextIcon } from "lucide-react"
import { getTranslations } from "next-intl/server"

import { StatChip } from "@/components/portal/stat-chip"
import { rentChargeVariant } from "@/components/portal/tenant/portal-status"
import { PageHeader } from "@/components/shared/page-header"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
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
  return { title: t("rent.title") }
}

type ChargeRow = {
  id: string
  due_date: string
  period_start: string
  period_end: string
  amount_baisa: number | string
  amount_paid_baisa: number | string
  status: string
}

const num = (v: number | string): number => {
  const n = Number(v)
  return Number.isFinite(n) ? n : 0
}

/**
 * THE RENT SCHEDULE, on the office's own register anatomy.
 *
 * ── the same rows, in the product's table ───────────────────────────────────
 * The schedule was a stack of hand-built p-4 planes. It is now the workspace's
 * table — the shared ui/table on the borderless `plane` surface, the Dune
 * heading band, hairline rows, money at the inline end on tabular figures, the
 * last row closing on the frame — which is what a manager reads the SAME rows
 * in on a contract's ledger tab. Two people looking at one rent schedule should
 * not be looking at two designs.
 *
 * ── nothing about the data moved ────────────────────────────────────────────
 * The query is unchanged: rent_charges under the tenant's own RLS policy
 * (rent_charges_tenant_portal_select, 0006), no contract id supplied, newest
 * period first. The outstanding figure is still summed here from the rows that
 * policy returned, and the pay link still reaches only the three charge states
 * §8.5 allows a transfer against.
 *
 * ── what a phone keeps ──────────────────────────────────────────────────────
 * Columns step out rather than the table panning (founder note 6): the tenancy
 * PERIOD leaves below sm, because the due date beside it answers the same
 * question in a third of the width. What never leaves is the due date, the
 * amount, the status and the way to pay — and a part-paid charge carries its
 * "{paid} paid" line under the amount at EVERY width, so no reader loses the
 * one fact that explains a balance.
 */
export default async function TenantRentSchedule() {
  const [locale, t, ctx] = await Promise.all([
    resolveLocale(),
    getTranslations("portal.tenant"),
    requirePortalContext(),
  ])

  // rent_charges_tenant_portal_select (0006) narrows this to the caller's own
  // charges; no contract id is supplied, so nothing outside their tenancies can
  // be read. Newest period first, matching how the payments list reads.
  const supabase = await createServerSupabase()
  const { data, error } = await supabase
    .from("rent_charges")
    .select("id, due_date, period_start, period_end, amount_baisa, amount_paid_baisa, status")
    .is("deleted_at", null)
    .order("due_date", { ascending: false })

  if (error) console.error("[portal:rent]", error.message)

  const charges = (data ?? []) as ChargeRow[]

  // Outstanding across every charge that is not settled or waived: the one
  // figure a tenant scans for. Computed from amount minus what is recorded paid.
  const outstanding = charges.reduce((sum, c) => {
    if (c.status === "paid" || c.status === "waived") return sum
    return sum + Math.max(0, num(c.amount_baisa) - num(c.amount_paid_baisa))
  }, 0)

  void ctx // context resolved for the guard; the schedule reads under RLS.

  return (
    <div className="flex w-full flex-col">
      {/* The chrome prints "Rent" at 32px above this page, so the h1 stays in
          the outline and comes off the screen, and the ledger rule goes with
          it — this design parts its bands with the canvas alone. */}
      <PageHeader
        title={t("rent.title")}
        titleHidden
        rule={false}
        actions={
          outstanding > 0 ? (
            <Button asChild>
              <Link href="/portal/pay">{t("pay.title")}</Link>
            </Button>
          ) : undefined
        }
      />

      {charges.length > 0 && (
        // The one figure first (founder note 77): beige is the money-owed
        // category and carries no judgement; the status ink on the number says
        // whether this is a debt or a clean slate. The plane takes the
        // workspace card's radius and padding so the page has one geometry.
        <StatChip
          className="mb-3 rounded-card p-5 sm:p-6"
          label={t("rent.outstanding")}
          value={formatMoney(outstanding, locale)}
          Icon={ReceiptTextIcon}
          tone="beige"
          valueClassName={outstanding > 0 ? "text-overdue" : "text-cleared"}
        />
      )}

      <Table label={t("rent.title")} minWidth="34rem" surface="plane">
        <TableHeader>
          <TableRow interactive={false}>
            <TableHead>{t("rent.cols.due")}</TableHead>
            <TableHead className="max-sm:hidden">{t("rent.cols.period")}</TableHead>
            <TableHead money>{t("rent.cols.amount")}</TableHead>
            <TableHead>{t("rent.cols.status")}</TableHead>
            {/* aria-label, not an sr-only span: sr-only is absolutely positioned
                and its containing block sits outside the surface's clip, so at
                phone width it widens the document (the contracts ledger's own
                lesson). */}
            <TableHead
              className="w-px"
              align="end"
              aria-label={t("rent.payByTransfer")}
            />
          </TableRow>
        </TableHeader>

        {charges.length === 0 ? (
          <TableEmpty
            colSpan={5}
            title={t("rent.emptyTitle")}
            body={t("rent.emptyBody")}
          />
        ) : (
          <TableBody>
            {charges.map((c) => {
              const paid = num(c.amount_paid_baisa)
              const partial = paid > 0 && c.status !== "paid"
              // The same three states the stack of cards offered a transfer
              // against (§8.5) — nothing gained, nothing taken away.
              const payable =
                c.status === "due" || c.status === "overdue" || partial
              return (
                <TableRow key={c.id}>
                  <TableCell numeric>{formatDate(c.due_date, locale)}</TableCell>
                  <TableCell numeric className="max-sm:hidden">
                    {formatDate(c.period_start, locale)} –{" "}
                    {formatDate(c.period_end, locale)}
                  </TableCell>
                  <TableCell money>
                    {formatMoney(c.amount_baisa, locale)}
                    {partial && (
                      <span className="numeric block text-xs font-normal text-muted-foreground">
                        {t("rent.paidOf", { paid: formatMoney(paid, locale) })}
                      </span>
                    )}
                  </TableCell>
                  <TableCell>
                    <Badge variant={rentChargeVariant(c.status)}>
                      {t(`rentStatus.${c.status}`)}
                    </Badge>
                  </TableCell>
                  <TableCell align="end">
                    {payable && (
                      /* "Pay" on screen, "Pay by transfer" to a screen reader:
                         the visible word is contained in the accessible name
                         (WCAG 2.5.3), and the short label is what lets this
                         column stand beside the amount and the badge at 360px
                         without the surface clipping its own last column. */
                      <Link
                        href={`/portal/pay?charge=${c.id}`}
                        aria-label={t("rent.payByTransfer")}
                        className="font-medium whitespace-nowrap text-brand-ink hover:underline"
                      >
                        {t("rent.pay")}
                      </Link>
                    )}
                  </TableCell>
                </TableRow>
              )
            })}
          </TableBody>
        )}
      </Table>
    </div>
  )
}
