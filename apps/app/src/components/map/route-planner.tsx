"use client"

import { useEffect, useMemo, useState } from "react"
import { useLocale, useTranslations } from "next-intl"
import { CopyIcon, MessageCircleIcon, NavigationIcon, RouteIcon } from "lucide-react"
import { toast } from "sonner"

import { Button } from "@/components/ui/button"
import type { Locale } from "@/i18n/config"
import { formatNumber } from "@/lib/format"
import { distanceM, multiStopUrls, nearestNeighbourOrder, placeUrl, routeLengthM, telUrl } from "@/lib/map/geo"
import { MAP_STATUSES, type MapStatus, type PlaceRow } from "@/lib/map/types"

import { ChoiceChip, StatusDot } from "./status-ui"

type Stop = {
  id: string
  lat: number
  lng: number
  name: string | null
  status: MapStatus
  phone: string | null
  area: string | null
  units: number | null
}

const DEFAULT_STATUSES: MapStatus[] = ["not_contacted", "contacted_no_answer"]

export function RoutePlanner() {
  const t = useTranslations("admin.mapRoute")
  const tm = useTranslations("admin.map")
  const locale = useLocale() as Locale
  const [places, setPlaces] = useState<PlaceRow[]>([])
  const [governorate, setGovernorate] = useState("")
  const [wilayat, setWilayat] = useState("")
  const [area, setArea] = useState("")
  const [statuses, setStatuses] = useState<MapStatus[]>(DEFAULT_STATUSES)
  const [phoneOnly, setPhoneOnly] = useState(true)
  const [limit, setLimit] = useState(25)
  const [stops, setStops] = useState<Stop[] | null>(null)
  const [start, setStart] = useState<{ lat: number; lng: number } | null>(null)
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    fetch("/admin/map/api/places")
      .then((r) => (r.ok ? r.json() : []))
      .then((rows: PlaceRow[]) => setPlaces(rows))
      .catch(() => undefined)
  }, [])

  const governorates = useMemo(() => [...new Set(places.map((p) => p.governorate).filter(Boolean) as string[])].sort(), [places])
  const wilayats = useMemo(
    () => [...new Set(places.filter((p) => !governorate || p.governorate === governorate).map((p) => p.wilayat).filter(Boolean) as string[])].sort(),
    [places, governorate]
  )
  const areas = useMemo(
    () =>
      [
        ...new Set(
          places
            .filter((p) => (!governorate || p.governorate === governorate) && (!wilayat || p.wilayat === wilayat))
            .map((p) => p.area)
            .filter(Boolean) as string[]
        ),
      ].sort(),
    [places, governorate, wilayat]
  )

  const here = () =>
    new Promise<{ lat: number; lng: number } | null>((resolve) => {
      if (!("geolocation" in navigator)) return resolve(null)
      navigator.geolocation.getCurrentPosition(
        (p) => resolve({ lat: p.coords.latitude, lng: p.coords.longitude }),
        () => resolve(null),
        { enableHighAccuracy: true, timeout: 8000, maximumAge: 30_000 }
      )
    })

  const build = async () => {
    setBusy(true)
    try {
      const filters = {
        status: statuses.length ? statuses : undefined,
        governorate: governorate || undefined,
        wilayat: wilayat || undefined,
        area: area || undefined,
        has_phone: phoneOnly || undefined,
      }
      const [res, origin] = await Promise.all([
        fetch(`/admin/map/api/route?limit=${limit}&f=${encodeURIComponent(JSON.stringify(filters))}`),
        here(),
      ])
      if (!res.ok) throw new Error(String(res.status))
      const candidates = (await res.json()) as Stop[]
      const from = origin ?? (candidates[0] ? { lat: candidates[0].lat, lng: candidates[0].lng } : null)
      setStart(origin)
      setStops(from ? nearestNeighbourOrder(from, candidates) : candidates)
      if (!origin) toast(t("noGps"))
    } catch {
      toast.error(t("failed"))
    } finally {
      setBusy(false)
    }
  }

  const select =
    "w-full rounded-xl border border-input bg-card px-3 py-2.5 text-[15px] outline-none focus-visible:ring-2 focus-visible:ring-ring"
  const km = (m: number) => formatNumber(m / 1000, locale, 1)

  const text = stops
    ? [
        t("whatsappTitle", { place: area || wilayat || governorate || t("allAreas"), count: stops.length }),
        ...stops.map((s, i) =>
          [
            `${i + 1}. ${s.name || tm("detail.unnamed")}${s.phone ? ` · ${s.phone}` : ""}${s.units ? ` · ${tm("detail.unitsShort", { n: s.units })}` : ""}`,
            placeUrl(s),
          ].join("\n")
        ),
      ].join("\n\n")
    : ""

  return (
    <div className="grid grid-cols-1 gap-4 lg:grid-cols-[22rem_minmax(0,1fr)]">
      <section className="flex flex-col gap-4 rounded-[1.25rem] border border-border bg-card p-4">
        <div className="flex flex-col gap-2">
          <select className={select} value={governorate} onChange={(e) => (setGovernorate(e.target.value), setWilayat(""), setArea(""))} aria-label={tm("fields.governorate")}>
            <option value="">{tm("filters.anyGovernorate")}</option>
            {governorates.map((g) => (
              <option key={g}>{g}</option>
            ))}
          </select>
          <select className={select} value={wilayat} onChange={(e) => (setWilayat(e.target.value), setArea(""))} aria-label={tm("fields.wilayat")}>
            <option value="">{tm("filters.anyWilayat")}</option>
            {wilayats.map((w) => (
              <option key={w}>{w}</option>
            ))}
          </select>
          <select className={select} value={area} onChange={(e) => setArea(e.target.value)} aria-label={tm("fields.area")}>
            <option value="">{tm("filters.anyArea")}</option>
            {areas.map((a) => (
              <option key={a}>{a}</option>
            ))}
          </select>
        </div>
        <div className="flex flex-wrap gap-2">
          {MAP_STATUSES.map((s) => (
            <ChoiceChip
              key={s}
              selected={statuses.includes(s)}
              onClick={() => setStatuses((list) => (list.includes(s) ? list.filter((x) => x !== s) : [...list, s]))}
              className="min-h-9 px-3 text-sm"
            >
              <StatusDot status={s} />
              {tm(`status.${s}`)}
            </ChoiceChip>
          ))}
        </div>
        <ChoiceChip selected={phoneOnly} onClick={() => setPhoneOnly((v) => !v)} className="self-start">
          {tm("filters.hasPhone")}
        </ChoiceChip>
        <label className="flex items-center justify-between gap-3 text-sm">
          {t("stops")}
          <select className={`${select} w-28`} value={limit} onChange={(e) => setLimit(Number(e.target.value))}>
            {[10, 15, 25, 40, 60].map((n) => (
              <option key={n} value={n}>
                {n}
              </option>
            ))}
          </select>
        </label>
        <Button type="button" onClick={() => void build()} loading={busy}>
          <RouteIcon aria-hidden />
          {t("build")}
        </Button>
      </section>

      <section className="flex flex-col gap-3">
        {stops === null ? (
          <p className="rounded-[1.25rem] border border-dashed border-border bg-card p-6 text-sm text-muted-foreground">{t("hint")}</p>
        ) : stops.length === 0 ? (
          <p className="rounded-[1.25rem] border border-dashed border-border bg-card p-6 text-sm text-muted-foreground">{t("none")}</p>
        ) : (
          <>
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-sm text-muted-foreground">
                {t("summary", { count: stops.length, km: km(routeLengthM(start ?? stops[0], stops)) })}
              </span>
              <span className="flex-1" />
              {multiStopUrls(start, stops).map((url, i, all) => (
                <Button key={url} type="button" size="sm" asChild>
                  <a href={url} target="_blank" rel="noopener noreferrer">
                    <NavigationIcon aria-hidden />
                    {all.length > 1 ? t("openLeg", { n: i + 1 }) : t("openMaps")}
                  </a>
                </Button>
              ))}
              <Button
                type="button"
                size="sm"
                variant="secondary"
                onClick={() => void navigator.clipboard.writeText(text).then(() => toast.success(t("copied")))}
              >
                <CopyIcon aria-hidden />
                {t("copy")}
              </Button>
              <Button type="button" size="sm" variant="secondary" asChild>
                <a href={`https://wa.me/?text=${encodeURIComponent(text)}`} target="_blank" rel="noopener noreferrer">
                  <MessageCircleIcon aria-hidden />
                  {t("whatsapp")}
                </a>
              </Button>
            </div>
            <ol className="flex flex-col gap-1.5">
              {stops.map((s, i) => {
                const prev = i === 0 ? start : stops[i - 1]
                return (
                  <li key={s.id} className="flex items-center gap-3 rounded-xl border border-border bg-card px-3 py-2.5">
                    <span className="flex size-7 shrink-0 items-center justify-center rounded-full bg-ink text-sm font-semibold text-ink-foreground tabular-nums">
                      {i + 1}
                    </span>
                    <StatusDot status={s.status} />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate font-medium">{s.name || tm("detail.unnamed")}</span>
                      <span className="block truncate text-sm text-muted-foreground">
                        {[s.area, s.units ? tm("detail.unitsShort", { n: s.units }) : null, prev ? t("kmAway", { km: km(distanceM(prev, s)) }) : null]
                          .filter(Boolean)
                          .join(" · ")}
                      </span>
                    </span>
                    {s.phone && (
                      <a href={telUrl(s.phone)} dir="ltr" className="shrink-0 text-sm tabular-nums text-brand-ink hover:underline">
                        {s.phone}
                      </a>
                    )}
                  </li>
                )
              })}
            </ol>
          </>
        )}
      </section>
    </div>
  )
}
