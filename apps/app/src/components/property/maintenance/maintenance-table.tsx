"use client"

import * as React from "react"
import Link from "next/link"
import { useRouter } from "next/navigation"
import { useTranslations } from "next-intl"
import {
  MoreHorizontalIcon,
  SquareArrowOutUpRightIcon,
  Trash2Icon,
} from "lucide-react"
import { toast } from "sonner"

import type { Locale } from "@/i18n/config"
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
import { formatDate, formatMoney } from "@/lib/format"
import { undoToast } from "@/lib/undo-toast"

import { restoreMaintenance, softDeleteMaintenance } from "./actions"
import { MaintenancePriorityBadge } from "./priority-badge"
import { MaintenanceStatusBadge } from "./status-badge"
import type { MaintenancePriority, MaintenanceStatus } from "./schema"

export type MaintenanceTableRow = {
  id: string
  title: string
  unitNumber: string | null
  buildingName: string | null
  tenantName: string | null
  priority: MaintenancePriority
  status: MaintenanceStatus
  vendorName: string | null
  costBaisa: number
  createdAt: string
}

/**
 * THE MAINTENANCE TABLE, rebuilt on the units pattern (the stage 5 template).
 *
 * The Table primitive, nothing hand-built: the Dune header band closed by the
 * ledger edge, hairline rows at 12px vertical padding, a real <colgroup> so a
 * column does not re-flow when one tenant has a long name, and the cost to the
 * inline end with tabular figures.
 *
 * ── this is the one list where colour earns its place ────────────────────────
 * PRIORITY and STATUS sit side by side in two fixed-width columns, immediately
 * after what and where, because those two facts are the whole reason an office
 * opens this page. They are the shipped domain badges, so a request reads the
 * same here, on its record page and in the unit's own maintenance section — one
 * status, one picture. Each carries an ICON AND A WORD, never hue alone
 * (§8.4.1), and the restraint is built into the badges themselves: only URGENT
 * takes the warm attention tone, low and normal stay in the neutral greys, and a
 * closed request settles into a plain outline. On this office's 24 requests that
 * is 4 rows carrying the attention tone, not 24.
 *
 * Rows are pre-joined by the caller — unit, building, tenant and the internal
 * vendor/cost merged in — so this renders without a query of its own and never
 * an N+1 (§13). The cost comes from a view the base grant withholds, so a staff
 * session simply reads "–" in that cell; RLS decides that upstream and nothing
 * here needs to know.
 *
 * ── one fact is on the card and not in the table ─────────────────────────────
 * See the note on the header row: the VENDOR column was the ninth, and nine
 * columns do not fit the 1060px this list gets at 1366 without clipping the
 * request title itself. It is on the card view and on the record.
 *
 * ── why it is a client component ─────────────────────────────────────────────
 * The row menu, the delete-with-undo and the sort header are all state or
 * handlers. The DATA is still fetched, filtered, sorted and paged on the SERVER
 * (§13) and arrives as plain rows.
 */

