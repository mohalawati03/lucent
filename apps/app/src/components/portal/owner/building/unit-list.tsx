import { getTranslations } from "next-intl/server"

import type { VariantProps } from "class-variance-authority"

import { Badge, type badgeVariants } from "@/components/ui/badge"
import {
  Table,
  TableBody,
  TableCell,
  TableEmpty,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table"
import type { Locale } from "@/i18n/config"
import { displayName, formatDate, formatMoney } from "@/lib/format"

import type { OwnerBuildingUnit } from "./building-data"

type Variant = NonNullable<VariantProps<typeof badgeVariants>["variant"]>

/** unit status → tone. Occupied reads settled, vacant reads as awaiting income,
 *  the rest stay quiet. Never follows the office brand (§6, §12). */
const unitVariant = (status: string): Variant => {
  switch (status) {
    case "occupied":
      return "cleared"
    case "vacant":
      return "pending"
    default:
      // reserved, maintenance
      return "outline"
  }
}

const frequencyKey: Record<string, string> = {
  monthly: "monthly",
  quarterly: "quarterly",
  semi_annual: "semiAnnual",
  annual: "annual",
  hourly: "hourly",
  daily: "daily",
  weekly: "weekly",
}

/**
 * The unit list (§9): who is renting, at what rent, until when — now as the
 * office's own register rather than a stack of portal cards. `ui/table` on the
 * borderless plane, hairline rows, money to the inline end with tabular figures,
 * the last row closing on the surface's curve.
 *
 * The rent shown is the FULL contract rent — a fact of the tenancy, not the
 * owner's income (§9). It is the one money figure on a part-owner's screen that
 * is NOT share-adjusted, so the COLUMN HEADING itself says so ("Unit rent
 * (full)"): a 25% owner must not read it as their quarter. The two tenant name
 * columns are the only tenant data the view exposes (§15 PII minimisation).
 *
 * ── three columns, because it is read on a phone ────────────────────────────
 * Nothing here steps out below md, because there is nothing here to spare: at
 * 360px the register still has to answer "which unit, who, how much". So the
 * two facts that would have been a fourth and fifth column ride as the SECOND
 * LINE of the cell they belong to — the status under the unit number, the end
 * date under the tenant — which is the same primary-over-quiet-line cell the
 * office's own payments table uses for its unit column. The tenant's name is
 * the only thing allowed to clip, with the whole of it on `title`.
 */
export const UnitList = async ({
  units,
  locale,
}: {
  units: OwnerBuildingUnit[]
  locale: Locale
}) => {
  const t = await getTranslations("portal.owner.building")
  const tStatus = await getTranslations("property.units.status")

  return (
    <Table label={t("units.heading")} surface="plane">
      <TableHeader>
        <TableRow interactive={false}>
          <TableHead className="md:w-[8.5rem]">{t("units.cols.unit")}</TableHead>
          <TableHead>{t("units.cols.tenant")}</TableHead>
          {/* align rather than `money`: the heading is a sentence with a
              parenthesis in it, and `money`'s nowrap would widen the column
              past what a 360px screen has to give. */}
          <TableHead align="end" className="md:w-44">
            {t("units.rentFull")}
          </TableHead>
        </TableRow>
      </TableHeader>

      {units.length === 0 ? (
        <TableEmpty
          colSpan={3}
          title={t("units.emptyTitle")}
          body={t("units.emptyBody")}
        />
      ) : (
        <TableBody>
          {units.map((unit) => {
            const tenant = displayName(unit.tenantNameEn, unit.tenantNameAr, locale)
            return (
              <TableRow key={unit.unitId}>
                <TableCell>
                  <span className="numeric block font-medium text-foreground">
                    {t("units.unitLabel", { number: unit.unitNumber })}
                  </span>
                  <Badge variant={unitVariant(unit.status)} className="mt-1">
                    {tStatus(unit.status)}
                  </Badge>
                </TableCell>
                <TableCell className="min-w-0">
                  <span
                    dir="auto"
                    title={tenant || undefined}
                    className="block truncate"
                  >
                    {tenant || (
                      <span className="text-muted-foreground">
                        {t("units.vacantTenant")}
                      </span>
                    )}
                  </span>
                  {unit.contractEndDate && (
                    <span className="numeric block truncate text-xs text-muted-foreground">
                      {t("units.untilValue", {
                        date: formatDate(unit.contractEndDate, locale),
                      })}
                    </span>
                  )}
                </TableCell>
                {/* numeric + end, not `money`: the figure itself must never
                    break, but the frequency after it may fall to a second line
                    on a narrow screen rather than forcing the column wider. */}
                <TableCell numeric align="end">
                  {unit.rentBaisa === null ? (
                    "–"
                  ) : (
                    <>
                      <span className="whitespace-nowrap">
                        {formatMoney(unit.rentBaisa, locale)}
                      </span>
                      {unit.paymentFrequency && (
                        <span className="ps-1 text-xs font-normal whitespace-nowrap text-muted-foreground">
                          {t(
                            `frequency.${frequencyKey[unit.paymentFrequency] ?? "monthly"}`
                          )}
                        </span>
                      )}
                    </>
                  )}
                </TableCell>
              </TableRow>
            )
          })}
        </TableBody>
      )}
    </Table>
  )
}
