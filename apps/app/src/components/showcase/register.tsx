"use client"

import * as React from "react"
import { useTranslations } from "next-intl"
import {
  DownloadIcon,
  EllipsisVerticalIcon,
  PencilIcon,
  ReceiptTextIcon,
  Trash2Icon,
} from "lucide-react"
import { toast } from "sonner"

import { Button } from "@/components/ui/button"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown"
import { undoToast } from "@/components/ui/sonner"
import { StatusChip, type StatusTone } from "@/components/ui/status-chip"
import {
  Table,
  TableActionsCell,
  TableActionsHead,
  TableBody,
  TableCaption,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
  TableSelectCell,
  TableSelectHead,
} from "@/components/ui/table"
import { Tooltip } from "@/components/ui/tooltip"

/**
 * THE CHEQUE REGISTER — the one specimen on this page that has to be an island,
 * and the one that proves the most primitives at once.
 *
 * It is here because three states only exist once a reader has produced them,
 * and a reference document that only ever shows the resting state of a table is
 * not a reference document:
 *
 *   - the INDETERMINATE header checkbox, which exists only over a partial
 *     selection. It opens with two of five rows chosen, so the state is on
 *     screen without the founder having to make it;
 *   - SORT, which actually sorts. The carets state the direction the click will
 *     produce, not the one the column is in, and pressing one reorders the rows
 *     in front of you;
 *   - ROW ACTIONS, which are invisible at rest, appear on hover, appear on
 *     KEYBOARD FOCUS ALONE, and stay while their menu is open.
 *
 * Rows arrive pre-formatted from the server (money already through formatBaisa),
 * so this island holds no locale logic and no Intl instance of its own. The
 * `baisa` and `due` raw values ride along only so the sort is a real comparison
 * of numbers and dates rather than of formatted strings — "1,250.000" sorts
 * before "375.500" as text, which is exactly the bug a money column must not
 * have.
 */

export type RegisterRow = {
  id: string
  /** Formatted for display. */
  due: string
  /** ISO, for the sort. */
  dueIso: string
  number: string
  tenant: string
  unit: string
  building: string
  /** Formatted for display. */
  amount: string
  /** Baisa, for the sort. */
  baisa: number
  status: StatusTone
  statusLabel: string
}

type SortKey = "due" | "amount"
type SortDir = "asc" | "desc"

