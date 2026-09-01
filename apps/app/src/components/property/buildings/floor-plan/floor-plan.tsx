import Link from "next/link"
import { getTranslations } from "next-intl/server"
import {
  CircleAlertIcon,
  CircleUserRoundIcon,
  ClockIcon,
  DoorClosedIcon,
  DoorOpenIcon,
  TriangleAlertIcon,
  WrenchIcon,
} from "lucide-react"

import type { Locale } from "@/i18n/config"
import { cn } from "@/lib/utils"
import { formatDate, formatMoney } from "@/lib/format"
import type { UnitStatus } from "@/components/property/units/schema"
import { RecordCard, RecordCardHeader } from "@/components/shared/record-card"
import { Segmented, SegmentedItem } from "@/components/ui/segmented"

import { groupByFloor, type FloorPlanUnit, type PaymentState } from "./floor-plan-data"

export type FloorPlanView = "occupancy" | "payments"

/**
 * The building's units, floors stacked, in the one screen a client shows other
 * people (§8.4.1). It carries the brand, so its rule is restraint: the grid is
 * quiet monochrome, and colour appears only where something needs attention. A
 * building in order looks calm and nearly colourless.
 *
 * Every state is told three ways at once — fill, border weight, and an icon —
 * never hue alone, because roughly 8% of this product's mostly-male users have a
 * colour vision deficiency (§8.4.1). The status word is in each unit's aria-label
 * and in its tooltip as plain text, so the meaning survives for a reader who
 * cannot separate the colours or cannot see them at all.
 *
 * A server component: the view toggle and the floor filter are URL params (the
 * same ?status= pattern the units and cheques lists already use), the tooltip is
 * CSS on hover and keyboard focus, and the Payments state is never fetched for,
 * nor shipped to, a staff viewer. No client JavaScript, and motion stays at zero.
 */

const OCCUPANCY_ICON: Record<UnitStatus, typeof DoorOpenIcon> = {
  occupied: CircleUserRoundIcon,
  vacant: DoorOpenIcon,
  reserved: DoorClosedIcon,
  maintenance: WrenchIcon,
}

const PAYMENT_ICON: Record<PaymentState, typeof DoorOpenIcon> = {
  vacant: DoorOpenIcon,
  current: CircleUserRoundIcon,
  dueSoon: ClockIcon,
  overdue: CircleAlertIcon,
  bounced: TriangleAlertIcon,
}

/**
 * max-lg:shrink-0 (phase 2): below lg a cell keeps its natural width and the
 * row wraps instead — at phone width the flex row used to shrink cells to
 * min-w and clip longer unit numbers. lg+ keeps the exact previous behaviour.
 */
const cellBase =
  "group/cell relative flex min-h-14 min-w-20 max-lg:shrink-0 flex-col items-center justify-center gap-0.5 rounded-lg border px-2.5 py-2 text-center transition-colors duration-150 hover:z-20 focus-visible:z-20 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-card focus-visible:outline-none pointer-coarse:min-h-11"

/** The filled (let) tile. In light, bg-secondary sits within a hair of the page
 *  white, so the fill is a real ink tint there — still neutral, no status hue —
 *  while dark keeps the exact secondary lift it always had. */
const filledTile = "border-foreground/25 bg-foreground/5 dark:border-border dark:bg-secondary"

/** Occupancy fills: occupied filled neutral, vacant an outline, reserved a
 *  dashed outline, maintenance hatched. No status hue anywhere here. Light gets
 *  stronger neutral borders (foreground-alpha) so the four states separate on a
 *  white card; dark: restores the original border tone. */
const occupancyCell: Record<UnitStatus, string> = {
  occupied: `${filledTile} text-secondary-foreground hover:bg-accent`,
  vacant: "border-border bg-transparent text-muted-foreground hover:bg-accent",
  reserved:
    "border-dashed border-foreground/30 bg-transparent text-muted-foreground hover:bg-accent dark:border-border",
  maintenance: "border-foreground/30 text-muted-foreground hover:bg-accent dark:border-border",
}

