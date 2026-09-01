import * as React from "react"
import { useTranslations } from "next-intl"
import { ArrowDownIcon, ArrowUpIcon, ChevronsUpDownIcon } from "lucide-react"

import { EmptyState } from "@/components/shared/empty-state"
import { TableScroller } from "@/components/shared/table-scroller"
import { Checkbox } from "@/components/ui/checkbox"
import { cn } from "@/lib/utils"

/**
 * THE TABLE. Most of this product is a table, so this is the file that decides
 * whether the app reads as professional software or as a spreadsheet somebody
 * styled. Twenty-two pages hand-built their own `<table>` markup before it
 * existed, each with its own padding, its own header tone and its own idea of
 * where a number belongs; this is the one shape they all become.
 *
 * ── the rules it encodes (§7.1) ──────────────────────────────────────────────
 *
 * ROW SEPARATION IS A HAIRLINE, never a stripe. One --border-subtle line per
 * row with generous vertical padding (12px) does the work zebra striping is
 * usually asked to do, without banding the page. A `zebra` prop exists on
 * TableBody for the rare very wide table, and it is a 2% tint — if you can see
 * it as grey, it is wrong.
 *
 * THE HEADER IS A COLUMN-LABEL BAND, not an object (founder item 6a: "the
 * header looks like a pill"). No fill, no radius, no uppercasing: quiet 15px
 * muted ink over the table's own plane, closed by ONE hairline, and it sticks
 * while the rows pan under it. The `band` prop is a legacy attribute only —
 * nothing keys a fill off it, and nothing should.
 *
 * ALIGNMENT IS THE POINT. Text to the inline start, money and counts to the
 * inline end with tabular figures, status centred in a column of fixed width.
 * `money` on a head and its cells sets all three at once, because the failure
 * mode is a header that drifts one way and its figures the other.
 *
 * COLUMN WIDTHS ARE DELIBERATE. `columns` emits a real <colgroup>, so the eye
 * tracks down a column instead of following it as it re-flows row by row when
 * one tenant has a long name.
 *
 * HOVER IS A BACKGROUND CHANGE, nothing else — no lift, no shadow, no scale.
 * TableRow carries the literal `hover:bg-accent/50` class that interaction.css
 * keys its amplified row hover and start-edge brand accent off; changing that
 * string silently opts every table out of the app's row-hover language.
 *
 * ── what it does NOT own ─────────────────────────────────────────────────────
 * The card surface, touch row sizing and the sticky header belong to
 * components/shared/table-scroller.tsx, which every table in the app already
 * lives inside. Table renders it rather than reimplementing it; pass
 * `scroller={false}` for a table that is already inside one (a nested summary)
 * or that must flow for print.
 *
 * ── NO HORIZONTAL SCROLLING (founder note 6) ─────────────────────────────────
 * A table FITS ITS CARD, at every width. The wrapper stopped being an overflow
 * container (see table-scroller.tsx), and `minWidth` is clamped to the
 * container below, so no table can push the page sideways. What gives way is
 * the COLUMNS: cells truncate with a `title`, and each table steps its
 * low-priority columns out below md/lg/xl — decisions that live with the
 * table, because only the table knows which columns the office scans it for.
 *
 * Loading rows live in components/shared/table-skeleton.tsx, which is built out
 * of these same primitives so the skeleton and the loaded table are the same
 * shape rather than two drawings of it.
 *
 * ── the sticky header, and the bug that lived here ───────────────────────────
 * responsive.css makes the header genuinely stick, and a stuck cell must be
 * OPAQUE or the rows pan straight through it. It used to paint --muted, so
 * this file answered with `[&_th]:bg-transparent!` to keep the retired tinted
 * band from coming back the moment anybody scrolled — and won, which meant the
 * stuck header was painted with nothing at all and every table in the app
 * printed its rows through its own column headings.
 *
 * Both halves are gone. responsive.css now paints `var(--table-band,
 * var(--card))` — the table's own surface, which is a band nobody can see and
 * a header everybody can read — so the header needs no !important and carries
 * none. A table on some other surface can state its own --table-band; nothing
 * does today.
 */

type Align = "start" | "end" | "center"

