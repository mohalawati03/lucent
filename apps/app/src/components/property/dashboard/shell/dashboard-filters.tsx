"use client"

import { useTranslations } from "next-intl"

import { useSetParam } from "@/components/shared/use-set-param"
import { CONTROL_TRIGGER } from "@/components/ui/control"
import { Label } from "@/components/ui/label"
import { SelectMenu } from "@/components/ui/select-menu"

import { DASHBOARD_PERIODS, type DashboardPeriod } from "./period"

/**
 * The dashboard's global filters (§8.1): a building and a date range. Nothing
 * about what they DO has changed — they still only rewrite the query string and
 * let the page re-fetch, so the filtering stays on the server (§13) and no
 * dataset is ever loaded into the browser. The date range is still a preset
 * rather than two raw date fields, so the office never has to reason about
 * month boundaries.
 *
 * What changed is the shape: the Figma puts its one filter in a small white
 * control with a hairline edge and the design's 8px radius, so that is what
 * these two are now, sitting on one line rather than stacked over captions. The
 * captions survive as labels for screen readers — a control that says "This
 * month" tells a sighted reader what it is, and tells a screen reader nothing.
 */

/**
 * "All buildings" cannot be the empty string in the menu: Radix reads "" as
 * "nothing chosen" and would render the placeholder instead of the label. So the
 * unfiltered state carries this sentinel in the control and is translated back
 * to "" — which `useSetParam` deletes — on the way to the URL. Building ids are
 * UUIDs, so the sentinel can never collide with one.
 */
const ALL_BUILDINGS = "all"

export const DashboardFilters = ({
  buildings,
  building,
  period,
}: {
  buildings: { id: string; name: string }[]
  building: string
  period: DashboardPeriod
}) => {
  const t = useTranslations("property.dashboard.filters")
  // Race-safe query-string writer: two quick changes accumulate instead of the
  // second silently dropping the first (see useSetParam).
  const { setParam } = useSetParam()

  /* The one control skin (components/ui/control): the row above the cards
     reads as ONE family of controls, not three inventions. Intrinsic width,
     but never wider than the row — a long building name truncates inside the
     control rather than overflowing a phone. */
  const triggerClass = CONTROL_TRIGGER

  return (
    <div className="flex flex-wrap items-center gap-3">
      <Label htmlFor="dash-period" className="sr-only">
        {t("period")}
      </Label>
      <SelectMenu
        id="dash-period"
        value={period}
        onValueChange={(value) => setParam("period", value)}
        options={DASHBOARD_PERIODS.map((value) => ({
          value,
          label: t(`periods.${value}`),
        }))}
        className={triggerClass}
      />

      {buildings.length > 0 && (
        <>
          <Label htmlFor="dash-building" className="sr-only">
            {t("building")}
          </Label>
          <SelectMenu
            id="dash-building"
            value={building || ALL_BUILDINGS}
            onValueChange={(value) =>
              setParam("building", value === ALL_BUILDINGS ? "" : value)
            }
            options={[
              { value: ALL_BUILDINGS, label: t("allBuildings") },
              ...buildings.map((b) => ({ value: b.id, label: b.name })),
            ]}
            className={triggerClass}
          />
        </>
      )}
    </div>
  )
}