export const MaintenanceTable = ({
  rows,
  locale,
  dir = "desc",
  canDelete = false,
  empty,
}: {
  rows: MaintenanceTableRow[]
  locale: Locale
  /** The server's current order on `created_at`. */
  dir?: "asc" | "desc"
  /** Manager on a writable org: the row menu's Delete. */
  canDelete?: boolean
  /** Rendered inside the table's own body, so the head and the widths survive. */
  empty?: {
    title: string
    body?: string
    action?: React.ReactNode
    variant?: "empty" | "filtered"
  }
}) => {
  const t = useTranslations("property.maintenance")
  const router = useRouter()
  const { setParams } = useSetParam(["after", "before"])
  const [pending, startTransition] = React.useTransition()

  /**
   * Ordering. This list sorts one way — by when the request was raised — so the
   * header is a direction toggle, and the page's own default (newest first)
   * stays OUT of the URL so the common view has a clean one. The keyset cursor
   * rides on the old order, so `useSetParam` drops it.
   */
  const toggleCreated = () => setParams({ dir: dir === "desc" ? "asc" : "" })

  /** UNDO, NOT CONFIRM (§10): the delete commits and the toast holds the door. */
  const removeOne = (row: MaintenanceTableRow) =>
    startTransition(async () => {
      const result = await softDeleteMaintenance(row.id)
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
            const undone = await restoreMaintenance(row.id)
            if (undone.ok) {
              toast.success(t("restoredToast"))
              router.refresh()
            } else toast.error(t("deleteFailed"))
          }),
      })
    })

  /**
   * FIT THE CARD, NEVER SCROLL IT (founder note 6). The widths live on the
   * header cells — under `table-fixed` the first row sizes the columns, so a
   * width and the `max-*:hidden` that retires its column travel together.
   * Every column but ONE is measured; the REQUEST takes the remainder,
   * because what a person typed about their fault is the cell whose length
   * belongs to the office rather than to the product. When the card narrows,
   * columns STEP OUT instead of the table panning: the tenant first, then the
   * unit (both whole on the card view and the record). What, how urgent and
   * where in the process — the reason this page is opened — never leave.
   */
  const colCount = 7 + (canDelete ? 1 : 0)

  return (
    <Table
      label={t("title")}
      className="table-fixed"
      surface="plane"
    >
      <TableHeader>
        <TableRow interactive={false}>
          {/* Column priority: what, where, how urgent, where in the process. */}
          <TableHead>{t("columns.title")}</TableHead>
          <TableHead className="max-lg:hidden lg:w-[7.5rem]">{t("columns.unit")}</TableHead>
          <TableHead className="md:w-[7rem]">{t("columns.priority")}</TableHead>
          <TableHead className="md:w-32">{t("columns.status")}</TableHead>
          <TableHead className="max-xl:hidden xl:w-36">{t("columns.tenant")}</TableHead>
          {/* The VENDOR column is not here, and that is the deliberate part of
              "deliberate column widths": nine columns ask for more than the
              1060px this list gets at 1366, and the one they were taking it from
              was the REQUEST — the row's own identity, clipped to "Damp patch on
              bedroo…" on every request the office actually reads. Who is doing
              the work is a handling detail: it keeps its place on the card and
              on the record, beside the phone number you would call. */}
          {/* Below xl the tenant and the cost step out (both on the request
              itself): with the rail beside it a 1024px screen leaves this
              card ~740px, and the full set squeezed the title to nothing. */}
          <TableHead money className="max-xl:hidden xl:w-[7rem]">{t("columns.cost")}</TableHead>
          <TableHead
            numeric
            align="end"
            className="md:w-[8.5rem]"
            sortDirection={dir}
            onSort={toggleCreated}
          >
            {t("columns.created")}
          </TableHead>
          {canDelete && <TableActionsHead label={t("rowActions")} />}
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
          {rows.map((r) => (
            <TableRow key={r.id}>
              <TableCell dir="auto" className="min-w-0" title={r.title}>
                <Link
                  href={`/maintenance/${r.id}`}
                  className="block truncate font-medium text-brand-ink hover:underline"
                >
                  {r.title}
                </Link>
                {/* below lg the unit column steps out; it rides here */}
                {r.unitNumber && (
                  <span className="block truncate text-xs text-muted-foreground lg:hidden">
                    <span className="numeric">{r.unitNumber}</span>
                    {r.buildingName ? ` · ${r.buildingName}` : ""}
                  </span>
                )}
              </TableCell>
              {/* The one column allowed to clip. The building repeats down a run
                  of rows and the filter above states it in full, so an ellipsis
                  costs nothing here — while a wrap costs every row of that
                  building 15px of height. */}
              <TableCell
                muted
                className="truncate max-lg:hidden"
                title={[r.unitNumber, r.buildingName].filter(Boolean).join(" · ") || undefined}
              >
                <span className="numeric">{r.unitNumber ?? "–"}</span>
                {r.buildingName && (
                  <span dir="auto" className="block truncate text-xs text-muted-foreground">
                    {r.buildingName}
                  </span>
                )}
              </TableCell>
              <TableCell>
                <MaintenancePriorityBadge
                  priority={r.priority}
                  label={t(`priority.${r.priority}`)}
                />
              </TableCell>
              <TableCell>
                <MaintenanceStatusBadge status={r.status} label={t(`status.${r.status}`)} />
              </TableCell>
              <TableCell
                dir="auto"
                className="truncate max-xl:hidden"
                title={r.tenantName ?? undefined}
              >
                {r.tenantName ?? (
                  <span className="text-muted-foreground">{t("noTenant")}</span>
                )}
              </TableCell>
              <TableCell money className="max-xl:hidden">
                {r.costBaisa > 0 ? formatMoney(r.costBaisa, locale) : "–"}
              </TableCell>
              <TableCell numeric align="end" muted nowrap>
                {formatDate(r.createdAt, locale)}
              </TableCell>
              {canDelete && (
                <TableActionsCell>
                  <DropdownMenu>
                    <DropdownMenuTrigger asChild>
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon-sm"
                        aria-label={t("rowActionsFor", { title: r.title })}
                        title={t("rowActions")}
                      >
                        <MoreHorizontalIcon aria-hidden />
                      </Button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="end">
                      {/* router.push, not a <Link> child: DropdownMenuItem
                          renders its own label wrapper, so Slot cannot take an
                          anchor here (the menu primitive's own note). */}
                      <DropdownMenuItem
                        icon={<SquareArrowOutUpRightIcon aria-hidden />}
                        onSelect={() => router.push(`/maintenance/${r.id}`)}
                      >
                        {t("open")}
                      </DropdownMenuItem>
                      <DropdownMenuSeparator />
                      <DropdownMenuItem
                        variant="destructive"
                        icon={<Trash2Icon aria-hidden />}
                        disabled={pending}
                        onSelect={() => removeOne(r)}
                      >
                        {t("delete")}
                      </DropdownMenuItem>
                    </DropdownMenuContent>
                  </DropdownMenu>
                </TableActionsCell>
              )}
            </TableRow>
          ))}
        </TableBody>
      )}
    </Table>
  )
}