const alignClass: Record<Align, string> = {
  start: "text-start",
  end: "text-end",
  center: "text-center",
}

export type TableColumn = {
  /**
   * A CSS length or percentage. Deliberate, not auto: a column whose width is
   * decided by its longest cell moves every time the data changes.
   */
  width?: string
  className?: string
}

const Table = ({
  label,
  minWidth,
  stickyHeader = true,
  columns,
  scroller = true,
  surface = "panel",
  className,
  containerClassName,
  style,
  children,
  ...props
}: React.ComponentProps<"table"> & {
  /** Accessible name for the scroll region — usually the table's own title. */
  label?: string
  /**
   * The width this table is COMFORTABLE at (e.g. "52rem"). Clamped to the
   * container: `min(minWidth, 100%)`, so a caller that still passes one can
   * never reopen sideways scrolling (founder note 6) — in a narrower card the
   * table takes 100% and its columns truncate or step out instead. Kept for
   * the callers that state it; new tables should not.
   */
  minWidth?: string
  stickyHeader?: boolean
  columns?: TableColumn[]
  /** False when this table is already inside a scroll region. */
  scroller?: boolean
  /**
   * The surface the table is drawn on. `plane` is the founder's card — 27px,
   * borderless, padded — which is what a collection page's table is; `panel`
   * is the bordered 20px box the app wore before the redesign. See
   * shared/table-scroller.tsx, which owns both.
   */
  surface?: "panel" | "plane"
  containerClassName?: string
}) => {
  const table = (
    <table
      data-slot="table"
      /* border-separate + border-spacing-0, NOT border-collapse. It came in for
         founder note 16c's rounded last row and stays for a plainer reason: the
         row hairlines now live on the CELLS (the separated model draws no
         border on a <tr>), which is also where the sticky header's closing rule
         and the coarse-pointer row padding are aimed. border-spacing-0 keeps
         the grid pixel-identical to the collapsed one. Nothing about density,
         alignment or sticky headers changes; print still forces the collapsing
         model in globals.css, where the cell borders collapse into the same
         single hairlines.
         The corner half of note 16c has moved OUT of the table entirely — see
         TableBody and shared/table-scroller.tsx: the surface clips its rows, so
         no table element is asked for a radius the spec leaves undefined. */
      className={cn("w-full border-separate border-spacing-0 text-sm", className)}
      /* min-inline-size, not min-width: the same declaration in both
         directions, and the caller's own style still wins. The min() clamp is
         what retires horizontal scrolling app-wide: the stated width only
         bites while it fits, and a narrower container wins outright. */
      style={{
        ...(minWidth ? { minInlineSize: `min(${minWidth}, 100%)` } : null),
        ...style,
      }}
      {...props}
    >
      {columns && (
        <colgroup>
          {columns.map((column, index) => (
            <col
              // A column's identity IS its position; there is nothing else here
              // to key on.
              key={index}
              className={column.className}
              style={column.width ? { width: column.width } : undefined}
            />
          ))}
        </colgroup>
      )}
      {children}
    </table>
  )

  if (!scroller) return table

  return (
    <TableScroller
      label={label}
      stickyHeader={stickyHeader}
      surface={surface}
      /* Porcelain, not the beige page. A table IS a content plane, so it takes
         the same raised surface a card does: the hairlines gain contrast on it,
         and on the dark palette the rows lift off the page instead of lying
         flush with it. It is also what makes a stuck header opaque — see the
         sticky-header note at the top of this file. */
      className={cn("bg-card", containerClassName)}
    >
      {table}
    </TableScroller>
  )
}

