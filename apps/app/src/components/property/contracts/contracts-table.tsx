"use client"

import * as React from "react"
import Link from "next/link"
import { useRouter } from "next/navigation"
import { useTranslations } from "next-intl"
import {
  MoreHorizontalIcon,
  RefreshCwIcon,
  SquareArrowOutUpRightIcon,
  Trash2Icon,
  XCircleIcon,
} from "lucide-react"
import { toast } from "sonner"

import type { Locale } from "@/i18n/config"
import { formatDate, formatMoney } from "@/lib/format"
import { isShortTermFrequency } from "@/lib/contracts"
import { undoToast } from "@/lib/undo-toast"
import { CardGrid, CardField, ListCard } from "@/components/shared/card-grid"
import { useSetParam } from "@/components/shared/use-set-param"
import { Button } from "@/components/ui/button"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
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

import { restoreContract, softDeleteContract } from "./actions"
import { ContractStatusBadge } from "./status-badges"
import type { ContractStatus, PaymentFrequency } from "./schema"

export type ContractTableRow = {
  id: string
  contract_number: string
  unit_number: string
  buildingName: string
  tenantName: string
  start_date: string
  end_date: string
  rent_baisa: number
  balance_baisa: number
  payment_frequency: PaymentFrequency
  status: ContractStatus
}

/**
 * THE CONTRACTS TABLE, on the shape /units set: the Table primitive and nothing
 * hand-built — the Dune header band closed by the ledger edge, hairline rows at
 * 12px vertical padding, a real <colgroup> so a column does not re-flow when one
 * tenant has a long name, money to the inline end with tabular figures, and the
 * status in a fixed-width column as a chip carrying an icon AND a word, never
 * hue alone.
 *
 * ── what is coloured, and what is not ────────────────────────────────────────
 * Only problems. A healthy contract's row is entirely colourless: the status
 * chip is the one mark, and `active` wears the calm cleared tone while only
 * `expiring`, `expired` and `terminated` take a warm one (status-badges.tsx
 * decides that, and it is unchanged). The BALANCE column keeps the rule this
 * list already had — a zero balance, which is almost every row, prints as a
 * dimmed dash so the one balance that matters stands alone — and now states an
 * outstanding figure in the overdue ink, because unpaid rent is the only number
 * on this page a person has to act on.
 *
 * ── why it is a client component now ─────────────────────────────────────────
 * The row-actions menu and the delete-with-undo are state. The DATA is still
 * fetched, filtered, sorted and paged on the SERVER and arrives as plain rows;
 * nothing here queries anything, and the one sort header only rewrites the query
 * string for the server to answer.
 *
 * ── no selection column ──────────────────────────────────────────────────────
 * Deliberate. This page has no bulk action to offer, and a checkbox column that
 * leads nowhere is a promise the list cannot keep. The cheques register, which
 * does have one, carries it.
 */

