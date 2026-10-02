"use client"

import * as React from "react"
import Image from "next/image"
import Link from "next/link"
import { useTranslations } from "next-intl"
import { CalendarClockIcon, ClockAlertIcon } from "lucide-react"

import type { Locale } from "@/i18n/config"
import { Badge } from "@/components/ui/badge"
import { CardGrid, CardField, ListCard } from "@/components/shared/card-grid"
import { useSetParam } from "@/components/shared/use-set-param"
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
  TableSelectCell,
  TableSelectHead,

} from "@/components/ui/table"
import { formatDate, formatMoney } from "@/lib/format"
import { THUMB_RENDER_HEIGHT, THUMB_RENDER_WIDTH } from "@/lib/storage/limits"
import { cn } from "@/lib/utils"

import { ChequeStatusBadge } from "@/components/property/contracts/status-badges"
import { chequeSignal, type ChequeSignal } from "../status"
import { ChequeRowActions } from "./row-actions"
import { useChequeSelection, type SelectableCheque } from "./selection-context"

export type ChequeRow = {
  id: string
  cheque_number: string
  bank_name: string | null
  amount_baisa: number
  due_date: string
  status: string
  /** A short-lived signed URL for this cheque's thumbnail, or null (§8.2, §15). */
  thumbUrl: string | null
  contract_id: string
  contract_number: string
  unit_number: string
  buildingName: string
  tenantName: string
}

/**
 * THE CHEQUE REGISTER, on the shape /units set: the Table primitive and nothing
 * hand-built — the Dune header band closed by the ledger edge, hairline rows at
 * 12px vertical padding, a real <colgroup> so a column does not re-flow when one
 * tenant has a long name, money to the inline end with tabular figures, the
 * status in a fixed-width column as a chip carrying an icon AND a word, and the
 * selection column at the app's standard 44px with the real Checkbox primitive
 * rather than the bare `<input type="checkbox">` this table used to paint with
 * an accent-color.
 *
 * ── the derived signal, and how it stopped costing 20px a row ────────────────
 * The due-date cell carries what the raw status cannot: an OPEN cheque past due
 * is money the office has not collected, and one due within a day or the week is
 * the 7-day alert (§8.2). That used to be a second badge sitting beside the date
 * — two pills in one row, in a table that also has a status column — which took
 * the due column to 11rem and left the tenant 124px on a 1366px laptop.
 *
 * It is now the DATE ITSELF, in the signal's ink, with the signal's own glyph in
 * front of it: the same two icons the calendar marks its days with, so the two
 * surfaces say the same thing the same way. The word survives for everyone —
 * `title` for the pointer, an sr-only span for a screen reader — so the state
 * never rides on hue alone (§8.4.1), and the calm case stays calm: a cheque that
 * is simply not due yet prints a plain date with no glyph and no colour at all.
 *
 * ── why it is a client component ─────────────────────────────────────────────
 * The row checkboxes, the select-all and the row menu are state. The data still
 * arrives fetched, filtered, sorted and paged from the SERVER (§13); nothing
 * here queries anything, and the one sort header only rewrites the query string.
 */

/** Only problems get colour (§8.4.1): three signals mark, the rest stay quiet. */
const MARK: Partial<
  Record<ChequeSignal, { tone: string; key: string; Icon: typeof ClockAlertIcon }>
> = {
  overdue: { tone: "text-overdue", key: "overdue", Icon: ClockAlertIcon },
  dueTomorrow: { tone: "text-overdue", key: "tomorrow", Icon: CalendarClockIcon },
  dueSoon: { tone: "text-pending", key: "week", Icon: CalendarClockIcon },
}

/**
 * The card thumbnail's rendered height. The stored thumb is 96×60; a card has
 * the room for it, and the intrinsic dimensions still go to next/image, so
 * nothing is upscaled and the box is reserved before the bytes land (§13, no
 * layout shift).
 */
const CARD_THUMB_HEIGHT = 40


