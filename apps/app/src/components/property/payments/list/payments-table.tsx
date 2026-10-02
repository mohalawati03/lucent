"use client"

import * as React from "react"
import Link from "next/link"
import { useRouter } from "next/navigation"
import { useTranslations } from "next-intl"
import {
  BanIcon,
  DownloadIcon,
  MoreHorizontalIcon,
  SquareArrowOutUpRightIcon,
} from "lucide-react"
import { toast } from "sonner"

import { locales, type Locale } from "@/i18n/config"
import { CardGrid, CardField, ListCard } from "@/components/shared/card-grid"
import { useSetParam } from "@/components/shared/use-set-param"
import { Button } from "@/components/ui/button"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown"
import {
  Table,
  TableActionsCell,
  TableActionsHead,
  TableBody,
  TableCell,
  TableEmpty,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table"
import { formatDate, formatMoney } from "@/lib/format"
import { undoToast } from "@/lib/undo-toast"

import { restoreVoidedPayment, voidPayment } from "../actions"
import { PaymentMethodBadge } from "../method-badge"
import type { PaymentMethod } from "../schema"

export type PaymentRow = {
  id: string
  receipt_number: string
  received_at: string
  method: PaymentMethod
  amount_baisa: number
  reference: string | null
  contract_id: string
  contract_number: string
  unit_number: string
  buildingName: string
  tenantName: string
}

/**
 * THE PAYMENTS TABLE, rebuilt on the units pattern (the stage 5 template).
 *
 * ── what it is made of ───────────────────────────────────────────────────────
 * The Table primitive, nothing hand-built: the Dune header band closed by the
 * ledger edge, hairline rows at 12px vertical padding, a real <colgroup> so a
 * column does not re-flow when one tenant has a long name, money to the inline
 * end with tabular figures, and the method in a fixed-width column as a badge
 * carrying an icon and a word (never hue alone, §8.4.1).
 *
 * ── the money is colourless, deliberately ────────────────────────────────────
 * Every row on this page is money that ARRIVED. Nothing here needs a person to
 * act, so nothing here carries a tone (§6): the method badges are the quiet
 * outline pill, the amounts are plain ink, and the only colour this table can
 * show is the destructive item inside an open row menu.
 *
 * ── the receipt is a row action, not a column ────────────────────────────────
 * §8.5 issues a numbered receipt the moment a payment is recorded, and the
 * office prints it far more often than it opens the payment. It used to live
 * only on the record page, two navigations away; it is now the second item of
 * every row's menu, pointing at the SAME route the record page uses
 * (/payments/{id}/receipt) — opened in a new tab so the list is kept.
 *
 * ── why it is a client component ─────────────────────────────────────────────
 * The row menu, the void-with-undo and the sort header are all state or
 * handlers. The DATA is still fetched, filtered, sorted and paged on the SERVER
 * (§13) and arrives as plain rows; nothing here queries anything, and the sort
 * header only rewrites the query string for the server to answer.
 */

export const PaymentsTable = ({
  rows,
  locale,
  dir = "desc",
  canVoid = false,
  empty,
}: {
  rows: PaymentRow[]
  locale: Locale
  /** The server's current order on `received_at`. */
  dir?: "asc" | "desc"
  /** Manager on a writable org: the row menu's Void. */
  canVoid?: boolean
  /** Rendered inside the table's own body, so the head and the widths survive. */
  empty?: {
    title: string
    body?: string
    action?: React.ReactNode
    variant?: "empty" | "filtered"
  }
}) => {
  const t = useTranslations("property.payments")
  const tMethod = useTranslations("property.payments.method")
  /* The endonyms come from `pdfOptions` rather than a second spelling here:
     the options popover every other download opens names the languages with
     these exact strings, and one download calling Arabic something else is
     the drift this batch exists to end. */
  const tPdf = useTranslations("pdfOptions")
  const router = useRouter()
  const { setParams } = useSetParam(["after", "before"])
  const [pending, startTransition] = React.useTransition()

  /**
   * Ordering. This list sorts one way — by the date the money arrived — so the
   * header is a direction toggle, and the page's own default (newest first)
   * stays OUT of the URL so the common view has a clean one. The keyset cursor
   * rides on the old order, so `useSetParam` drops it.
   */
  const toggleDate = () => setParams({ dir: dir === "desc" ? "asc" : "" })

  /** UNDO, NOT CONFIRM (§10): the void commits and the toast holds the door. */
  const voidOne = (row: PaymentRow) =>
    startTransition(async () => {
      const result = await voidPayment(row.id)
      if (!result.ok) {
        toast.error(t("voidFailed"))
        return
      }
      router.refresh()
      undoToast({
        message: t("voidedToast"),
        undoLabel: t("undo"),
        onUndo: () =>
          startTransition(async () => {
            const undone = await restoreVoidedPayment(row.id)
            if (undone.ok) {
              toast.success(t("restoredToast"))
              router.refresh()
            } else toast.error(t("voidFailed"))
          }),
      })
    })

  /**
   * FIT THE CARD, NEVER SCROLL IT (founder note 6). The widths live on the
   * header cells — under `table-fixed` the first row sizes the columns, so a
   * width and the `max-*:hidden` that retires its column travel together.
   * Every column but ONE is measured; the TENANT takes the remainder, because
   * a person's name is the cell whose length belongs to the office rather
   * than to the product. The receipt keeps 7.5rem, not 6.5: a receipt number
   * is one token and must never break, and 'MNR-0637' wrapped at its own
   * hyphen in a 6.5rem column, making every row 15px taller than it needed
   * to be. When the card narrows, columns STEP OUT instead of the table
   * panning: the reference first, then the unit, then the method (each whole
   * on the record and the receipt). The receipt, the date, the amount and the
   * tenant never leave.
   */
  const colCount = 8

  return (
    <Table
      label={t("title")}
      className="table-fixed"
      surface="plane"
    >
      <TableHeader>
        <TableRow interactive={false}>
          {/* Column priority: receipt, date and amount lead — the essentials
              every width keeps. */}
          <TableHead className="md:w-[7.5rem]">{t("cols.receipt")}</TableHead>
          <TableHead className="md:w-[8.5rem]" sortDirection={dir} onSort={toggleDate}>
            {t("cols.date")}
          </TableHead>
          <TableHead money className="md:w-32">{t("cols.amount")}</TableHead>
          {/* Below xl the method steps out (the record and the receipt carry it):
              with the rail beside it a 1024px screen leaves this card ~740px,
              and the method was what squeezed the tenant to nothing there. */}
          <TableHead className="max-xl:hidden xl:w-36">{t("cols.method")}</TableHead>
          <TableHead>{t("cols.tenant")}</TableHead>
          <TableHead className="md:w-[8.5rem] max-lg:hidden">{t("cols.unit")}</TableHead>
          <TableHead className="md:w-[6.5rem] max-xl:hidden">{t("cols.reference")}</TableHead>
          <TableActionsHead label={t("rowActions")} />
        </TableRow>
      </TableHeader>

      {rows.length === 0 && empty ? (
        <TableEmpty
          colSpan={colCount}
          title={empty.title}
          body={empty.body}
          action={empty.action}
          variant={empty.variant}
        />
      ) : (
        <TableBody>
          {rows.map((p) => (
            <TableRow key={p.id}>
              <TableCell nowrap>
                <Link
                  href={`/payments/${p.id}`}
                  className="numeric font-medium text-brand-ink hover:underline"
                >
                  {p.receipt_number}
                </Link>
              </TableCell>
              <TableCell numeric nowrap>
                {formatDate(p.received_at, locale)}
              </TableCell>
              <TableCell money>{formatMoney(p.amount_baisa, locale)}</TableCell>
              <TableCell className="max-xl:hidden">
                <PaymentMethodBadge method={p.method} label={tMethod(p.method)} />
              </TableCell>
              <TableCell dir="auto" className="truncate" title={p.tenantName || undefined}>
                {p.tenantName || <span className="text-muted-foreground">–</span>}
              </TableCell>
              {/* The one column allowed to clip: the unit number carries the
                  row, the building repeats down a run of rows, and the filter
                  above states it in full. `title` keeps the whole of it a hover
                  and a screen reader away. */}
              <TableCell
                className="truncate max-lg:hidden"
                title={
                  [p.unit_number, p.buildingName].filter(Boolean).join(" · ") ||
                  undefined
                }
              >
                <span className="numeric font-medium">{p.unit_number || "–"}</span>
                {p.buildingName && (
                  <span dir="auto" className="block truncate text-xs text-muted-foreground">
                    {p.buildingName}
                  </span>
                )}
              </TableCell>
              <TableCell
                numeric
                muted
                className="truncate max-xl:hidden"
                title={p.reference ?? undefined}
              >
                {p.reference || "–"}
              </TableCell>
              <TableActionsCell>
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon-sm"
                      aria-label={t("rowActionsFor", { number: p.receipt_number })}
                      title={t("rowActions")}
                    >
                      <MoreHorizontalIcon aria-hidden />
                    </Button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end">
                    {/* router.push / window.open, not a <Link> child:
                        DropdownMenuItem renders its own label wrapper, so Slot
                        cannot take an anchor here (the menu primitive's note). */}
                    <DropdownMenuItem
                      icon={<SquareArrowOutUpRightIcon aria-hidden />}
                      onSelect={() => router.push(`/payments/${p.id}`)}
                    >
                      {t("open")}
                    </DropdownMenuItem>
                    {/* THE LANGUAGE IS PART OF THE DOWNLOAD (founder: every
                        PDF download must offer Arabic). This row used to fire
                        the receipt route with no ?lang= at all, so it took the
                        route's fallback — the VIEWER's locale — and an office
                        reading in English could never hand an Arabic-reading
                        tenant an Arabic receipt without first opening the
                        payment, which is the two navigations this row action
                        exists to save.

                        Everywhere else that choice is a row in the PDF options
                        popover; a popover cannot open inside a menu, so here it
                        is the menu's own idiom instead — a submenu naming each
                        language in its own script. Same choice, same result,
                        stated the way a menu states things. */}
                    <DropdownMenuSub>
                      <DropdownMenuSubTrigger icon={<DownloadIcon aria-hidden />}>
                        {t("downloadReceipt")}
                      </DropdownMenuSubTrigger>
                      <DropdownMenuSubContent>
                        {locales.map((option) => (
                          <DropdownMenuItem
                            key={option}
                            onSelect={() =>
                              window.open(
                                `/payments/${p.id}/receipt?lang=${option}`,
                                "_blank",
                                "noopener,noreferrer"
                              )
                            }
                          >
                            {/* An endonym names its language in its own script,
                                so "العربية" is findable by a reader who reads no
                                English. dir isolates it from the Latin row above;
                                lang gets it announced in Arabic. */}
                            <span lang={option} dir={option === "ar" ? "rtl" : "ltr"}>
                              {tPdf(option === "ar" ? "arabic" : "english")}
                            </span>
                          </DropdownMenuItem>
                        ))}
                      </DropdownMenuSubContent>
                    </DropdownMenuSub>
                    {canVoid && (
                      <>
                        <DropdownMenuSeparator />
                        <DropdownMenuItem
                          variant="destructive"
                          icon={<BanIcon aria-hidden />}
                          disabled={pending}
                          onSelect={() => voidOne(p)}
                        >
                          {t("void")}
                        </DropdownMenuItem>
                      </>
                    )}
                  </DropdownMenuContent>
                </DropdownMenu>
              </TableActionsCell>
            </TableRow>
          ))}
        </TableBody>
      )}
    </Table>
  )
}

/**
 * The card view of the same rows (§12): every field it shows is a column the
 * table above already renders from the same query — nothing wider. The row menu
 * stays a table affordance; a card is a link to the record that holds it.
 */
export const PaymentsCards = ({
  rows,
  locale,
}: {
  rows: PaymentRow[]
  locale: Locale
}) => {
  const t = useTranslations("property.payments")
  const tMethod = useTranslations("property.payments.method")

  return (
    <CardGrid surface="plane" label={t("title")}>
      {rows.map((p) => (
        <ListCard
          key={p.id}
          href={`/payments/${p.id}`}
          title={p.receipt_number}
          titleClassName="numeric"
          badges={<PaymentMethodBadge method={p.method} label={tMethod(p.method)} />}
        >
          <CardField label={t("cols.date")} className="numeric">
            {formatDate(p.received_at, locale)}
          </CardField>
          <CardField label={t("cols.amount")} className="numeric font-medium">
            {formatMoney(p.amount_baisa, locale)}
          </CardField>
          <CardField label={t("cols.tenant")}>{p.tenantName || "–"}</CardField>
          <CardField label={t("cols.unit")}>
            <span className="numeric font-medium">{p.unit_number || "–"}</span>
            {p.buildingName && (
              <span className="text-muted-foreground"> · {p.buildingName}</span>
            )}
          </CardField>
          <CardField label={t("cols.reference")} className="numeric text-muted-foreground">
            {p.reference || "–"}
          </CardField>
        </ListCard>
      ))}
    </CardGrid>
  )
}
