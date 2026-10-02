"use client"

import * as React from "react"
import Link from "next/link"
import { useRouter } from "next/navigation"
import { useTranslations } from "next-intl"
import {
  MoreHorizontalIcon,
  PencilIcon,
  SquareArrowOutUpRightIcon,
  Trash2Icon,
} from "lucide-react"
import { toast } from "sonner"

import { deleteOwner, restoreOwner } from "@/app/(workspace)/(staff)/owners/actions"
import { CardGrid, CardField, ListCard } from "@/components/shared/card-grid"
import { useSetParam } from "@/components/shared/use-set-param"
import { Badge } from "@/components/ui/badge"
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
import { undoToast } from "@/lib/undo-toast"

import { OwnerPortalBadge } from "./portal-badge"

export type OwnerHolding = {
  name: string
  /** Already formatted as a percentage by the page, in the reader's locale. */
  share: string
}

export type OwnerTableRow = {
  id: string
  name: string
  phone: string | null
  /** Already formatted; the page owns money and percentage formatting (§7). */
  fee: string
  portalActive: boolean
  held: OwnerHolding[]
}

export type OwnerSortField = "name" | "buildings" | "fee"

/**
 * THE OWNERS TABLE, on the shape /units settled (units-table.tsx carries the
 * reasoning behind every rule it follows: the Dune band closed by the ledger
 * edge, hairline rows at 12px, a real colgroup under `table-fixed`, money to
 * the inline end with tabular figures, and a status that is a chip with an icon
 * and a word rather than a hue).
 *
 * ── what an owner list is actually scanned for ───────────────────────────────
 * Who they are, what they hold, and whether they can see it themselves. So the
 * NAME takes the column allowed to grow, BUILDINGS HELD gets the widest fixed
 * column on the row — it is the answer to "what does this person own" and it is
 * a list, not a value — and the portal chip sits between them because it is the
 * only field here anybody scans a whole column of at once.
 *
 * THE MANAGEMENT FEE is money's neighbour and is set like money: inline end,
 * tabular, unbreakable, so 2.5% and 12.5% line their decimals up down the
 * column. The phone is `numeric` for the same reason, inside a <bdi dir="ltr">
 * so an Arabic paragraph cannot move its leading +.
 *
 * The CIVIL ID, the account number and the IBAN are not here and cannot be:
 * 0006 withholds all three from the client's select grant on `owners` and hands
 * them back only through the manager-gated owners_sensitive view (§15).
 *
 * ── no selection column, deliberately ────────────────────────────────────────
 * /units carries one because it has bulk actions to apply to a selection. This
 * list has none — an owner sits under building shares, a portal login and a
 * statement history — so a checkbox column here would be a control with nothing
 * behind it.
 */