const TableHeader = ({
  band = "dune",
  className,
  ...props
}: React.ComponentProps<"thead"> & { band?: "dune" | "muted" }) => (
  <thead
    data-slot="table-header"
    data-band={band}
    className={cn(
      // NO TINTED BAND. The retired Parchment skin filled this row with Dune
      // (#F1E8D6), which in the founder's design is a 48px stat-card icon chip,
      // never a full-width band — as a header strip across the collection pages
      // it was the loudest surviving trace of the palette the redesign
      // replaced. The design's own list cards head their rows with plain quiet
      // type over the card, parted by a hairline, so a table does the same, at
      // the type scale's 15px floor, in the page's own quiet ink and with no
      // uppercasing: these are column LABELS, not a section heading.
      "bg-transparent text-xs text-muted-foreground",
      /* ── ONE HAIRLINE, AND NO PILL (founder item 6a) ────────────────────────
         The header read as a rounded object sitting ON the plane rather than a
         band sharing it, and the cause was two rules aimed at the body leaking
         onto this row. TableRow used to state `:last-child` corner radii and a
         `border-b-0`; the header's <tr> is the last (and only) child of its own
         <thead>, so it collected BOTH — bottom corners curved 15px, and the
         closing rule below cancelled, leaving only the sticky paint's inset
         shadow, which follows those corners and so lifted at each end like the
         underside of a capsule. Those two rules now live on TableBody, where
         "last row" means what it says, and this row is flat.

         What is left is exactly ONE line. The cells keep a 1px border box so
         paper still gets a rule (the print block in globals.css forces a border
         colour on every th/td), but it is TRANSPARENT on screen, and the
         visible rule is the same `inset 0 -1px 0` that responsive.css paints
         under a STUCK header. One declaration for both states means the header
         cannot draw its border and its stuck shadow at once and end up two
         pixels deep — it is one hairline whether the page is scrolled or not.

         Stated on the CELLS, not on this <thead>: the table is
         `border-separate` (see Table above) and the separated model renders no
         border on a row group. */
      "[&>tr>th]:border-b [&>tr>th]:border-transparent",
      "[&>tr>th]:[box-shadow:inset_0_-1px_0_var(--hairline)]",
      className
    )}
    {...props}
  />
)

const TableBody = ({
  zebra = false,
  className,
  ...props
}: React.ComponentProps<"tbody"> & {
  /**
   * A 2% ink tint on even rows. Off by default and deliberately almost
   * invisible: the hairline is what separates rows, and a visible grey band is
   * the thing this design is avoiding.
   */
  zebra?: boolean
}) => (
  <tbody
    data-slot="table-body"
    className={cn(
      zebra && "[&>tr:nth-child(even)]:bg-foreground/[0.02]",
      /* THE LAST ROW CLOSES THE PLANE (founder note 16c, item 8). It drops its
         hairline: the surface's own edge is the end of the list, and a rule
         under the last row is a line to nowhere. It lives here rather than on
         TableRow because `:last-child` inside a <thead> or a <tfoot> is a
         different row entirely and must not be touched — which is exactly the
         mistake item 6a caught: the same rule stated on TableRow also matched
         the HEADER row (the only child of its <thead>) and cancelled the one
         line the header is supposed to draw.
         Its CORNERS are no longer its own business. Three `rounded-*` classes
         used to sit here asking the <tr> and its outer cells to curve with the
         card, and they never painted: border-radius on an internal table
         element is undefined by spec, and a transparent cell has no fill for a
         radius to clip. The surface clips instead — shared/table-scroller.tsx
         holds its rows inside a rounded clip box at the concentric radius — so
         hover, stripe and selection all end on the card's own curve, in every
         engine, with nothing for a table to remember. */
      "[&>tr:last-child>*]:border-b-0",
      className
    )}
    {...props}
  />
)

/** A totals row. The hardest alignment test in the product: the widest figure
 *  in the column, which still has to line its decimals up with every row. */
const TableFooter = ({ className, ...props }: React.ComponentProps<"tfoot">) => (
  <tfoot
    data-slot="table-footer"
    className={cn(
      /* The opening rule moved onto the cells and the closing one is removed,
         for the same reason as everywhere else in this file: the separated
         border model draws no border on a row group or a row. */
      "bg-muted/50 font-medium [&_td]:py-3 [&_th]:py-3 [&>tr>*]:border-t [&>tr>*]:border-border [&>tr:last-child>*]:border-b-0",
      className
    )}
    {...props}
  />
)

