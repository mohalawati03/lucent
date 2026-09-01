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

import { deleteTenant, restoreTenant } from "@/app/(workspace)/(staff)/tenants/actions"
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
import { undoToast } from "@/lib/undo-toast"

import { TenancyBadge, type TenancyState } from "./tenancy-badge"

export type TenantTableRow = {
  id: string
  name: string
  phone: string | null
  nationality: string | null
  /** The live tenancy this list already reads; null when there is none. */
  unit: string | null
  building: string | null
  tenancy: TenancyState
}

/**
 * THE TENANTS TABLE, on the shape /units settled (units-table.tsx carries the
 * reasoning behind every rule it follows: the Dune band closed by the ledger
 * edge, hairline rows at 12px, a real colgroup under `table-fixed`, and a
 * status that is a chip with an icon and a word rather than a hue).
 *
 * ── what this list is for ────────────────────────────────────────────────────
 * A person, how to reach them, and where they live. So the NAME takes the one
 * column allowed to grow and everything else is measured: a roster is read down
 * the name column, and a name that re-flows row by row is a roster nobody can
 * scan. Names arrive here in BOTH SCRIPTS in the same table — Arabic sets a
 * taller line than Latin — which is why no cell wraps to a second line: mixed
 * rows would each be a different height and the column would stop being a line.
 *
 * ── the numbers are tabular ──────────────────────────────────────────────────
 * The phone and the unit number are figures, so they carry `numeric` and line
 * up digit under digit. The phone is additionally wrapped in a <bdi dir="ltr">,
 * because +968 9x xxx xxx is a Latin-direction run and an Arabic paragraph
 * would otherwise move its leading +.
 *
 * The CIVIL ID is not here and cannot be: 0006 withholds it from the client's
 * select grant on `tenants` and hands it back only through the manager-gated
 * tenants_sensitive view (§15). A list column would be a disclosure, not a
 * layout decision.
 *
 * ── no selection column, deliberately ────────────────────────────────────────
 * /units carries one because it has bulk actions to apply to a selection. This
 * list has none — removing a person touches a contract, a portal login and a
 * payment history, and is a one-at-a-time act — so a checkbox column here would
 * be a control with nothing behind it.
 */

