"use client"

import { useSearchParams } from "next/navigation"
import { useTranslations } from "next-intl"
import { ArrowDownIcon, ArrowUpIcon, ChevronsUpDownIcon } from "lucide-react"

import { useSetParam } from "@/components/shared/use-set-param"
import { cn } from "@/lib/utils"

/**
 * A clickable column heading. The office's instinct is to click the header it
 * wants ordered, and until now only Buildings honoured that (with a hand-built
 * <Link> in its page); every other list hid its ordering inside the toolbar.
 *
 * It renders the <th> ITSELF, with exactly the `px-3 py-2` the plain headings
 * carry, so adopting it cannot change a table's density (§12): the control is
 * a zero-padding inline-flex inside the same cell, the same height as the text
 * it replaces.
 *
 * Current order is read from the URL rather than passed down, so a table need
 * only name its sortable fields; and it is written through `useSetParam`,
 * which drops the keyset `after` cursor — that cursor indexes the OLD ordering
 * and would otherwise silently skip rows. Defaults are honoured so the common
 * view keeps a clean URL.
 *
 * `aria-sort` is set on the cell, so a screen reader announces the order the
 * sighted reader sees in the arrow.
 */
export const SortHeader = ({
  field,
  label,
  align = "start",
  param = "sort",
  dirParam = "dir",
  defaultValue,
  defaultDir = "asc",
  dirOnly = false,
  drop = ["after"],
  className,
}: {
  /** The value this column writes into the sort param. Unused when dirOnly. */
  field?: string
  label: string
  /**
   * For the keyset lists, whose order is ONE fixed column (a cheque register is
   * always by due date) and whose only choice is the direction. The header
   * writes `dir` alone and never a `sort` the page would ignore — offering a
   * field the server does not read is exactly the kind of control that teaches
   * the office not to trust the controls.
   */
  dirOnly?: boolean
  align?: "start" | "end"
  param?: string
  dirParam?: string
  /** The page's default sort field, kept out of the URL. */
  defaultValue?: string
  /** The page's default direction, kept out of the URL. */
  defaultDir?: "asc" | "desc"
  drop?: string[]
  className?: string
}) => {
  const t = useTranslations("property.lists")
  const params = useSearchParams()
  const { setParams } = useSetParam(drop)

  const current = params.get(param) ?? defaultValue ?? ""
  const dir = (params.get(dirParam) as "asc" | "desc" | null) ?? defaultDir
  const active = dirOnly || current === field
  // Clicking the active column flips it; clicking a new one starts at the
  // page's default direction rather than inheriting the previous column's.
  const nextDir = active ? (dir === "asc" ? "desc" : "asc") : defaultDir

  const onClick = () =>
    setParams({
      ...(dirOnly
        ? {}
        : { [param]: field === defaultValue ? "" : (field ?? "") }),
      [dirParam]: nextDir === defaultDir ? "" : nextDir,
    })

  const Icon = !active ? ChevronsUpDownIcon : dir === "asc" ? ArrowUpIcon : ArrowDownIcon

  return (
    <th
      // Same padding as every plain heading in the app's tables: the sortable
      // affordance must not cost a pixel of row height (§12).
      className={cn(
        "px-3 py-2 font-medium",
        align === "end" ? "text-end" : "text-start",
        className
      )}
      aria-sort={active ? (dir === "asc" ? "ascending" : "descending") : "none"}
    >
      <button
        type="button"
        onClick={onClick}
        title={t(nextDir === "asc" ? "sortAsc" : "sortDesc")}
        className={cn(
          // align-top, not the default baseline: an inline-flex box hangs its
          // own descender below the line's baseline, which grew a heading row
          // by 2px the moment EVERY column became sortable (the report tables,
          // phase 6 B4). Top-aligned, the 16px control sits exactly where the
          // 16px line of plain text sat, so adopting this header anywhere costs
          // no row height at all (§12).
          // whitespace-nowrap: the caret joins the label inside one flex box, so
          // a heading that fitted on one line as plain text ("Rent (OMR)" in a
          // 106px report column) would wrap once the icon is added, doubling the
          // header row to 48px. Keeping the label unbroken holds every table's
          // header at the same 32.5px (§12) — the column simply sizes to fit.
          // The 18.7px control sits inside a <th> that is already 44.5px tall on
          // a coarse pointer, so a ::before stretched to 44px costs no row
          // height at all and gives the thumb the full cell to land on. Logical
          // insets, so it mirrors in Arabic. (The same escape hatch Checkbox
          // uses; ui/table.tsx's SortControl carries its twin.)
          "group/sort relative inline-flex cursor-pointer items-center gap-1 rounded-sm align-top whitespace-nowrap outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-1 focus-visible:ring-offset-card",
          "before:absolute before:start-0 before:end-0 before:top-1/2 before:hidden before:h-11 before:-translate-y-1/2 before:content-[''] pointer-coarse:before:block",
          align === "end" && "flex-row-reverse",
          // Not the brand: the sorted column is not a PROBLEM, and only problems
          // get colour (§2.3). Brand ink here also had no contrast guarantee —
          // it is fitted against a pale chrome surface, never against this
          // header band, and measured 4.25:1 on the live client's violet, below
          // AA. Weight plus the caret says "sorted" at 10.6:1 for every brand.
          active ? "font-semibold text-foreground" : "hover:text-foreground"
        )}
      >
        {label}
        <Icon
          aria-hidden
          className={cn(
            // Visible at rest, not only on hover: a sort affordance nobody can
            // see is one nobody uses, and on the report tables this caret is the
            // only cue that a column sorts at all (the list pages also carry a
            // named Sort chip). Muted enough to stay out of the way of the
            // heading, full strength on the column actually sorted.
            "size-3 shrink-0 transition-opacity",
            active ? "opacity-100" : "opacity-40 group-hover/sort:opacity-80"
          )}
        />
        <span className="sr-only">
          {t(nextDir === "asc" ? "sortAsc" : "sortDesc")}
        </span>
      </button>
    </th>
  )
}