export const OwnersTable = ({
  rows,
  sort,
  dir,
  canWrite = false,
  canManage = false,
  empty,
}: {
  rows: OwnerTableRow[]
  /** The server's current order and direction. */
  sort: OwnerSortField
  dir: "asc" | "desc"
  /** Staff on a writable org: the row menu's Edit. */
  canWrite?: boolean
  /** Manager and up: delete. */
  canManage?: boolean
  /** Rendered inside the table's own body, so the head and the widths survive. */
  empty?: {
    title: string
    body?: string
    action?: React.ReactNode
    variant?: "empty" | "filtered"
  }
}) => {
  const t = useTranslations("property.owners")
  const router = useRouter()
  /* A re-sort invalidates the page position: it indexes the previous order. */
  const { setParams } = useSetParam(["page"])
  const [pending, startTransition] = React.useTransition()

  /**
   * Ordering. The active column flips; a new column starts at the page's own
   * default direction rather than inheriting the previous column's, and both
   * defaults stay OUT of the URL so the common view has a clean one.
   */
  const applySort = (field: OwnerSortField) => {
    const active = sort === field
    const next = active ? (dir === "asc" ? "desc" : "asc") : "asc"
    setParams({
      sort: field === "name" ? "" : field,
      dir: next === "asc" ? "" : next,
    })
  }

  const sortState = (field: OwnerSortField) => (sort === field ? dir : false)

  /** UNDO, NOT CONFIRM (§10): the delete commits and the toast holds the door. */
  const removeOwner = (id: string) =>
    startTransition(async () => {
      const result = await deleteOwner(id)
      if (!result.ok) {
        toast.error(t("deleteFailed"))
        return
      }
      router.refresh()
      undoToast({
        message: t("toast.deleted"),
        undoLabel: t("toast.undo"),
        onUndo: () =>
          startTransition(async () => {
            const undone = await restoreOwner(id)
            if (undone.ok) {
              toast.success(t("toast.restored"))
              router.refresh()
            } else toast.error(t("deleteFailed"))
          }),
      })
    })

  /** FIT THE CARD, NEVER SCROLL IT (founder note 6): the widths live on the
   *  header cells — under `table-fixed` the first row sizes the columns, so a
   *  width and the `max-*:hidden` that retires its column travel together.
   *  The name takes the remainder and every other column is measured, so the
   *  eye tracks down a column instead of following it as it re-flows. When
   *  the card narrows, the holdings list steps out first (it is the widest
   *  cell and whole on the record), then the phone; who they are, whether
   *  they can see the portal, and the fee — money's neighbour — never leave. */
  const colCount = 5 + (canWrite || canManage ? 1 : 0)

  /** "Al Noor Tower 60% · Qurum Gardens 40%", on one line, clipped by the cell
   *  and kept whole in the tooltip and the accessibility tree. */
  const heldSummary = (held: OwnerHolding[]) =>
    held.map((holding) => `${holding.name} ${holding.share}`).join(" · ")

  return (
    <Table
      /* The founder's card, not the old bordered box: 27px, borderless,
         padded, so the rows sit inside a plane on the warm canvas exactly
         as the dashboard's list rows do. */
      surface="plane"
      label={t("title")}
      className="table-fixed"
    >
      <TableHeader>
        <TableRow interactive={false}>
          <TableHead
            sortDirection={sortState("name")}
            onSort={() => applySort("name")}
          >
            {t("cols.name")}
          </TableHead>
          <TableHead className="md:w-36">{t("cols.portal")}</TableHead>
          <TableHead
            className="max-lg:hidden lg:w-56 xl:w-72"
            sortDirection={sortState("buildings")}
            onSort={() => applySort("buildings")}
          >
            {t("cols.buildings")}
          </TableHead>
          {/* The steps follow the card, not the screen (founder, 2026-10-02):
              with the rail beside it a 1024px screen leaves this card ~740px,
              and the full set of fixed widths left the name nothing. Below xl
              the phone steps out, below lg the holdings (both are on the
              record), so the name always keeps real room. */}
          <TableHead className="max-xl:hidden xl:w-[9.5rem]">{t("cols.phone")}</TableHead>
          <TableHead
            money
            className="md:w-40"
            sortDirection={sortState("fee")}
            onSort={() => applySort("fee")}
          >
            {t("cols.fee")}
          </TableHead>
          {(canWrite || canManage) && <TableActionsHead label={t("rowActions")} />}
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
          {rows.map((owner) => (
            <TableRow key={owner.id}>
              <TableCell>
                <Link
                  href={`/owners/${owner.id}`}
                  title={owner.name}
                  className="block truncate font-medium text-brand-ink hover:underline"
                >
                  {owner.name}
                </Link>
              </TableCell>
              <TableCell>
                <OwnerPortalBadge
                  active={owner.portalActive}
                  label={owner.portalActive ? t("portalActive") : t("portalNone")}
                />
              </TableCell>
              <TableCell className="max-lg:hidden">
                {owner.held.length === 0 ? (
                  <span className="text-muted-foreground">{t("noBuildings")}</span>
                ) : (
                  <span className="flex items-center gap-1.5">
                    <Badge variant="outline" className="numeric shrink-0">
                      {owner.held.length}
                    </Badge>
                    <span
                      className="truncate text-muted-foreground"
                      title={heldSummary(owner.held)}
                    >
                      {heldSummary(owner.held)}
                    </span>
                  </span>
                )}
              </TableCell>
              <TableCell numeric muted className="max-xl:hidden">
                {owner.phone ? <bdi dir="ltr">{owner.phone}</bdi> : "–"}
              </TableCell>
              <TableCell money>{owner.fee}</TableCell>
              {(canWrite || canManage) && (
                <TableActionsCell>
                  <DropdownMenu>
                    <DropdownMenuTrigger asChild>
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon-sm"
                        aria-label={t("rowActionsFor", { name: owner.name })}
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
                        onSelect={() => router.push(`/owners/${owner.id}`)}
                      >
                        {t("open")}
                      </DropdownMenuItem>
                      {canWrite && (
                        <DropdownMenuItem
                          icon={<PencilIcon aria-hidden />}
                          onSelect={() => router.push(`/owners/${owner.id}/edit`)}
                        >
                          {t("detail.edit")}
                        </DropdownMenuItem>
                      )}
                      {canManage && (
                        <>
                          <DropdownMenuSeparator />
                          <DropdownMenuItem
                            variant="destructive"
                            icon={<Trash2Icon aria-hidden />}
                            disabled={pending}
                            onSelect={() => removeOwner(owner.id)}
                          >
                            {t("detail.delete")}
                          </DropdownMenuItem>
                        </>
                      )}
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
 * The card view of the same rows (§12): every field it shows is a column the
 * table above already renders from the same query — nothing wider. The row menu
 * stays a table affordance.
 */
export const OwnersCards = ({ rows }: { rows: OwnerTableRow[] }) => {
  const t = useTranslations("property.owners")

  return (
    <CardGrid surface="plane" label={t("title")}>
      {rows.map((owner) => (
        <ListCard
          key={owner.id}
          href={`/owners/${owner.id}`}
          title={owner.name}
          badges={
            <OwnerPortalBadge
              active={owner.portalActive}
              label={owner.portalActive ? t("portalActive") : t("portalNone")}
            />
          }
        >
          <CardField label={t("cols.buildings")}>
            {owner.held.length === 0 ? (
              <span className="text-muted-foreground">{t("noBuildings")}</span>
            ) : (
              <span>
                <Badge variant="outline" className="numeric me-1.5 align-middle">
                  {owner.held.length}
                </Badge>
                <span className="text-muted-foreground">
                  {owner.held
                    .map((holding) => `${holding.name} ${holding.share}`)
                    .join(" · ")}
                </span>
              </span>
            )}
          </CardField>
          <CardField label={t("cols.phone")} className="numeric text-muted-foreground">
            {owner.phone ? <bdi dir="ltr">{owner.phone}</bdi> : "–"}
          </CardField>
          <CardField label={t("cols.fee")} className="numeric">
            {owner.fee}
          </CardField>
        </ListCard>
      ))}
    </CardGrid>
  )
}