export const ContractsTable = ({
  rows,
  locale,
  showFinancial,
  canWrite = false,
  canManage = false,
  dir = "asc",
  sortable = false,
  empty,
}: {
  rows: ContractTableRow[]
  locale: Locale
  /** §2: rent and balance are financial columns, managers and owners only. */
  showFinancial: boolean
  /** Staff on a writable org. */
  canWrite?: boolean
  /** Manager and up: renew, terminate, delete. */
  canManage?: boolean
  dir?: "asc" | "desc"
  /** The term header sorts. Off for a table whose page does not read `dir`. */
  sortable?: boolean
  /** Rendered inside the table's own body, so the head and the widths survive. */
  empty?: {
    title: string
    body?: string
    action?: React.ReactNode
    variant?: "empty" | "filtered"
  }
}) => {
  const t = useTranslations("property.contracts")
  const tp = useTranslations("property.contractStatus")
  const router = useRouter()
  const { setParams } = useSetParam(["after", "before"])
  const [pending, startTransition] = React.useTransition()

  const canAct = canWrite && canManage

  /* The list orders by end_date and by nothing else — that is the keyset the
     server pages on — so the term header is a DIRECTION toggle, not a column
     picker. The default direction stays out of the URL so the common view has a
     clean one, and the cursor rides on the old order, so `useSetParam` drops it. */
  const flipDir = () => setParams({ dir: dir === "asc" ? "desc" : "" })

  /** UNDO, NOT CONFIRM: the delete commits and the toast holds the door open. */
  const removeContract = (id: string) =>
    startTransition(async () => {
      const result = await softDeleteContract(id)
      if (!result.ok) {
        toast.error(t("deleteFailed"))
        return
      }
      router.refresh()
      undoToast({
        message: t("deletedToast"),
        undoLabel: t("undo"),
        onUndo: () =>
          startTransition(async () => {
            const undone = await restoreContract(id)
            if (undone.ok) {
              toast.success(t("restoredToast"))
              router.refresh()
            } else toast.error(t("deleteFailed"))
          }),
      })
    })

  /**
   * FIT THE CARD, NEVER SCROLL IT (founder note 6). The widths live on the
   * header cells — under `table-fixed` the first row is what sizes the
   * columns, so a width and the `max-*:hidden` that retires its column travel
   * together. The numbers are still the MEASURED ones, taken against this
   * office's own longest values in ARABIC, the wider script of the two:
   * 8.25rem for a contract number, 8rem for a rent, 8rem for a date. The
   * tenant takes the remainder, because a person's name is the cell whose
   * length belongs to the office rather than to the product.
   *
   * When the card narrows, columns STEP OUT instead of the table panning: the
   * unit first (the building filter states it, the record holds it), then the
   * rent — the BALANCE is the figure a person acts on, so of the two money
   * columns it is the one that never leaves, with the number, the status and
   * the end date this list is ordered by.
   *
   * THE STEPS ARE SET BY THE CARD'S REAL WIDTH, NOT THE SCREEN'S (founder,
   * 2026-10-02: text spilling on laptops and iPads). With the rail beside it,
   * a 1024–1279px screen leaves this card ~740–980px, and the full set of
   * measured columns came to ~860px before the tenant got a pixel, so the
   * tenant collapsed there. So: below xl the rent and the unit step out (the
   * unit rides under the tenant's name), and below lg — an iPad in portrait,
   * no rail — the number steps out too and rides under the name as the row's
   * link. Every value stays on the row; nothing clips.
   */
  const colCount = 5 + (showFinancial ? 2 : 0) + (canAct ? 1 : 0)

  return (
    <Table
      label={t("title")}
      className="table-fixed"
      surface="plane"
    >
      <TableHeader>
        <TableRow interactive={false}>
          <TableHead className="max-lg:hidden lg:w-[8.25rem]">{t("cols.number")}</TableHead>
          <TableHead className="max-xl:hidden xl:w-[10.5rem]">{t("cols.unit")}</TableHead>
          <TableHead>{t("cols.tenant")}</TableHead>
          <TableHead className="md:w-[7.5rem]">{t("cols.status")}</TableHead>
          {/* THE END DATE, not the whole term, and that is the deliberate part
              of "deliberate column widths". Two Arabic dates and a separator
              measure 238px — 23% of the whole table — to state a start date
              nobody scans, and they left the tenant 124px and the row
              overflowing. This list is ORDERED by the end date, the office reads
              it to answer "what runs out next", and it is the only half of the
              term anybody acts on. The full term is one hover away in the cell's
              title, and it keeps its place in full on the card and the record.
              PAYS went the same way, for the same reason. */}
          <TableHead
            className="md:w-[8.5rem]"
            sortDirection={sortable ? dir : undefined}
            onSort={sortable ? flipDir : undefined}
          >
            {t("cols.end")}
          </TableHead>
          {showFinancial && (
            <TableHead money className="md:w-32 max-xl:hidden">
              {t("cols.rent")}
            </TableHead>
          )}
          {showFinancial && <TableHead money className="md:w-32">{t("cols.balance")}</TableHead>}
          {canAct && <TableActionsHead label={t("rowActions")} />}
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
          {rows.map((c) => {
            const isLive = c.status === "active" || c.status === "expiring"
            const owed = Number(c.balance_baisa) !== 0
            return (
              <TableRow key={c.id}>
                <TableCell className="max-lg:hidden">
                  <Link
                    href={"/contracts/" + c.id}
                    className="numeric block truncate font-medium text-brand-ink hover:underline"
                  >
                    {c.contract_number}
                  </Link>
                </TableCell>
                {/* The one cell allowed to clip. The building repeats down a run
                    of rows and the filter above states it in full, so an
                    ellipsis costs nothing here — while a second line would cost
                    every row of that building 15px of height. `title` keeps the
                    whole name a hover and a screen reader away. */}
                <TableCell
                  className="truncate max-xl:hidden"
                  title={
                    c.buildingName ? c.unit_number + " · " + c.buildingName : undefined
                  }
                >
                  <span className="numeric font-medium">{c.unit_number}</span>
                  {c.buildingName && (
                    <span className="text-muted-foreground">
                      {" · "}
                      {c.buildingName}
                    </span>
                  )}
                </TableCell>
                <TableCell className="min-w-0" title={c.tenantName || undefined}>
                  <span className="block truncate">
                    {c.tenantName || <span className="text-muted-foreground">–</span>}
                  </span>
                  {/* What the hidden columns held, under the name: below lg the
                      number (as the row's link) and the unit; from lg to xl the
                      unit alone. */}
                  <span className="block truncate text-xs text-muted-foreground xl:hidden">
                    <Link
                      href={"/contracts/" + c.id}
                      className="numeric font-medium text-brand-ink hover:underline lg:hidden"
                    >
                      {c.contract_number}
                    </Link>
                    <span className="lg:hidden">{c.unit_number ? " · " : ""}</span>
                    {c.unit_number && <span className="numeric">{c.unit_number}</span>}
                    {c.buildingName ? ` · ${c.buildingName}` : ""}
                  </span>
                </TableCell>
                <TableCell>
                  <ContractStatusBadge status={c.status} label={tp(c.status)} />
                </TableCell>
                {/* `title` carries the whole term, so the start date is a hover
                    and a screen reader away rather than gone. */}
                <TableCell
                  numeric
                  nowrap
                  title={
                    formatDate(c.start_date, locale) +
                    " – " +
                    formatDate(c.end_date, locale)
                  }
                >
                  {formatDate(c.end_date, locale)}
                </TableCell>
                {showFinancial && (
                  <TableCell money className="max-xl:hidden">
                    {formatMoney(c.rent_baisa, locale)}
                  </TableCell>
                )}
                {showFinancial && (
                  <TableCell money>
                    {owed ? (
                      <span className="font-medium text-overdue">
                        {formatMoney(c.balance_baisa, locale)}
                      </span>
                    ) : (
                      <span className="text-muted-foreground">–</span>
                    )}
                  </TableCell>
                )}
                {canAct && (
                  <TableActionsCell>
                    <DropdownMenu>
                      <DropdownMenuTrigger asChild>
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon-sm"
                          aria-label={t("rowActionsFor", {
                            number: c.contract_number,
                          })}
                          title={t("rowActions")}
                        >
                          <MoreHorizontalIcon aria-hidden />
                        </Button>
                      </DropdownMenuTrigger>
                      <DropdownMenuContent align="end">
                        {/* router.push, not a <Link> child: DropdownMenuItem
                            renders its own label wrapper, so Slot cannot take
                            an anchor here (the menu primitive's own note). */}
                        <DropdownMenuItem
                          icon={<SquareArrowOutUpRightIcon aria-hidden />}
                          onSelect={() => router.push("/contracts/" + c.id)}
                        >
                          {t("open")}
                        </DropdownMenuItem>
                        {/* The same gates the record page applies, so the menu
                            can never offer a route that redirects straight back:
                            renewal is a recurring-lease idea, and a short stay is
                            booked, stayed and settled instead. */}
                        {isLive && !isShortTermFrequency(c.payment_frequency) && (
                          <DropdownMenuItem
                            icon={<RefreshCwIcon aria-hidden />}
                            onSelect={() => router.push("/contracts/" + c.id + "/renew")}
                          >
                            {t("renew")}
                          </DropdownMenuItem>
                        )}
                        {isLive && (
                          <DropdownMenuItem
                            icon={<XCircleIcon aria-hidden />}
                            onSelect={() =>
                              router.push("/contracts/" + c.id + "/terminate")
                            }
                          >
                            {t("terminate")}
                          </DropdownMenuItem>
                        )}
                        <DropdownMenuSeparator />
                        <DropdownMenuItem
                          variant="destructive"
                          icon={<Trash2Icon aria-hidden />}
                          disabled={pending}
                          onSelect={() => removeContract(c.id)}
                        >
                          {t("delete")}
                        </DropdownMenuItem>
                      </DropdownMenuContent>
                    </DropdownMenu>
                  </TableActionsCell>
                )}
              </TableRow>
            )
          })}
        </TableBody>
      )}
    </Table>
  )
}