const TableRow = ({
  interactive = true,
  selected,
  className,
  ...props
}: React.ComponentProps<"tr"> & {
  /** False for a static row (a summary, a preview) that leads nowhere. */
  interactive?: boolean
  selected?: boolean
}) => (
  <tr
    data-slot="table-row"
    data-selected={selected || undefined}
    className={cn(
      /* THE HAIRLINE LIVES ON THE CELLS. It was `border-b` on this <tr>, which
         the separated border model (see Table) simply does not render — so the
         same one-pixel rule is asked of every child cell instead, and the
         result is the identical continuous line at border-spacing-0. Where a
         row must NOT close (the last body row, the totals row) the row group
         above says so, because `:last-child` means something different in each
         of the three sections. */
      "group/row [&>*]:border-b [&>*]:border-hairline",
      /* THE LAST BODY ROW DOES NOT CLOSE, AND IT IS NOT THIS ROW'S JOB TO SAY SO
         (founder item 6a). Two rules used to live here — a `:last-child`
         `border-b-0` and a pair of `rounded-es/ee-[15px]` corner radii — and
         `:last-child` on a <tr> is true of the HEADER row as well, because a
         <thead> holds exactly one. So every table in the app drew its column
         headings inside a bottom-rounded box with its closing rule cancelled:
         the "pill" the founder was looking at. Both rules now live on
         TableBody, which is the only place "the last row" means the last row of
         the list; the corners are the SURFACE's clip (shared/table-scroller.tsx)
         and were never paintable on a table element anyway. */
      /* This exact string is an opt-in: interaction.css amplifies the wash and
         adds the start-edge brand accent for `.hover\:bg-accent\/50` only. */
      interactive && "hover:bg-accent/50",
      /* Selection is a surface, not a colour: the client's own wash, the one
         tint approved for hover and selection. */
      "data-[selected]:bg-brand-wash/60",
      className
    )}
    {...props}
  />
)

/**
 * The sort affordance. Visible at rest — a sort control nobody can see is one
 * nobody uses — and it states the direction it will produce, not the one it is
 * in, because that is what the click does. `aria-sort` on the cell tells a
 * screen reader the order the sighted reader sees in the caret.
 *
 * Rendered as a link when given an href, so a server-rendered list sorts with
 * no JavaScript at all; as a button when given a handler.
 */
const SortControl = ({
  direction,
  href,
  onClick,
  align,
  children,
}: {
  direction: "asc" | "desc" | false
  href?: string
  onClick?: () => void
  align: Align
  children: React.ReactNode
}) => {
  const t = useTranslations("ui.table")
  const active = direction !== false
  const next = active ? (direction === "asc" ? "desc" : "asc") : "asc"
  const title = t(next === "asc" ? "sortAscending" : "sortDescending")
  const Icon = !active
    ? ChevronsUpDownIcon
    : direction === "asc"
      ? ArrowUpIcon
      : ArrowDownIcon

  const className = cn(
    /* align-top: an inline-flex box hangs its own descender below the line, so
       a baseline-aligned control grows the header row by 2px the moment a
       column becomes sortable. Top-aligned, the control sits exactly where the
       plain text sat and adopting sort costs no row height. */
    /* ring-offset-CARD, not --muted: the offset ring paints a 1px halo in the
       named colour, and --muted is the tinted band this header stopped being.
       On the plane the header now shares, the halo has to be the plane or the
       focus ring frames itself in a grey nothing else on the card wears. */
    "group/sort relative inline-flex cursor-pointer items-center gap-1 rounded-sm align-top whitespace-nowrap outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-1 focus-visible:ring-offset-card",
    /* THE HIT AREA, the same trick the checkbox uses. The control's own box is
       the height of one 14px line (18.66px) — the only sub-44px target left in
       the system — and it may not grow, because the header band's density is
       the point of this product on a laptop. So the target is a transparent
       ::before, 44px tall, centred on the control and out of flow, painted
       only when the PRIMARY pointer is coarse. On a mouse it does not exist;
       on a phone it fills the 42.7px cell responsive.css already gives a
       coarse-pointer header (py-3) and overhangs it by 0.65px a side, so the
       finger has 44px and the row has not moved a pixel. Inline insets, so it
       mirrors in Arabic by construction. */
    "before:absolute before:start-0 before:end-0 before:top-1/2 before:hidden before:h-11 before:-translate-y-1/2 before:content-[''] pointer-coarse:before:block",
    align === "end" && "flex-row-reverse",
    /* SORTED IS NOT A PROBLEM, so it is not a colour (§6/§2.3). The brand ink
       was here, and it cannot be trusted on this band: `brand-ink` is fitted
       against --accent and the sidebar chrome in theme/contrast.ts, never
       against Dune, and on Dune it lands between 3.19:1 and 4.22:1 for most
       hues (al-manara's violet: 4.22 light, 3.19 dark) — under AA in the one
       place a reader has to find the sorted column at a glance. The state is
       carried by the arrow glyph, which is already unambiguous, plus a step of
       WEIGHT in the band's own ink: 10.65:1 on light Dune, 8.67:1 on dark, the
       same for every client because no client colour is involved. */
    active ? "font-semibold text-foreground" : "hover:text-foreground"
  )

  const inner = (
    <>
      {children}
      <Icon
        aria-hidden
        className={cn(
          "size-3 shrink-0 transition-opacity",
          active ? "opacity-100" : "opacity-40 group-hover/sort:opacity-80"
        )}
      />
      <span className="sr-only">{title}</span>
    </>
  )

  if (href) {
    return (
      <a href={href} title={title} className={className}>
        {inner}
      </a>
    )
  }

  return (
    <button type="button" onClick={onClick} title={title} className={className}>
      {inner}
    </button>
  )
}