/**
 * The card view of the same rows (§12): the fields the table already renders for
 * this caller, from the same query — the internal vendor/cost merge included,
 * which RLS already scopes per role upstream.
 */
export const MaintenanceCards = ({
  rows,
  locale,
}: {
  rows: MaintenanceTableRow[]
  locale: Locale
}) => {
  const t = useTranslations("property.maintenance")

  return (
    <CardGrid surface="plane" label={t("title")}>
      {rows.map((r) => (
        <ListCard
          key={r.id}
          href={`/maintenance/${r.id}`}
          title={r.title}
          badges={
            <>
              <MaintenancePriorityBadge
                priority={r.priority}
                label={t(`priority.${r.priority}`)}
              />
              <MaintenanceStatusBadge status={r.status} label={t(`status.${r.status}`)} />
            </>
          }
        >
          <CardField label={t("columns.unit")}>
            <span className="numeric">{r.unitNumber ?? "–"}</span>
            {r.buildingName && (
              <span className="text-muted-foreground"> · {r.buildingName}</span>
            )}
          </CardField>
          <CardField label={t("columns.tenant")}>
            {r.tenantName ?? <span className="text-muted-foreground">{t("noTenant")}</span>}
          </CardField>
          <CardField label={t("columns.vendor")} className="text-muted-foreground">
            {r.vendorName ?? "–"}
          </CardField>
          <CardField label={t("columns.cost")} className="numeric">
            {r.costBaisa > 0 ? formatMoney(r.costBaisa, locale) : "–"}
          </CardField>
          <CardField label={t("columns.created")} className="numeric text-muted-foreground">
            {formatDate(r.createdAt, locale)}
          </CardField>
        </ListCard>
      ))}
    </CardGrid>
  )
}