/**
 * The card view of the same rows: every field it shows is a column the table
 * above already renders from the same query — nothing wider. The rent and
 * balance fields carry the SAME manager/owner gate as the table's columns (§2),
 * so a staff session gets cards without a single financial figure, exactly as
 * its table. The row menu stays a table affordance.
 */
export const ContractsCards = ({
  rows,
  locale,
  showFinancial,
}: {
  rows: ContractTableRow[]
  locale: Locale
  showFinancial: boolean
}) => {
  const t = useTranslations("property.contracts")
  const tp = useTranslations("property.contractStatus")
  const tFreq = useTranslations("property.paymentFrequency")

  return (
    <CardGrid surface="plane" label={t("title")}>
      {rows.map((c) => (
        <ListCard
          key={c.id}
          href={"/contracts/" + c.id}
          title={c.contract_number}
          titleClassName="numeric"
          badges={<ContractStatusBadge status={c.status} label={tp(c.status)} />}
        >
          <CardField label={t("cols.unit")}>
            <span className="numeric font-medium">{c.unit_number}</span>
            {c.buildingName && (
              <span className="text-muted-foreground"> · {c.buildingName}</span>
            )}
          </CardField>
          <CardField label={t("cols.tenant")}>{c.tenantName || "–"}</CardField>
          <CardField label={t("cols.term")} className="numeric text-muted-foreground">
            {formatDate(c.start_date, locale)}
            <span aria-hidden> – </span>
            <span className="text-foreground">{formatDate(c.end_date, locale)}</span>
          </CardField>
          <CardField label={t("cols.frequency")}>{tFreq(c.payment_frequency)}</CardField>
          {showFinancial && (
            <CardField label={t("cols.rent")} className="numeric">
              {formatMoney(c.rent_baisa, locale)}
            </CardField>
          )}
          {showFinancial && (
            <CardField label={t("cols.balance")} className="numeric">
              {/* Same zero-as-dash rule as the table column. */}
              {Number(c.balance_baisa) === 0 ? (
                <span className="text-muted-foreground">–</span>
              ) : (
                <span className="font-medium text-overdue">
                  {formatMoney(c.balance_baisa, locale)}
                </span>
              )}
            </CardField>
          )}
        </ListCard>
      ))}
    </CardGrid>
  )
}