/** Payments fills: current is plain neutral (nothing wrong, no colour); only
 *  overdue and bounced carry a mark — a thin status border and a corner dot —
 *  and due-soon is the lighter warning. Vacant stays an outline. */
const paymentCell: Record<PaymentState, string> = {
  vacant: "border-border bg-transparent text-muted-foreground hover:bg-accent",
  current: `${filledTile} text-secondary-foreground hover:bg-accent`,
  dueSoon:
    "border-dashed border-overdue/60 bg-foreground/5 text-secondary-foreground dark:bg-secondary",
  overdue: "border-2 border-overdue bg-foreground/5 text-secondary-foreground dark:bg-secondary",
  bounced: "border-2 border-bounced bg-foreground/5 text-secondary-foreground dark:bg-secondary",
}

/** The hatched maintenance fill: thin diagonal lines, mixed from the muted
 *  ink so they read on the light card (the raw border tone all but vanished
 *  there) yet stay quiet in dark. */
const hatchLine = "color-mix(in oklab, var(--muted-foreground) 40%, transparent)"
const hatchStyle = {
  backgroundImage: `repeating-linear-gradient(45deg, ${hatchLine} 0, ${hatchLine} 1px, transparent 1px, transparent 6px)`,
}

const floorLabelFor = (
  floor: number | null,
  t: Awaited<ReturnType<typeof getTranslations>>
): string => {
  if (floor === null) return t("floorUnassigned")
  if (floor === 0) return t("floorGround")
  if (floor < 0) return t("floorBasement", { n: Math.abs(floor) })
  return t("floor", { n: floor })
}

/** A stable query string for the toggle and floor links: view is written only
 *  when it is Payments (Occupancy is the default and stays out of the URL), and
 *  floor only when one is selected.
 *
 *  `tab` is the record page's section (§6.2). The plan lives on Overview, which
 *  is the default and stays out of the URL; a FLOOR label carries `tab=units`,
 *  because clicking a floor has always filtered the units list and that list is
 *  now the Units section. The hash went with the tabs — the sections are near
 *  the top of the page, so there is nothing left to jump to. */
const hrefFor = (
  buildingId: string,
  view: FloorPlanView,
  floor: number | null,
  tab?: "units"
): string => {
  const params = new URLSearchParams()
  if (tab) params.set("tab", tab)
  if (view === "payments") params.set("view", "payments")
  if (floor !== null) params.set("floor", String(floor))
  const query = params.toString()
  return `/buildings/${buildingId}${query ? `?${query}` : ""}`
}

