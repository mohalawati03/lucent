import { SortHeader } from "@/components/shared/sortable-header"
import { TableScroller } from "@/components/shared/table-scroller"
import { cn } from "@/lib/utils"
import { defaultReportDir } from "@/lib/reports/sort"
import type { ReportCell, ReportModel } from "@/lib/reports/model"

/**
 * The on-screen rendering of a report (§8.9, §12): the key figures first, then a
 * dense table per section with a sticky header, tabular figures and a totals row
 * ruled off at the foot. It draws the same neutral ReportModel the PDF and the
 * Excel export draw, so what the office reads on screen is exactly what it
 * downloads, totals and all. Presentational only; the page loads the model and
 * gates the role.
 *
 * Every surface here is the founder's borderless plane (note 8: no card in the
 * workspace wears a border). The key figures are white planes parted by the
 * warm canvas — they used to share one bordered grid with hairline gaps — and
 * the table sits on the same `plane` surface every collection page's table now
 * wears (shared/table-scroller.tsx), with the quiet transparent header and the
 * hairline row rules of ui/table.tsx instead of the retired tinted band and
 * bordered box. Rules WITHIN the table (hairlines between rows, the heavy rule
 * over the totals) stay: they are the ledger's own ink, not a card's border.
 */

const cellClass = (align: "start" | "end", muted: boolean, numeric: boolean) =>
  cn(
    "px-3 py-2 align-top",
    align === "end" ? "text-end" : "text-start",
    numeric && "numeric",
    muted && "text-muted-foreground"
  )

const isNumeric = (cell: ReportCell) => typeof cell.num === "number"

const Table = ({ section }: { section: ReportModel["sections"][number] }) => {
  if (section.rows.length === 0) {
    return (
      /* An empty section is a plane too, not a dashed placeholder box: the
         dashed border was the last card border on this page (note 8). */
      <p className="rounded-card bg-card px-6 py-8 text-center text-sm text-muted-foreground">
        {section.emptyText}
      </p>
    )
  }
  return (
    /* The founder's plane, exactly as ui/table.tsx mounts it: 27px radius, no
       border, Porcelain behind the rows (which is also what keeps the stuck
       header opaque — responsive.css paints a stuck th with the table's own
       surface). stickyHeader gives the scroller its bounded viewport, so the
       sticky classes the thead used to carry — inert without one — are gone
       with the grey band they painted. */
    <TableScroller surface="plane" stickyHeader className="bg-card max-xl:overflow-x-auto">
      <table className="w-full min-w-[48rem] border-collapse text-sm">
        <thead className="border-b border-hairline bg-transparent text-xs text-muted-foreground">
          <tr>
            {/* Every report column is clickable (phase 6, B4). SortHeader renders
                the <th> itself with the same px-3 py-2 the plain headings carried,
                so the affordance costs no row height (§12). The order is applied
                on the server inside loadReportModel, which is also what the PDF
                and the workbook are built from. */}
            {section.columns.map((col, i) => (
              <SortHeader
                key={i}
                field={String(i)}
                label={col.label}
                align={col.align}
                defaultDir={defaultReportDir(col.align)}
                drop={[]}
              />
            ))}
          </tr>
        </thead>
        <tbody>
          {section.rows.map((row, ri) => (
            /* The app's row language (ui/table.tsx): a hairline per row and the
               exact hover class interaction.css keys the amplified wash and the
               start-edge brand accent off. */
            <tr key={ri} className="border-b border-hairline last:border-0 hover:bg-accent/50">
              {row.map((cell, ci) => (
                <td
                  key={ci}
                  className={cellClass(section.columns[ci].align, !!cell.muted, isNumeric(cell))}
                >
                  {cell.text}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
        {section.total && (
          <tfoot>
            <tr className="border-t-2 border-foreground/70 font-semibold">
              {section.total.map((cell, ci) => (
                <td
                  key={ci}
                  className={cn(
                    "px-3 py-2",
                    section.columns[ci].align === "end" ? "text-end" : "text-start",
                    isNumeric(cell) && "numeric"
                  )}
                >
                  {cell.text}
                </td>
              ))}
            </tr>
          </tfoot>
        )}
      </table>
    </TableScroller>
  )
}

export const ReportView = ({ model }: { model: ReportModel }) => (
  <div className="flex flex-col gap-6">
    {model.keyFigures.length > 0 && (
      /* The report's headline figures as the summary band's own planes: white,
         borderless, parted by the canvas in the 12px gutter, at the DashCard's
         p-5 — the bordered gap-px grid this used to be was the reports page's
         loudest surviving border (note 8). The overview's type exactly (note
         65): a quiet 2xs tertiary label over an ink figure at the stat card's
         weight, tabular digits and all, so a figure reads the same here as it
         does on the dashboard. */
      <dl className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {model.keyFigures.map((figure, i) => (
          <div key={i} className="flex min-w-0 flex-col rounded-card bg-card p-5">
            <dt className="text-2xs font-medium text-tertiary-foreground">
              {figure.label}
            </dt>
            <dd className="numeric pt-1 text-2xl font-medium text-foreground tabular-nums">
              {figure.value}
            </dd>
          </div>
        ))}
      </dl>
    )}

    {model.sections.map((section, i) => (
      <section key={i} className="flex flex-col gap-2">
        {section.heading && (
          /* The same quiet 2xs tertiary label the overview's corners wear
             (note 65), in place of the caps band this heading used to be. */
          <h2 className="px-1 text-2xs font-medium text-tertiary-foreground">
            {section.heading}
          </h2>
        )}
        <Table section={section} />
      </section>
    ))}

    {model.note && (
      <p className="px-1 text-2xs text-tertiary-foreground">{model.note}</p>
    )}
  </div>
)