export const ShowcaseRegister = ({
  rows,
  band = "dune",
}: {
  rows: RegisterRow[]
  /** `dune` is the brief's warm header band; `muted` is what shipped tables
   *  wear today. Both are on this page so the founder can choose. */
  band?: "dune" | "muted"
}) => {
  const t = useTranslations("ui.showcase.data.table")

  const [selected, setSelected] = React.useState<string[]>(() =>
    rows.slice(0, 2).map((row) => row.id)
  )
  const [sort, setSort] = React.useState<{ key: SortKey; dir: SortDir }>({
    key: "due",
    dir: "asc",
  })

  const all = selected.length === rows.length
  const headerState: boolean | "indeterminate" = all
    ? true
    : selected.length === 0
      ? false
      : "indeterminate"

  /* A click on the active column flips it; a click on the other column takes
     that column ascending. The same two rules every list in the app follows. */
  const toggleSort = (key: SortKey) =>
    setSort((prev) =>
      prev.key === key
        ? { key, dir: prev.dir === "asc" ? "desc" : "asc" }
        : { key, dir: "asc" }
    )

  const sorted = React.useMemo(() => {
    const factor = sort.dir === "asc" ? 1 : -1
    return [...rows].sort((a, b) =>
      sort.key === "amount"
        ? (a.baisa - b.baisa) * factor
        : a.dueIso.localeCompare(b.dueIso) * factor
    )
  }, [rows, sort])

  return (
    <div className="flex flex-col gap-3">
      <Table
        label={t("chequesLabel")}
        /* Forces the horizontal pan at 390px, which is the point of the
           specimen: the TABLE scrolls inside its own region and the DOCUMENT
           never gains a horizontal scrollbar. */
        minWidth="58rem"
        columns={[
          { width: "2.75rem" },
          { width: "8rem" },
          { width: "7rem" },
          {},
          { width: "13.5rem" },
          { width: "9rem" },
          { width: "9.5rem" },
          { width: "4rem" },
        ]}
      >
        <TableCaption srOnly>{t("chequesLabel")}</TableCaption>
        <TableHeader band={band}>
          <TableRow interactive={false}>
            <TableSelectHead
              label={t("selectAll")}
              checked={headerState}
              onCheckedChange={() =>
                setSelected(all ? [] : rows.map((row) => row.id))
              }
            />
            <TableHead
              sortDirection={sort.key === "due" ? sort.dir : false}
              onSort={() => toggleSort("due")}
            >
              {t("due")}
            </TableHead>
            <TableHead>{t("number")}</TableHead>
            <TableHead>{t("tenant")}</TableHead>
            <TableHead>{t("unit")}</TableHead>
            <TableHead
              money
              sortDirection={sort.key === "amount" ? sort.dir : false}
              onSort={() => toggleSort("amount")}
            >
              {t("amount")}
            </TableHead>
            <TableHead align="center">{t("status")}</TableHead>
            <TableActionsHead label={t("rowActions.column")} />
          </TableRow>
        </TableHeader>
        <TableBody>
          {sorted.map((row) => {
            const isSelected = selected.includes(row.id)
            return (
              <TableRow key={row.id} selected={isSelected}>
                <TableSelectCell
                  checked={isSelected}
                  label={t("selectRow", { number: row.number })}
                  onCheckedChange={() =>
                    setSelected((prev) =>
                      prev.includes(row.id)
                        ? prev.filter((value) => value !== row.id)
                        : [...prev, row.id]
                    )
                  }
                />
                <TableCell numeric nowrap>
                  {row.due}
                </TableCell>
                <TableCell numeric className="font-medium text-brand-ink">
                  {row.number}
                </TableCell>
                {/* The bidi column: an Arabic name and a Latin name at the same
                    cell width, each in its own script, no per-row override. */}
                <TableCell>{row.tenant}</TableCell>
                <TableCell muted>
                  <span className="numeric">{row.unit}</span>
                  {" · "}
                  {row.building}
                </TableCell>
                <TableCell money>{row.amount}</TableCell>
                <TableCell align="center">
                  <StatusChip status={row.status} label={row.statusLabel} />
                </TableCell>
                <TableActionsCell>
                  {/* A tooltip on an icon-only control is the legitimate case:
                      it REPEATS the aria-label rather than being the only place
                      the fact lives. */}
                  <Tooltip content={t("rowActions.statement")}>
                    <Button
                      variant="ghost"
                      size="icon-sm"
                      aria-label={t("rowActions.statementFor", {
                        number: row.number,
                      })}
                    >
                      <ReceiptTextIcon aria-hidden />
                    </Button>
                  </Tooltip>
                  <Tooltip content={t("rowActions.edit")}>
                    <Button
                      variant="ghost"
                      size="icon-sm"
                      aria-label={t("rowActions.editFor", { number: row.number })}
                    >
                      <PencilIcon aria-hidden />
                    </Button>
                  </Tooltip>
                  {/* The menu inside a row: the actions cell stays visible
                      while it is open, which is `has-data-[state=open]` on the
                      cell doing its job. */}
                  <DropdownMenu>
                    <DropdownMenuTrigger asChild>
                      <Button
                        variant="ghost"
                        size="icon-sm"
                        aria-label={t("rowActions.moreFor", {
                          number: row.number,
                        })}
                      >
                        <EllipsisVerticalIcon aria-hidden />
                      </Button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="end">
                      <DropdownMenuLabel>
                        {t("rowActions.menuLabel", { number: row.number })}
                      </DropdownMenuLabel>
                      <DropdownMenuItem icon={<PencilIcon aria-hidden />}>
                        {t("rowActions.edit")}
                      </DropdownMenuItem>
                      <DropdownMenuItem icon={<DownloadIcon aria-hidden />}>
                        {t("rowActions.download")}
                      </DropdownMenuItem>
                      <DropdownMenuSeparator />
                      {/* §10: a destructive action commits and offers undo for
                          ten seconds. It does not ask "are you sure?". */}
                      <DropdownMenuItem
                        variant="destructive"
                        icon={<Trash2Icon aria-hidden />}
                        onSelect={() =>
                          undoToast(
                            t("rowActions.deleted", { number: row.number }),
                            () => toast.success(t("rowActions.restored"))
                          )
                        }
                      >
                        {t("rowActions.delete")}
                      </DropdownMenuItem>
                    </DropdownMenuContent>
                  </DropdownMenu>
                </TableActionsCell>
              </TableRow>
            )
          })}
        </TableBody>
      </Table>
      <p className="text-sm text-muted-foreground">
        {t("selectedCount", { count: selected.length, total: rows.length })}
      </p>
    </div>
  )
}