const UnitCell = ({
  unit,
  view,
  locale,
  labels,
}: {
  unit: FloorPlanUnit
  view: FloorPlanView
  locale: Locale
  labels: {
    status: Record<UnitStatus, string>
    payment: Record<PaymentState, string>
    vacantTenant: string
    rent: string
    until: string
  }
}) => {
  const isPayments = view === "payments" && unit.payment !== null
  const payment = unit.payment ?? "vacant"
  const Icon = isPayments ? PAYMENT_ICON[payment] : OCCUPANCY_ICON[unit.status]
  const stateWord = isPayments ? labels.payment[payment] : labels.status[unit.status]
  // The corner dot is the attention mark of the Payments view, on overdue and
  // bounced only (§8.4.1). Due-soon is marked by its border, not a dot.
  const showDot = isPayments && (payment === "overdue" || payment === "bounced")

  const ariaLabel = `${unit.unit_number}, ${stateWord}${
    unit.tenantName ? `, ${unit.tenantName}` : ""
  }`

  return (
    <Link
      href={`/units/${unit.id}`}
      aria-label={ariaLabel}
      className={cn(cellBase, isPayments ? paymentCell[payment] : occupancyCell[unit.status])}
      style={!isPayments && unit.status === "maintenance" ? hatchStyle : undefined}
    >
      {showDot && (
        <span
          aria-hidden
          className={cn(
            "absolute end-1 top-1 size-2 rounded-full",
            payment === "bounced" ? "bg-bounced" : "bg-overdue"
          )}
        />
      )}
      <Icon aria-hidden className="size-3.5 opacity-70" />
      <span className="numeric text-sm font-medium">{unit.unit_number}</span>

      {/* Tooltip: plain text, revealed on hover and keyboard focus. */}
      <span
        role="tooltip"
        /* `start-1/2` is inset-inline-start, which is `right:50%` in Arabic —
           so the half-width nudge that centres the panel has to change sign
           with it, or the tooltip hangs a full width off the tile in RTL. */
        className="pointer-events-none absolute bottom-[calc(100%+0.375rem)] start-1/2 z-30 w-max max-w-52 -translate-x-1/2 scale-95 rounded-lg border border-border bg-popover px-2.5 py-1.5 text-start text-xs opacity-0 shadow-md transition-[opacity,transform] duration-150 group-hover/cell:scale-100 group-hover/cell:opacity-100 group-focus-visible/cell:scale-100 group-focus-visible/cell:opacity-100 motion-reduce:transition-none rtl:translate-x-1/2"
      >
        <span className="block font-medium text-foreground">
          {unit.tenantName ?? labels.vacantTenant}
        </span>
        <span className="mt-0.5 block text-muted-foreground">{stateWord}</span>
        {unit.rentBaisa != null && unit.rentBaisa > 0 && (
          <span className="numeric mt-0.5 block text-muted-foreground">
            {labels.rent}: {formatMoney(unit.rentBaisa, locale)}
          </span>
        )}
        {unit.contractEndDate && (
          <span className="numeric mt-0.5 block text-muted-foreground">
            {labels.until}: {formatDate(unit.contractEndDate, locale)}
          </span>
        )}
      </span>
    </Link>
  )
}

const LegendSwatch = ({ className, style }: { className: string; style?: React.CSSProperties }) => (
  <span className={cn("inline-block size-3.5 rounded-sm border align-middle", className)} style={style} />
)