const TableHead = ({
  align,
  money = false,
  numeric = false,
  sortDirection,
  sortHref,
  onSort,
  className,
  children,
  ...props
}: Omit<React.ComponentProps<"th">, "align"> & {
  align?: Align
  /** This column holds money: the heading moves to the inline end, over it. */
  money?: boolean
  numeric?: boolean
  /**
   * "asc" / "desc" when this is the sorted column, `false` when the column is
   * sortable but not the active one. Omit entirely for a plain heading.
   */
  sortDirection?: "asc" | "desc" | false
  sortHref?: string
  onSort?: () => void
}) => {
  const resolved: Align = align ?? (money ? "end" : "start")
  const sortable = sortDirection !== undefined

  return (
    <th
      scope="col"
      data-slot="table-head"
      /* py-2, not the body's py-3: the band is a label row, and this is the
         padding every hand-built header in the app already carries, so a
         table can mix this cell with shared/sortable-header.tsx without the
         header row changing height. */
      className={cn(
        "px-3 py-2 align-middle font-medium",
        alignClass[resolved],
        (money || numeric) && "whitespace-nowrap",
        numeric && "numeric",
        className
      )}
      aria-sort={
        sortable
          ? sortDirection === "asc"
            ? "ascending"
            : sortDirection === "desc"
              ? "descending"
              : "none"
          : undefined
      }
      {...props}
    >
      {sortable ? (
        <SortControl
          direction={sortDirection}
          href={sortHref}
          onClick={onSort}
          align={resolved}
        >
          {children}
        </SortControl>
      ) : (
        children
      )}
    </th>
  )
}

const TableCell = ({
  align,
  money = false,
  numeric = false,
  nowrap = false,
  muted = false,
  className,
  ...props
}: Omit<React.ComponentProps<"td">, "align"> & {
  align?: Align
  /** Money: inline-end, tabular, unbreakable. All three, or none of them. */
  money?: boolean
  numeric?: boolean
  nowrap?: boolean
  muted?: boolean
}) => {
  const resolved: Align = align ?? (money ? "end" : "start")

  return (
    <td
      data-slot="table-cell"
      /* py-3 = 12px, the low end of the brief's 12-14px. It is also exactly
         what responsive.css gives every cell under a coarse pointer, so touch
         and desktop rows are the same height rather than two densities. */
      className={cn(
        "px-3 py-3 align-middle",
        alignClass[resolved],
        (money || numeric) && "numeric",
        (money || nowrap) && "whitespace-nowrap",
        muted && "text-muted-foreground",
        className
      )}
      {...props}
    />
  )
}

const TableCaption = ({
  srOnly = false,
  className,
  ...props
}: React.ComponentProps<"caption"> & { srOnly?: boolean }) => (
  <caption
    data-slot="table-caption"
    className={cn(
      "caption-top px-3 py-2 text-start text-sm text-muted-foreground",
      srOnly && "sr-only",
      className
    )}
    {...props}
  />
)

