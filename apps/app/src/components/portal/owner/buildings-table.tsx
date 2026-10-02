import Link from "next/link"
import { getTranslations } from "next-intl/server"

import type { PortalBuilding } from "@/lib/portal/owner-context"
import { Badge } from "@/components/ui/badge"
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table"
import type { Locale } from "@/i18n/config"
import { displayName, formatMoney, formatPercent } from "@/lib/format"

/**
 * THE PORTFOLIO, as the office's own register.
 *
 * This was a stack of bespoke cards — one card per building, its own hover, its
 * own three-fact grid — which is the shape the portal reached for when it had no
 * table language to borrow. It has one now: `ui/table` on the borderless
 * `plane`, hairline rows, the name a brand-ink link at the inline start, money
 * to the inline end with tabular figures, and the last row closing on the
 * surface's own curve (shared/table-scroller.tsx clips it). A landlord and the
 * manager who supports them now read the same object.
 *
 * ── what the row is allowed to say (§9) ─────────────────────────────────────
 * The split of what is and is not share-adjusted is the heart of §9, and the
 * columns make it visible. UNITS and OCCUPANCY are facts about the BUILDING and
 * are shown whole — a building is a building. INCOME is the landlord's own and
 * arrives already multiplied by their share from owner_portal_monthly; the SHARE
 * column beside it states which share that was, so the figure is legible rather
 * than mysterious. No arithmetic happens here.
 *
 * ── it fits at 360px, it does not pan (founder note 6) ──────────────────────
 * Occupancy is the one column allowed to step out below md: it is the row's
 * least urgent fact and the drill-down states it in full, as units / occupied /
 * vacant on the building's own header. Name, share and income never leave, and
 * the name truncates with its full text on `title` rather than widening the
 * page.
 */
export const BuildingsTable = async ({
  buildings,
  incomeByBuilding,
  locale,
}: {
  buildings: PortalBuilding[]
  /** buildingId → this month's collected income, already the owner's share. */
  incomeByBuilding: Map<string, number>
  locale: Locale
}) => {
  const t = await getTranslations("portal.owner.portfolio")

  return (
    <Table label={t("buildingsHeading")} surface="plane">
      <TableHeader>
        <TableRow interactive={false}>
          <TableHead>{t("cols.building")}</TableHead>
          <TableHead money className="md:w-24">
            {t("cols.share")}
          </TableHead>
          <TableHead money className="md:w-28 max-md:hidden">
            {t("cols.occupancy")}
          </TableHead>
          <TableHead money className="md:w-40">
            {t("cols.income")}
          </TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {buildings.map((building) => {
          const name = displayName(building.nameEn, building.nameAr, locale)
          const address = displayName(building.addressEn, building.addressAr, locale)
          return (
            <TableRow key={building.buildingId}>
              <TableCell className="min-w-0">
                <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                  <Link
                    href={`/owner/${building.buildingId}`}
                    dir="auto"
                    className="min-w-0 truncate font-medium text-brand-ink hover:underline"
                    title={name}
                  >
                    {name}
                  </Link>
                  {building.isPrimary && (
                    <Badge variant="outline">{t("primary")}</Badge>
                  )}
                </div>
                {address && (
                  <span
                    dir="auto"
                    title={address}
                    className="block truncate text-xs text-muted-foreground"
                  >
                    {address}
                  </span>
                )}
              </TableCell>
              <TableCell money>
                {/* A landlord who holds units here, not the building (0057). */}
                {building.unitsHeld != null
                  ? t("unitsHeld", { n: building.unitsHeld })
                  : formatPercent(building.sharePercent, locale)}
              </TableCell>
              <TableCell money className="max-md:hidden">
                {`${building.occupiedUnits}/${building.totalUnits}`}
              </TableCell>
              <TableCell money>
                {formatMoney(incomeByBuilding.get(building.buildingId) ?? 0, locale)}
              </TableCell>
            </TableRow>
          )
        })}
      </TableBody>
    </Table>
  )
}