export const TenantsTable = ({
  rows,
  dir,
  canWrite = false,
  canManage = false,
  empty,
}: {
  rows: TenantTableRow[]
  /** The server's current direction, and ONLY when Name is the field the
   *  server is actually ordering by. Undefined the rest of the time, which is
   *  what switches the heading's arrow and its click off — see below. */
  dir?: "asc" | "desc"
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
  const t = useTranslations("property.tenants")
  const router = useRouter()
  /* A re-sort invalidates the keyset cursor: it indexes the previous order. */
  const { setParams } = useSetParam(["after", "before"])
  const [pending, startTransition] = React.useTransition()

  /**
   * Ordering. This comment used to say "the server sorts by name and by nothing
   * else", and the heading below was wired on that promise: an arrow drawn
   * unconditionally, and a click that wrote `dir` alone. Round 14 gave /tenants
   * a real sort menu — name, added, nationality, phone — and the promise
   * stopped being true. The Name heading went on claiming to BE the sorted
   * column while the reader was ordering by Nationality, announced
   * `aria-sort="ascending"` about a column that was not sorted, and flipped the
   * direction of somebody ELSE'S order under a label reading "Name".
   *
   * So the arrow is the same conditional every other register already uses: the
   * page hands `dir` down only while Name is the field the server is ordering
   * by, and `sortable` is simply "did it". Sorting by anything else leaves the
   * heading as inert text and the menu as the one thing describing the order —
   * no second control, and nothing left to disagree with it.
   *
   * Ascending is the page's default and stays OUT of the URL, so the common
   * view keeps a clean, shareable one.
   */
  const sortable = dir !== undefined
  const flipDirection = () => setParams({ dir: dir === "asc" ? "desc" : "" })

  /** UNDO, NOT CONFIRM (§10): the delete commits and the toast holds the door. */
  const removeTenant = (id: string) =>
    startTransition(async () => {
      const result = await deleteTenant(id)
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
            const undone = await restoreTenant(id)
            if (undone.ok) {
              toast.success(t("toast.restored"))
              router.refresh()
            } else toast.error(t("deleteFailed"))
          }),
      })
    })

  /**
   * FIT THE CARD, NEVER SCROLL IT (founder note 6). The widths live on the
   * header cells — under `table-fixed` the first row sizes the columns, so a
   * width and the `max-*:hidden` that retires its column travel together.
   * Everything but the name is measured and the name takes the remainder,
   * which is the cell whose length belongs to the office rather than to us.
   * When the card narrows, columns STEP OUT instead of the table panning:
   * nationality first, then the building (the filter states it in full), then
   * the phone — all three whole on the card view and the record. A roster
   * always keeps who a person is, whether they are housed, and their unit.
   */
  const colCount = 6 + (canWrite || canManage ? 1 : 0)

  const tenancyLabel = (state: TenancyState) =>
    state === "none" ? t("notHoused") : t(`tenancy.${state}`)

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
            sortDirection={sortable ? dir : undefined}
            onSort={sortable ? flipDirection : undefined}
          >
            {t("cols.name")}
          </TableHead>
          <TableHead className="md:w-36">{t("cols.tenancy")}</TableHead>
          <TableHead numeric className="md:w-24">{t("cols.unit")}</TableHead>
          <TableHead className="md:w-[11.5rem] max-lg:hidden">{t("cols.building")}</TableHead>
          <TableHead className="md:w-[9.5rem] max-md:hidden">{t("cols.phone")}</TableHead>
          <TableHead className="md:w-32 max-xl:hidden">{t("cols.nationality")}</TableHead>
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
          {rows.map((tenant) => (
            <TableRow key={tenant.id}>
              <TableCell>
                {/* truncate + title: one unbroken 200-character name clips in
                    its own cell instead of shoving the table off the viewport,
                    and the whole name stays a hover and a screen reader away. */}
                <Link
                  href={`/tenants/${tenant.id}`}
                  title={tenant.name}
                  className="block truncate font-medium text-brand-ink hover:underline"
                >
                  {tenant.name}
                </Link>
              </TableCell>
              <TableCell>
                <TenancyBadge
                  state={tenant.tenancy}
                  label={tenancyLabel(tenant.tenancy)}
                />
              </TableCell>
              <TableCell numeric>
                {tenant.unit ?? <span className="text-muted-foreground">–</span>}
              </TableCell>
              {/* The column allowed to clip: a building name repeats down a run
                  of rows and the filter above states it in full, so an ellipsis
                  costs nothing here while a wrap costs every row 15px. */}
              <TableCell
                muted
                className="truncate max-lg:hidden"
                title={tenant.building || undefined}
              >
                {tenant.building || "–"}
              </TableCell>
              <TableCell numeric muted className="max-md:hidden">
                {tenant.phone ? <bdi dir="ltr">{tenant.phone}</bdi> : "–"}
              </TableCell>
              <TableCell
                muted
                className="truncate max-xl:hidden"
                title={tenant.nationality || undefined}
              >
                {tenant.nationality || "–"}
              </TableCell>
              {(canWrite || canManage) && (
                <TableActionsCell>
                  <DropdownMenu>
                    <DropdownMenuTrigger asChild>
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon-sm"
                        aria-label={t("rowActionsFor", { name: tenant.name })}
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
                        onSelect={() => router.push(`/tenants/${tenant.id}`)}
                      >
                        {t("open")}
                      </DropdownMenuItem>
                      {canWrite && (
                        <DropdownMenuItem
                          icon={<PencilIcon aria-hidden />}
                          onSelect={() => router.push(`/tenants/${tenant.id}/edit`)}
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
                            onSelect={() => removeTenant(tenant.id)}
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
export const TenantsCards = ({ rows }: { rows: TenantTableRow[] }) => {
  const t = useTranslations("property.tenants")
  const tenancyLabel = (state: TenancyState) =>
    state === "none" ? t("notHoused") : t(`tenancy.${state}`)

  return (
    <CardGrid surface="plane" label={t("title")}>
      {rows.map((tenant) => (
        <ListCard
          key={tenant.id}
          href={`/tenants/${tenant.id}`}
          title={tenant.name}
          badges={
            <TenancyBadge
              state={tenant.tenancy}
              label={tenancyLabel(tenant.tenancy)}
            />
          }
        >
          <CardField label={t("cols.unit")} className="numeric">
            {tenant.unit ?? <span className="text-muted-foreground">–</span>}
          </CardField>
          <CardField label={t("cols.building")}>
            {tenant.building || <span className="text-muted-foreground">–</span>}
          </CardField>
          <CardField label={t("cols.phone")} className="numeric text-muted-foreground">
            {tenant.phone ? <bdi dir="ltr">{tenant.phone}</bdi> : "–"}
          </CardField>
          <CardField label={t("cols.nationality")} className="text-muted-foreground">
            {tenant.nationality || "–"}
          </CardField>
        </ListCard>
      ))}
    </CardGrid>
  )
}