/**
 * The select-all cell. 44px wide by construction (a 20px box inside px-3), so
 * the selection column is the same width in every table in the app.
 *
 * `checked` takes Radix's tri-state, because "some of the rows on this page"
 * is a real state a header box has to be able to show.
 */
const TableSelectHead = ({
  label,
  className,
  checked,
  onCheckedChange,
  ...props
}: React.ComponentProps<"th"> &
  Pick<
    React.ComponentProps<typeof Checkbox>,
    "checked" | "onCheckedChange"
  > & { label?: string }) => {
  const t = useTranslations("ui.table")

  return (
    <th
      scope="col"
      data-slot="table-select-head"
      className={cn("w-11 px-3 py-2 align-middle", className)}
      {...props}
    >
      <Checkbox
        checked={checked}
        onCheckedChange={onCheckedChange}
        aria-label={label ?? t("selectAll")}
      />
    </th>
  )
}

const TableSelectCell = ({
  label,
  className,
  checked,
  onCheckedChange,
  ...props
}: React.ComponentProps<"td"> &
  Pick<
    React.ComponentProps<typeof Checkbox>,
    "checked" | "onCheckedChange"
  > & {
  /** Name the row: "Select cheque 100482", never a bare "Select". */
  label?: string
}) => {
  const t = useTranslations("ui.table")

  return (
    <td
      data-slot="table-select-cell"
      className={cn("w-11 px-3 py-3 align-middle", className)}
      {...props}
    >
      <Checkbox
        checked={checked}
        onCheckedChange={onCheckedChange}
        aria-label={label ?? t("selectRow")}
      />
    </td>
  )
}

const TableActionsHead = ({
  label,
  className,
  ...props
}: React.ComponentProps<"th"> & { label?: string }) => {
  const t = useTranslations("ui.table")

  return (
    <th
      scope="col"
      data-slot="table-actions-head"
      className={cn("w-12 px-3 py-2", className)}
      {...props}
    >
      <span className="sr-only">{label ?? t("rowActions")}</span>
    </th>
  )
}

/**
 * The row-actions cell, at the row's inline end.
 *
 * Quiet until wanted, and never HIDDEN: opacity-0 keeps the control in the
 * layout, in the accessibility tree and in the tab order, so it appears the
 * moment a keyboard reaches it (group-focus-within) and stays while its menu is
 * open. Reveal-on-hover alone would make these actions unreachable for anyone
 * not using a mouse, which is why the coarse-pointer branch shows them
 * outright — a phone has no hover to reveal anything with.
 */
const TableActionsCell = ({
  className,
  children,
  ...props
}: React.ComponentProps<"td">) => (
  <td
    data-slot="table-actions-cell"
    className={cn("px-3 py-3 text-end align-middle", className)}
    {...props}
  >
    <div className="inline-flex items-center justify-end gap-1 opacity-0 transition-opacity duration-150 group-hover/row:opacity-100 group-focus-within/row:opacity-100 has-data-[state=open]:opacity-100 pointer-coarse:opacity-100">
      {children}
    </div>
  </td>
)

/**
 * The empty table. It renders its own tbody, so a list writes either
 * <TableBody> or <TableEmpty> and the table's shape — its head, its column
 * widths, its border — never changes underneath the reader.
 *
 * `variant` is required thinking, not decoration: see empty-state.tsx. A
 * filtered-empty that says "no tenants yet" is how a person concludes their
 * data has been lost.
 */
const TableEmpty = ({
  colSpan,
  title,
  body,
  action,
  variant = "empty",
  className,
}: {
  colSpan: number
  title: string
  body?: string
  action?: React.ReactNode
  variant?: "empty" | "filtered"
  className?: string
}) => (
  <tbody data-slot="table-empty">
    <tr>
      <td colSpan={colSpan} className={cn("p-0", className)}>
        <EmptyState
          bare
          variant={variant}
          title={title}
          body={body}
          action={action}
        />
      </td>
    </tr>
  </tbody>
)

export {
  Table,
  TableHeader,
  TableBody,
  TableFooter,
  TableRow,
  TableHead,
  TableCell,
  TableCaption,
  TableSelectHead,
  TableSelectCell,
  TableActionsHead,
  TableActionsCell,
  TableEmpty,
}
