"use client"

import { useCallback, useEffect, useMemo, useRef, useState, useTransition } from "react"
import { useTranslations } from "next-intl"
import { toast } from "sonner"

import { Button } from "@/components/ui/button"
import { Modal } from "@/components/ui/modal"
import { Textarea } from "@/components/ui/textarea"
import type { Locale } from "@/i18n/config"
import { formatMoney } from "@/lib/format"
import { AVAILABILITY, type Availability } from "@/lib/sales/vocab"
import { cn } from "@/lib/utils"

import { AVAILABILITY_SWATCH } from "./availability-control"
import { loadGrid, moveUnit, type GridSnapshot, type GridUnit } from "./grid-actions"

/** How often the grid asks again: a move on the other side shows within seconds. */
const REFRESH_MS = 6000

/**
 * THE SHARED AVAILABILITY GRID (the website's /developers page: "A live
 * availability grid for every unit: available, reserved, sold. The office and
 * the developer can both change a unit's status. The change appears on both
 * sides at once."). Floors read top to bottom like the building; each unit is
 * a cell in sage, amber or rust. Tapping one opens its status and a note; the
 * record beneath says who moved what, and when. It refreshes itself while the
 * page is open and visible, so the other side's move arrives without a reload.
 */
export const AvailabilityGrid = ({
  buildingId,
  side,
  initial,
  canEdit,
  locale,
}: {
  buildingId: string
  side: "developer" | "office"
  initial: GridSnapshot
  canEdit: boolean
  locale: Locale
}) => {
  const t = useTranslations("sales.grid")
  const [snapshot, setSnapshot] = useState<GridSnapshot>(initial)
  const [selected, setSelected] = useState<GridUnit | null>(null)
  const [note, setNote] = useState("")
  const [pending, start] = useTransition()
  const busy = useRef(false)

  const refresh = useCallback(async () => {
    if (busy.current || document.visibilityState !== "visible") return
    busy.current = true
    try {
      const next = await loadGrid(buildingId, side)
      if (next) setSnapshot(next)
    } finally {
      busy.current = false
    }
  }, [buildingId, side])

  useEffect(() => {
    const id = window.setInterval(refresh, REFRESH_MS)
    const onVisible = () => {
      if (document.visibilityState === "visible") void refresh()
    }
    document.addEventListener("visibilitychange", onVisible)
    return () => {
      window.clearInterval(id)
      document.removeEventListener("visibilitychange", onVisible)
    }
  }, [refresh])

  // Floors from the top down, like the building itself; units in number order.
  const floors = useMemo(() => {
    const byFloor = new Map<string, GridUnit[]>()
    for (const unit of snapshot.units) {
      const key = unit.floor == null ? "none" : String(unit.floor)
      byFloor.set(key, [...(byFloor.get(key) ?? []), unit])
    }
    return [...byFloor.entries()]
      .sort(([a], [b]) => (a === "none" ? 1 : b === "none" ? -1 : Number(b) - Number(a)))
      .map(([floor, units]) => ({
        floor,
        units: units.sort((x, y) => x.unitNumber.localeCompare(y.unitNumber, undefined, { numeric: true })),
      }))
  }, [snapshot.units])

  const counts = useMemo(() => {
    const c: Record<Availability, number> = { available: 0, reserved: 0, sold: 0 }
    for (const unit of snapshot.units) c[unit.availability] += 1
    return c
  }, [snapshot.units])

  const choose = (status: Availability) => {
    if (!selected || status === selected.availability) return
    const unit = selected
    start(async () => {
      const result = await moveUnit(unit.id, status, note, side)
      if (!result.ok) {
        toast.error(result.error === "stays" ? t("staysSold") : t("failed"))
        return
      }
      toast.success(t("moved", { unit: unit.unitNumber, status: t(`status.${status}`) }))
      setSelected(null)
      setNote("")
      const next = await loadGrid(buildingId, side)
      if (next) setSnapshot(next)
    })
  }

  const floorLabel = (floor: string) =>
    floor === "none" ? t("noFloor") : floor === "0" ? t("ground") : t("floor", { n: floor })

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-wrap items-center gap-3 text-sm">
        {AVAILABILITY.map((status) => (
          <span key={status} className="inline-flex items-center gap-1.5">
            <span className={cn("size-3 rounded-sm", AVAILABILITY_SWATCH[status])} aria-hidden />
            {t(`status.${status}`)} <span className="numeric text-muted-foreground">{counts[status]}</span>
          </span>
        ))}
        <span className="ms-auto text-xs text-muted-foreground">{t("live")}</span>
      </div>

      {floors.length === 0 ? (
        <p className="text-sm text-muted-foreground">{t("empty")}</p>
      ) : (
        <div className="flex flex-col gap-2" role="grid" aria-label={t("label")}>
          {floors.map(({ floor, units }) => (
            <div key={floor} role="row" className="flex items-stretch gap-2">
              <span role="rowheader" className="numeric flex w-14 shrink-0 items-center text-xs text-muted-foreground">
                {floorLabel(floor)}
              </span>
              <div className="flex flex-1 flex-wrap gap-1.5">
                {units.map((unit) => (
                  <button
                    key={unit.id}
                    type="button"
                    role="gridcell"
                    onClick={() => setSelected(unit)}
                    disabled={!canEdit}
                    aria-label={`${unit.unitNumber}: ${t(`status.${unit.availability}`)}`}
                    className={cn(
                      "numeric min-h-11 min-w-14 rounded-lg px-2 py-1.5 text-sm font-semibold transition-transform enabled:hover:scale-[1.03] disabled:cursor-default",
                      AVAILABILITY_SWATCH[unit.availability]
                    )}
                  >
                    {unit.unitNumber}
                  </button>
                ))}
              </div>
            </div>
          ))}
        </div>
      )}

      <section className="flex flex-col gap-2">
        <h3 className="text-sm font-medium">{t("recordTitle")}</h3>
        {snapshot.changes.length === 0 ? (
          <p className="text-sm text-muted-foreground">{t("recordNone")}</p>
        ) : (
          <ol className="flex flex-col text-sm">
            {snapshot.changes.map((c, i) => (
              <li key={`${c.at}-${i}`} className="flex flex-wrap justify-between gap-2 border-t border-hairline py-2 first:border-0 first:pt-0">
                <span className="min-w-0">
                  <span className="numeric font-medium">{c.unitNumber}</span>{" "}
                  <span className="text-muted-foreground">
                    {t("fromTo", { from: t(`status.${c.from}`), to: t(`status.${c.to}`) })}
                  </span>
                  <span className="block text-xs text-muted-foreground">
                    {c.who ?? t(`kind.${c.kind}`)} · {t(`kind.${c.kind}`)}
                    {c.note && ` · ${c.note}`}
                  </span>
                </span>
                <span className="numeric text-xs text-muted-foreground">
                  {new Intl.DateTimeFormat(locale === "ar" ? "ar-OM-u-nu-latn" : "en-GB", {
                    dateStyle: "medium",
                    timeStyle: "short",
                  }).format(new Date(c.at))}
                </span>
              </li>
            ))}
          </ol>
        )}
      </section>

      <Modal
        open={selected !== null}
        onOpenChange={(open) => !open && setSelected(null)}
        title={selected ? t("unitTitle", { unit: selected.unitNumber }) : ""}
        description={
          selected
            ? [
                selected.bedrooms != null ? t("bedrooms", { n: selected.bedrooms }) : null,
                selected.areaSqm != null ? t("area", { n: selected.areaSqm }) : null,
                selected.priceBaisa != null ? formatMoney(selected.priceBaisa, locale) : null,
              ]
                .filter(Boolean)
                .join(" · ")
            : undefined
        }
      >
        {selected && (
          <div className="flex flex-col gap-4">
            <div className="grid grid-cols-3 gap-2" role="radiogroup" aria-label={t("statusLabel")}>
              {AVAILABILITY.map((status) => (
                <button
                  key={status}
                  type="button"
                  role="radio"
                  aria-checked={selected.availability === status}
                  disabled={pending}
                  onClick={() => choose(status)}
                  className={cn(
                    "min-h-12 rounded-xl text-sm font-semibold transition-opacity",
                    AVAILABILITY_SWATCH[status],
                    selected.availability === status ? "ring-2 ring-ring ring-offset-2" : "opacity-80 hover:opacity-100"
                  )}
                >
                  {t(`status.${status}`)}
                </button>
              ))}
            </div>
            <label className="flex flex-col gap-1.5 text-sm">
              <span className="font-medium">{t("note")}</span>
              <Textarea value={note} onChange={(e) => setNote(e.target.value)} rows={2} maxLength={500} placeholder={t("notePlaceholder")} />
            </label>
            <Button type="button" variant="outline" onClick={() => setSelected(null)}>
              {t("close")}
            </Button>
          </div>
        )}
      </Modal>
    </div>
  )
}
