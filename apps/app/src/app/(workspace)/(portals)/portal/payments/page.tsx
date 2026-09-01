import type { Metadata } from "next"
import { getTranslations } from "next-intl/server"

import { PageHeader } from "@/components/shared/page-header"
import { PdfOptionsButton } from "@/components/shared/pdf-options-button"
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
  return { title: t("payments.title") }
}

type PaymentRow = {
  id: string
  receipt_number: string
  received_at: string
  method: string
  amount_baisa: number | string
  reference: string | null
}

/**
 * THE TENANT'S PAYMENT HISTORY — the office's payments register, at the
 * portal's measure.
 *
 * The office reads these rows on /payments as a table: receipt number, date,
 * method, amount, reference, and the receipt as a row action. So does the
 * tenant now. Same primitive, same Dune band, same hairlines, same money at the
 * inline end, same borderless plane closing on its last row.
 *
 * ── the query is untouched ──────────────────────────────────────────────────
 * payments_tenant_portal_select (0006) narrows this to the caller's own
 * payments across every one of their contracts; newest first. Nothing was
 * widened to fill a column — the reference column shows the reference this page
 * already read, and there is no tenant, unit or contract column, because a
 * portal row has never carried those and this pass adds no reads.
 *
 * ── what a phone keeps ──────────────────────────────────────────────────────
 * Columns give way rather than the table panning (founder note 6), and every
 * one that steps out folds back into the receipt cell's own lines: date and
 * method below md, the amount below sm, the reference below lg. So a phone
 * shows two columns holding everything, instead of five columns holding
 * clipped halves — and the receipt download keeps its 44px target at every
 * width, losing only its word below sm (to the aria-label, never to an sr-only
 * span, which would escape the surface's clip and widen the document).
 */
export default async function TenantPayments() {
  const [locale, t, ctx] = await Promise.all([
    resolveLocale(),
    getTranslations("portal.tenant"),
    requirePortalContext(),
  ])

  // payments_tenant_portal_select (0006) narrows this to the caller's own
  // payments across every one of their contracts. Newest first.
  const supabase = await createServerSupabase()
  const { data, error } = await supabase
    .from("payments")
    .select("id, receipt_number, received_at, method, amount_baisa, reference")
    .is("deleted_at", null)
    .order("received_at", { ascending: false })

  if (error) console.error("[portal:payments]", error.message)

  const payments = (data ?? []) as PaymentRow[]

  void ctx // resolved for the guard; the list reads under RLS.

  return (
    <div className="flex w-full flex-col">
      <PageHeader title={t("payments.title")} titleHidden rule={false} />

      <Table label={t("payments.title")} minWidth="38rem" surface="plane">
        <TableHeader>
          <TableRow interactive={false}>
            <TableHead>{t("payments.cols.receipt")}</TableHead>
            <TableHead className="max-md:hidden">{t("payments.cols.date")}</TableHead>
            <TableHead className="max-md:hidden">{t("payments.cols.method")}</TableHead>
            <TableHead money className="max-sm:hidden">
              {t("payments.cols.amount")}
            </TableHead>
            <TableHead className="max-lg:hidden">
              {t("payments.cols.reference")}
            </TableHead>
            {/* aria-label rather than an sr-only span — see the rent schedule's
                note: an absolutely positioned label escapes the surface's clip
                and widens the document at phone width. */}
            <TableHead className="w-px" align="end" aria-label={t("payments.receipt")} />
          </TableRow>
        </TableHeader>

        {payments.length === 0 ? (
          <TableEmpty
            colSpan={6}
            title={t("payments.emptyTitle")}
            body={t("payments.emptyBody")}
          />
        ) : (
          <TableBody>
            {payments.map((p) => (
              <TableRow key={p.id}>
                <TableCell>
                  <span className="numeric font-medium">{p.receipt_number}</span>
                  {/* The columns that stepped out, folded back in where they
                      left: date and method below md, the amount below sm. The
                      row loses nothing at any width — only its shape changes. */}
                  <span className="numeric block text-xs text-muted-foreground md:hidden">
                    {formatDate(p.received_at, locale)} · {t(`method.${p.method}`)}
                  </span>
                  <span className="numeric block font-medium sm:hidden">
                    {formatMoney(p.amount_baisa, locale)}
                  </span>
                  {p.reference && (
                    <span className="numeric block truncate text-xs text-muted-foreground lg:hidden">
                      {t("payments.reference", { reference: p.reference })}
                    </span>
                  )}
                </TableCell>
                <TableCell numeric className="max-md:hidden">
                  {formatDate(p.received_at, locale)}
                </TableCell>
                <TableCell className="max-md:hidden">
                  {t(`method.${p.method}`)}
                </TableCell>
                <TableCell money className="max-sm:hidden">
                  {formatMoney(p.amount_baisa, locale)}
                </TableCell>
                <TableCell
                  numeric
                  muted
                  className="max-lg:hidden"
                  title={p.reference ?? undefined}
                >
                  {p.reference || "–"}
                </TableCell>
                <TableCell align="end">
                  {/* THE RECEIPT IS A ROW ACTION, and it is the shared PDF
                      options popover again — because a tenant's receipt is the
                      one paper in this app most likely to be wanted in the
                      other language, and a bare link cannot ask.

                      What kept it a bare link was real: this panel is
                      absolutely positioned and a table's surface CLIPS its own
                      box (shared/table-scroller.tsx closes the card's last row
                      on `overflow-x-clip overflow-y-clip`), so on the final
                      rows it opened into a cut edge. `float` answers that at
                      the root rather than by giving up the control: the panel
                      is rendered onto <body> in a viewport-fixed layer,
                      measured off the trigger, so no ancestor's clip or
                      stacking context can reach it, and it flips above the row
                      when the bottom of the window is close.

                      The row itself is untouched: the same ghost pill at the
                      same size — h-9, rising to the 44px target on a coarse
                      pointer — the same word hidden below sm with the
                      aria-label carrying the name, the same end alignment. */}
                  <PdfOptionsButton
                    kind="portal-receipt"
                    variant="ghost"
                    size="sm"
                    float
                    /* The tenant is downloading their own receipt, so it opens
                       in the language they are reading the portal in — the
                       language this link used to hard-code, now a default they
                       can move. */
                    defaultLang={locale}
                    ariaLabel={t("payments.receipt")}
                    labelClassName="max-sm:hidden"
                    className="text-brand-ink"
                    primary={{
                      href: `/portal/payments/${p.id}/receipt`,
                      label: t("payments.receipt"),
                    }}
                  />
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        )}
      </Table>
    </div>
  )
}