export const ChequesTable = ({
  rows,
  locale,
  dir = "asc",
  sortable = false,
  canAct = false,
  empty,
}: {
  rows: ChequeRow[]
  locale: Locale
  dir?: "asc" | "desc"
  /** The due header sorts. Off for a table whose page does not read `dir`. */
  sortable?: boolean
  /** A writable org: the row menu's status transitions. */
  canAct?: boolean
  /** Rendered inside the table's own body, so the head and the widths survive. */
  empty?: {
    title: string
    body?: string
    action?: React.ReactNode
    variant?: "empty" | "filtered"
  }
}) => {
  const t = useTranslations("property.cheques")
  const { isSelected, toggle, toggleAll } = useChequeSelection()
  const { setParams } = useSetParam(["after", "before"])

  const selectable: SelectableCheque[] = rows.map((r) => ({
    id: r.id,
    status: r.status,
    amountBaisa: r.amount_baisa,
  }))
  const pageIds = rows.map((r) => r.id)
  const selectedOnPage = pageIds.filter((id) => isSelected(id))
  const allSelectedOnPage =
    pageIds.length > 0 && selectedOnPage.length === pageIds.length

  /* The register orders by due_date and by nothing else — that is the keyset the
     server pages on — so the due header is a DIRECTION toggle, not a column
     picker. The default direction stays out of the URL so the common view has a
     clean one, and the cursor rides on the old order, so `useSetParam` drops it. */
  const flipDir = () => setParams({ dir: dir === "asc" ? "desc" : "" })

  /**
   * DELIBERATE WIDTHS, and `table-fixed` so they are honoured rather than
   * treated as suggestions.
   *
   * The numbers are MEASURED, not guessed, against this office's own longest
   * values in ARABIC, which is the wider script of the two: 143px for a due date
   * with its signal glyph, 139px for the largest amount, 187px for the longest
   * bank name, 192px for the longest tenant name. Every column but ONE is
   * measured; the tenant takes the remainder (188px at 1366), because a person's
   * name is the cell whose length belongs to the office rather than to the
   * product — while the unit, the building and the bank clip with a `title`,
   * because a wrap costs every row 15px of height and this is the screen the
   * office lives on.
   *
   * THE BANK IS THE ONE COLUMN SIZED NOT TO CLIP AT ALL, and that is a bidi
   * decision rather than a taste one. Every bank in this country is written in
   * Latin script, so on an ARABIC page it is an LTR run inside an RTL cell:
   * `text-overflow` trims at the line's end, which in RTL is the LEFT, and
   * "National Bank of Oman" clipped to "…al Bank of Oman" — the half a reader
   * needs to tell it from "Bank Nizwa" is the half that disappeared. Widening it
   * past the longest name is the only fix that does not either left-align one
   * column in an otherwise start-aligned table or wrap every row that carries a
   * long bank.
   *
   * THE THUMBNAIL COLUMN IS NOT HERE, and that is the deliberate part. Nine
   * columns already wanted 1136px of a 1060px content column; the cheque image
   * was 72px of it, spent on a box that is empty for every cheque nobody has
   * photographed yet — a column of identical grey placeholders down a register
   * whose whole design rule is that a calm row carries nothing. It keeps its
   * place on the CARD, which has the room, and on the cheque's own page, which is
   * where the full image was always loaded (§8.2). Say the word and it comes
   * back: it costs the tenant column 72px.
   *
   * ── BELOW 1280px THE COLUMNS STEP OUT (founder, 2026-10-02: text spilling
   * out of boxes on laptops and iPads) ─────────────────────────────────────
   * Those widths add up to ~850px before the tenant gets a pixel, so on a
   * 1024–1180px screen the tenant column collapsed to nothing and on an iPad in
   * portrait the bank was cut off at the card's edge. So the widths now sit on
   * the headers, per breakpoint, and the low-priority columns step out instead
   * of squeezing: below xl the bank goes (the cheque's own page has it) and the
   * unit rides under the tenant's name; below lg the tenant column goes too and
   * the name rides under the cheque number, which becomes the flexible column.
   * Nothing is lost — every value is still on the row — and nothing clips.
   */
  const colCount = 8 + (canAct ? 1 : 0)

  return (
    <Table label={t("title")} className="table-fixed" surface="plane">
      <TableHeader>
        <TableRow interactive={false}>
          <TableSelectHead
            label={t("selection.selectAll")}
            checked={
              allSelectedOnPage
                ? true
                : selectedOnPage.length > 0
                  ? "indeterminate"
                  : false
            }
            onCheckedChange={() => toggleAll(selectable)}
          />
          <TableHead className="lg:w-24">{t("cols.number")}</TableHead>
          <TableHead
            className="md:w-36"
            sortDirection={sortable ? dir : undefined}
            onSort={sortable ? flipDir : undefined}
          >
            {t("cols.due")}
          </TableHead>
          <TableHead money className="md:w-[8.75rem]">
            {t("cols.amount")}
          </TableHead>
          <TableHead className="md:w-28">{t("cols.status")}</TableHead>
          <TableHead className="max-lg:hidden">{t("cols.tenant")}</TableHead>
          <TableHead className="max-xl:hidden xl:w-20">{t("cols.unit")}</TableHead>
          <TableHead className="max-xl:hidden xl:w-[11.75rem]">{t("cols.bank")}</TableHead>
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
            const selected = isSelected(c.id)
            const mark = MARK[chequeSignal(c.status, c.due_date)]
            const signalWord = mark ? t(`due.${mark.key}`) : undefined
            return (
              <TableRow key={c.id} selected={selected}>
                <TableSelectCell
                  label={t("selection.selectOne", { number: c.cheque_number })}
                  checked={selected}
                  onCheckedChange={() =>
                    toggle({
                      id: c.id,
                      status: c.status,
                      amountBaisa: c.amount_baisa,
                    })
                  }
                />
                <TableCell className="min-w-0">
                  <Link
                    href={"/cheques/" + c.id}
                    className="numeric block truncate font-medium text-brand-ink hover:underline"
                  >
                    {c.cheque_number}
                  </Link>
                  {/* below lg the tenant column steps out; the name rides here */}
                  <span
                    className="block truncate text-xs text-muted-foreground lg:hidden"
                    title={c.tenantName || undefined}
                  >
                    {c.tenantName || "–"}
                    {c.unit_number ? ` · ${c.unit_number}` : ""}
                  </span>
                </TableCell>
                <TableCell numeric nowrap title={signalWord}>
                  <span
                    className={cn("inline-flex items-center gap-1.5", mark?.tone)}
                  >
                    {mark && <mark.Icon className="size-3.5 shrink-0" aria-hidden />}
                    {formatDate(c.due_date, locale)}
                    {signalWord && <span className="sr-only">{signalWord}</span>}
                  </span>
                </TableCell>
                <TableCell money>{formatMoney(c.amount_baisa, locale)}</TableCell>
                <TableCell>
                  <ChequeStatusBadge status={c.status} label={t(`status.${c.status}`)} />
                </TableCell>
                <TableCell className="min-w-0 max-lg:hidden" title={c.tenantName || undefined}>
                  <span className="block truncate">
                    {c.tenantName || <span className="text-muted-foreground">–</span>}
                  </span>
                  {/* below xl the unit column steps out; it rides here */}
                  {c.unit_number && (
                    <span className="block truncate text-xs text-muted-foreground xl:hidden">
                      {c.unit_number}
                      {c.buildingName ? ` · ${c.buildingName}` : ""}
                    </span>
                  )}
                </TableCell>
                {/* THE UNIT NUMBER ALONE. The building was here, and at any
                    width this table can afford it clipped to "301 · Q…", which
                    tells a reader nothing they did not already have. It is the
                    last column anybody scans in a register — the building FILTER
                    above states it in full, and the card carries it — so it went
                    to the cell's title, where it costs nothing and is a hover and
                    a screen reader away. */}
                <TableCell
                  numeric
                  className="max-xl:hidden"
                  title={
                    c.buildingName
                      ? (c.unit_number || "–") + " · " + c.buildingName
                      : undefined
                  }
                >
                  <span className="font-medium">{c.unit_number || "–"}</span>
                </TableCell>
                <TableCell muted className="truncate max-xl:hidden" title={c.bank_name || undefined}>
                  {c.bank_name || "–"}
                </TableCell>
                {canAct && (
                  <TableActionsCell>
                    <ChequeRowActions
                      id={c.id}
                      number={c.cheque_number}
                      status={c.status}
                    />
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
 * The card view of the same rows (§12): every field is a column the table above
 * already renders from the same manager-only query — plus the two things a card
 * has the room for that a 1366px table row does not. The due-date signal comes
 * back as a full badge with its word, and the CHEQUE IMAGE gets its thumbnail,
 * which is why the table could give its 72px to the tenant column: this is where
 * "have we photographed this one" is answered at a glance.
 *
 * Bulk selection and the row menu stay table affordances.
 */
export const ChequesCards = ({
  rows,
  locale,
}: {
  rows: ChequeRow[]
  locale: Locale
}) => {
  const t = useTranslations("property.cheques")

  return (
    <CardGrid surface="plane" label={t("title")}>
      {rows.map((c) => {
        const mark = MARK[chequeSignal(c.status, c.due_date)]
        return (
          <ListCard
            key={c.id}
            href={"/cheques/" + c.id}
            title={c.cheque_number}
            titleClassName="numeric"
            badges={
              <>
                {mark && (
                  <Badge variant={mark.tone === "text-pending" ? "pending" : "overdue"}>
                    <mark.Icon aria-hidden />
                    {t(`due.${mark.key}`)}
                  </Badge>
                )}
                <ChequeStatusBadge status={c.status} label={t(`status.${c.status}`)} />
              </>
            }
          >
            <CardField label={t("cols.due")} className="numeric">
              {formatDate(c.due_date, locale)}
            </CardField>
            <CardField label={t("cols.amount")} className="numeric font-medium">
              {formatMoney(c.amount_baisa, locale)}
            </CardField>
            <CardField label={t("cols.tenant")}>{c.tenantName || "–"}</CardField>
            <CardField label={t("cols.unit")}>
              <span className="numeric font-medium">{c.unit_number || "–"}</span>
              {c.buildingName && (
                <span className="text-muted-foreground"> · {c.buildingName}</span>
              )}
            </CardField>
            <CardField label={t("cols.bank")} className="text-muted-foreground">
              {c.bank_name || "–"}
            </CardField>
            {/* The image, when there is one. No placeholder for the cheques
                nobody has photographed yet: an empty grey box on every card is
                the noise this design exists to remove. The src is a short-lived
                signed URL, never a public one (§15). */}
            {c.thumbUrl && (
              <CardField label={t("cols.image")}>
                <Image
                  src={c.thumbUrl}
                  alt={t("image.thumbAlt", { number: c.cheque_number })}
                  width={THUMB_RENDER_WIDTH}
                  height={THUMB_RENDER_HEIGHT}
                  unoptimized
                  className="ms-auto rounded-sm border border-border object-cover"
                  style={{ blockSize: CARD_THUMB_HEIGHT, inlineSize: "auto" }}
                />
              </CardField>
            )}
          </ListCard>
        )
      })}
    </CardGrid>
  )
}
