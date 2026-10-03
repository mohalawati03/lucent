"use client"

import { useEffect, useMemo, useState } from "react"
import { useLocale, useTranslations } from "next-intl"

import { Button } from "@/components/ui/button"
import type { Locale } from "@/i18n/config"
import { formatNumber } from "@/lib/format"
import {
  BUILDING_KINDS,
  MAP_QUALITIES,
  MAP_STATUSES,
  OFFERS,
  type MapFilters,
  type MapStatus,
  type PlaceRow,
} from "@/lib/map/types"

import { MapSheet } from "./map-sheet"
import { ChoiceChip, StatusDot } from "./status-ui"

const toggle = <T,>(list: T[] | undefined, value: T): T[] | undefined => {
  const set = new Set(list ?? [])
  if (set.has(value)) set.delete(value)
  else set.add(value)
  return set.size > 0 ? [...set] : undefined
}

/** How many filters are on, for the badge on the filter button. */
export const activeFilterCount = (f: MapFilters): number =>
  (f.status?.length ? 1 : 0) +
  (f.quality?.length ? 1 : 0) +
  (f.offers?.length ? 1 : 0) +
  (f.kind?.length ? 1 : 0) +
  (f.governorate ? 1 : 0) +
  (f.wilayat ? 1 : 0) +
  (f.area ? 1 : 0) +
  (f.has_shops ? 1 : 0) +
  (f.has_phone ? 1 : 0) +
  (f.units_min !== undefined || f.units_max !== undefined ? 1 : 0) +
  (f.needs_review ? 1 : 0) +
  (f.overdue ? 1 : 0) +
  (f.offices === false ? 1 : 0)

/**
 * FILTERS (founder brief §4): every one multi-select or a switch, remembered
 * on the phone between sessions. Heather (no number yet) and Dusty (a number,
 * not yet called) are the first two chips, each with how many are in view —
 * they are the map's two to-do lists.
 */