export const FloorPlan = async ({
  buildingId,
  units,
  locale,
  view,
  canSeePayments,
  activeFloor,
}: {
  buildingId: string
  units: FloorPlanUnit[]
  locale: Locale
  view: FloorPlanView
  canSeePayments: boolean
  activeFloor: number | null
}) => {
  const t = await getTranslations("property.buildings.floorPlan")
  const tf = await getTranslations("property.units")

  const floors = groupByFloor(units)

  const labels = {
    status: {
      occupied: tf("status.occupied"),
      vacant: tf("status.vacant"),
      reserved: tf("status.reserved"),
      maintenance: tf("status.maintenance"),
    } as Record<UnitStatus, string>,
    payment: {
      vacant: t("payment.vacant"),
      current: t("payment.current"),
      dueSoon: t("payment.dueSoon"),
      overdue: t("payment.overdue"),
      bounced: t("payment.bounced"),
    } as Record<PaymentState, string>,
    vacantTenant: t("noTenant"),
    rent: t("rent"),
    until: t("until"),
  }

  return (
    // The plan is now a PLANE on the warm canvas, in the dashboard's card
    // geometry (27px, porcelain, 24px of padding), which is also what gives the
    // neutral tiles a white ground to separate against.
    <RecordCard as="section" id="floor-plan" className="scroll-mt-6">
      <RecordCardHeader
        title={t("title")}
        action={
          <Segmented aria-label={t("viewLabel")}>
            <SegmentedItem asChild aria-pressed={view === "occupancy"}>
              <Link href={hrefFor(buildingId, "occupancy", activeFloor)}>{t("occupancy")}</Link>
            </SegmentedItem>
            {canSeePayments && (
              <SegmentedItem asChild aria-pressed={view === "payments"}>
                <Link href={hrefFor(buildingId, "payments", activeFloor)}>{t("payments")}</Link>
              </SegmentedItem>
            )}
          </Segmented>
        }
      />

      {/* Legend, plain text beside each mark (§8.4.1, never hue alone). */}
      <ul className="-mt-2 flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs text-tertiary-foreground">
        {view === "occupancy" ? (
          <>
            <li className="flex items-center gap-1.5">
              <LegendSwatch className={filledTile} /> {labels.status.occupied}
            </li>
            <li className="flex items-center gap-1.5">
              <LegendSwatch className="border-border bg-transparent" /> {labels.status.vacant}
            </li>
            <li className="flex items-center gap-1.5">
              <LegendSwatch className="border-dashed border-foreground/30 bg-transparent dark:border-border" />{" "}
              {labels.status.reserved}
            </li>
            <li className="flex items-center gap-1.5">
              <LegendSwatch className="border-foreground/30 dark:border-border" style={hatchStyle} />{" "}
              {labels.status.maintenance}
            </li>
          </>
        ) : (
          <>
            <li className="flex items-center gap-1.5">
              <LegendSwatch className={filledTile} /> {labels.payment.current}
            </li>
            <li className="flex items-center gap-1.5">
              <LegendSwatch className="border-dashed border-overdue/60 bg-foreground/5 dark:bg-secondary" />{" "}
              {labels.payment.dueSoon}
            </li>
            <li className="flex items-center gap-1.5">
              <LegendSwatch className="border-2 border-overdue bg-foreground/5 dark:bg-secondary" />{" "}
              {labels.payment.overdue}
            </li>
            <li className="flex items-center gap-1.5">
              <LegendSwatch className="border-2 border-bounced bg-foreground/5 dark:bg-secondary" />{" "}
              {labels.payment.bounced}
            </li>
            <li className="flex items-center gap-1.5">
              <LegendSwatch className="border-border bg-transparent" /> {labels.payment.vacant}
            </li>
          </>
        )}
      </ul>

      {/* Floors stack, one row of tiles each, parted by a hairline so a tall
          building reads as storeys rather than as one field of blocks. */}
      <div className="flex flex-col">
        {floors.map((group) => {
          const isActive = group.floor === activeFloor
          const label = floorLabelFor(group.floor, t)
          // The floor label filters the units list to that floor — which now
          // lives in the Units section; clicking the active floor clears it.
          const floorHref =
            group.floor === null
              ? undefined
              : hrefFor(buildingId, view, isActive ? null : group.floor, "units")

          return (
            <div
              key={group.floor ?? "unassigned"}
              className="flex flex-col gap-2 border-t border-hairline py-3 first:border-0 first:pt-0 last:pb-0 sm:flex-row sm:items-start sm:gap-4"
            >
              {floorHref ? (
                <Link
                  href={floorHref}
                  aria-pressed={isActive}
                  className={cn(
                    "numeric inline-flex h-9 shrink-0 items-center rounded-chip px-2.5 text-sm font-medium transition-colors duration-150 sm:w-24 pointer-coarse:min-h-11",
                    isActive
                      ? "bg-brand-wash text-brand-ink"
                      : "text-muted-foreground hover:bg-accent hover:text-foreground"
                  )}
                >
                  {label}
                </Link>
              ) : (
                <span className="numeric inline-flex h-9 shrink-0 items-center px-2.5 text-sm font-medium text-tertiary-foreground sm:w-24">
                  {label}
                </span>
              )}
              <div className="flex flex-1 flex-wrap gap-2">
                {group.units.map((unit) => (
                  <UnitCell
                    key={unit.id}
                    unit={unit}
                    view={view}
                    locale={locale}
                    labels={labels}
                  />
                ))}
              </div>
            </div>
          )
        })}
      </div>
    </RecordCard>
  )
}