export function FiltersPanel({
  filters,
  onChange,
  onClose,
  statusCounts,
}: {
  filters: MapFilters
  onChange: (f: MapFilters) => void
  onClose: () => void
  statusCounts: Partial<Record<MapStatus, number>>
}) {
  const t = useTranslations("admin.map")
  const locale = useLocale() as Locale
  const [places, setPlaces] = useState<PlaceRow[]>([])

  useEffect(() => {
    let live = true
    fetch("/admin/map/api/places")
      .then((r) => (r.ok ? r.json() : []))
      .then((rows: PlaceRow[]) => {
        if (live) setPlaces(rows)
      })
      .catch(() => undefined)
    return () => {
      live = false
    }
  }, [])

  const governorates = useMemo(
    () => [...new Set(places.map((p) => p.governorate).filter((v): v is string => Boolean(v)))].sort(),
    [places]
  )
  const wilayats = useMemo(
    () =>
      [
        ...new Set(
          places
            .filter((p) => !filters.governorate || p.governorate === filters.governorate)
            .map((p) => p.wilayat)
            .filter((v): v is string => Boolean(v))
        ),
      ].sort(),
    [places, filters.governorate]
  )
  const areas = useMemo(
    () =>
      [
        ...new Set(
          places
            .filter((p) => (!filters.governorate || p.governorate === filters.governorate) && (!filters.wilayat || p.wilayat === filters.wilayat))
            .map((p) => p.area)
            .filter((v): v is string => Boolean(v))
        ),
      ].sort(),
    [places, filters.governorate, filters.wilayat]
  )

  const set = (patch: Partial<MapFilters>) => onChange({ ...filters, ...patch })
  const select =
    "w-full rounded-xl border border-input bg-card px-3 py-2.5 text-[15px] outline-none focus-visible:ring-2 focus-visible:ring-ring"

  return (
    <MapSheet
      open
      tall
      onClose={onClose}
      title={t("filters.title")}
      footer={
        <div className="flex gap-2">
          <Button type="button" variant="secondary" className="flex-1" onClick={() => onChange({})}>
            {t("filters.clear")}
          </Button>
          <Button type="button" className="flex-1" onClick={onClose}>
            {t("filters.done")}
          </Button>
        </div>
      }
    >
      <div className="flex flex-col gap-5 pt-1">
        <section className="flex flex-col gap-2">
          <h3 className="text-sm font-semibold">{t("filters.status")}</h3>
          <div className="flex flex-wrap gap-2">
            {MAP_STATUSES.map((s) => (
              <ChoiceChip key={s} selected={filters.status?.includes(s) ?? false} onClick={() => set({ status: toggle(filters.status, s) })} className="min-h-10 px-3 text-sm">
                <StatusDot status={s} />
                {t(`status.${s}`)}
                {statusCounts[s] ? (
                  <span className="tabular-nums opacity-70">{formatNumber(statusCounts[s] ?? 0, locale, 0)}</span>
                ) : null}
              </ChoiceChip>
            ))}
          </div>
        </section>

        <section className="flex flex-col gap-2">
          <h3 className="text-sm font-semibold">{t("filters.quick")}</h3>
          <div className="flex flex-wrap gap-2">
            <ChoiceChip selected={filters.has_phone === true} onClick={() => set({ has_phone: filters.has_phone ? undefined : true })}>
              {t("filters.hasPhone")}
            </ChoiceChip>
            <ChoiceChip selected={filters.has_shops === true} onClick={() => set({ has_shops: filters.has_shops ? undefined : true })}>
              {t("filters.hasShops")}
            </ChoiceChip>
            <ChoiceChip selected={filters.needs_review === true} onClick={() => set({ needs_review: filters.needs_review ? undefined : true })}>
              {t("filters.needsReview")}
            </ChoiceChip>
            <ChoiceChip selected={filters.overdue === true} onClick={() => set({ overdue: filters.overdue ? undefined : true })}>
              {t("filters.overdue")}
            </ChoiceChip>
            <ChoiceChip selected={filters.offices === false} onClick={() => set({ offices: filters.offices === false ? undefined : false })}>
              {t("filters.hideOffices")}
            </ChoiceChip>
          </div>
        </section>

        <section className="flex flex-col gap-2">
          <h3 className="text-sm font-semibold">{t("filters.quality")}</h3>
          <div className="flex flex-wrap gap-2">
            {MAP_QUALITIES.map((q) => (
              <ChoiceChip key={q} selected={filters.quality?.includes(q) ?? false} onClick={() => set({ quality: toggle(filters.quality, q) })} className="min-h-10 px-3 text-sm">
                {t(`quality.${q}`)}
              </ChoiceChip>
            ))}
          </div>
        </section>

        <section className="flex flex-col gap-2">
          <h3 className="text-sm font-semibold">{t("filters.offers")}</h3>
          <div className="flex flex-wrap gap-2">
            {OFFERS.map((o) => (
              <ChoiceChip key={o} selected={filters.offers?.includes(o) ?? false} onClick={() => set({ offers: toggle(filters.offers, o) })} className="min-h-10 px-3 text-sm">
                {t(`offers.${o}`)}
              </ChoiceChip>
            ))}
          </div>
        </section>

        <section className="flex flex-col gap-2">
          <h3 className="text-sm font-semibold">{t("filters.kind")}</h3>
          <div className="flex flex-wrap gap-2">
            {BUILDING_KINDS.map((k) => (
              <ChoiceChip key={k} selected={filters.kind?.includes(k) ?? false} onClick={() => set({ kind: toggle(filters.kind, k) })} className="min-h-10 px-3 text-sm">
                {t(`kind.${k}`)}
              </ChoiceChip>
            ))}
          </div>
        </section>

        <section className="flex flex-col gap-2">
          <h3 className="text-sm font-semibold">{t("filters.place")}</h3>
          <select
            className={select}
            value={filters.governorate ?? ""}
            onChange={(e) => set({ governorate: e.target.value || undefined, wilayat: undefined, area: undefined })}
            aria-label={t("fields.governorate")}
          >
            <option value="">{t("filters.anyGovernorate")}</option>
            {governorates.map((g) => (
              <option key={g} value={g}>
                {g}
              </option>
            ))}
          </select>
          <select
            className={select}
            value={filters.wilayat ?? ""}
            onChange={(e) => set({ wilayat: e.target.value || undefined, area: undefined })}
            aria-label={t("fields.wilayat")}
          >
            <option value="">{t("filters.anyWilayat")}</option>
            {wilayats.map((w) => (
              <option key={w} value={w}>
                {w}
              </option>
            ))}
          </select>
          <select
            className={select}
            value={filters.area ?? ""}
            onChange={(e) => set({ area: e.target.value || undefined })}
            aria-label={t("fields.area")}
          >
            <option value="">{t("filters.anyArea")}</option>
            {areas.map((a) => (
              <option key={a} value={a}>
                {a}
              </option>
            ))}
          </select>
        </section>

        <section className="flex flex-col gap-2">
          <h3 className="text-sm font-semibold">{t("filters.units")}</h3>
          <div className="flex items-center gap-2" dir="ltr">
            <input
              inputMode="numeric"
              className={select}
              placeholder={t("filters.min")}
              value={filters.units_min ?? ""}
              onChange={(e) => {
                const n = Number(e.target.value.replace(/\D/g, ""))
                set({ units_min: e.target.value === "" || !Number.isFinite(n) ? undefined : n })
              }}
            />
            <span className="text-muted-foreground">–</span>
            <input
              inputMode="numeric"
              className={select}
              placeholder={t("filters.max")}
              value={filters.units_max ?? ""}
              onChange={(e) => {
                const n = Number(e.target.value.replace(/\D/g, ""))
                set({ units_max: e.target.value === "" || !Number.isFinite(n) ? undefined : n })
              }}
            />
          </div>
        </section>
      </div>
    </MapSheet>
  )
}
