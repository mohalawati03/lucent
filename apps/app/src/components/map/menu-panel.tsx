"use client"

import { useEffect, useState } from "react"
import Link from "next/link"
import { useLocale, useTranslations } from "next-intl"
import {
  ClipboardCheckIcon,
  DownloadIcon,
  FlameIcon,
  LayoutDashboardIcon,
  PhoneCallIcon,
  RouteIcon,
  TableIcon,
  Trash2Icon,
} from "lucide-react"

import { Button } from "@/components/ui/button"
import type { Locale } from "@/i18n/config"
import { formatDate, formatNumber } from "@/lib/format"
import { MAP_STATUSES, STATUS_COLORS, type Bounds } from "@/lib/map/types"

import type { LayerMode } from "./map-provider"
import { MapSheet } from "./map-sheet"
import { toast } from "./map-toast"
import { MAX_OFFLINE_TILES, planOfflineArea, saveOfflineArea } from "./offline-area"
import { ChoiceChip, StatusDot } from "./status-ui"

type Drive = { id: string; started_at: string; ended_at: string; distance_m: number; points: number }

/** The drives recorded so far (0069): how far, when, and a way to take one off the map. */
function DrivesSection({ onChanged }: { onChanged: () => void }) {
  const t = useTranslations("admin.map.drive")
  const locale = useLocale() as Locale
  const [data, setData] = useState<{ drives: Drive[]; total_m: number; count: number } | null>(null)
  const [armed, setArmed] = useState<string | null>(null)
  const [reloads, setReloads] = useState(0)

  useEffect(() => {
    const ctrl = new AbortController()
    fetch("/admin/map/api/drives", { signal: ctrl.signal })
      .then((r) => (r.ok ? r.json() : null))
      .then((json) => {
        if (json) setData(json as { drives: Drive[]; total_m: number; count: number })
      })
      .catch(() => undefined)
    return () => ctrl.abort()
  }, [reloads])

  const remove = async (id: string) => {
    if (armed !== id) {
      setArmed(id)
      return
    }
    const res = await fetch("/admin/map/api/track-delete", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id }),
    })
    setArmed(null)
    if (!res.ok) {
      toast.error(t("deleteFailed"))
      return
    }
    toast(t("deleted"))
    setReloads((n) => n + 1)
    onChanged()
  }

  const time = (iso: string) =>
    new Intl.DateTimeFormat(locale === "ar" ? "ar-OM-u-nu-latn" : "en-GB", { hour: "2-digit", minute: "2-digit" }).format(
      new Date(iso)
    )

  return (
    <section className="flex flex-col gap-2">
      <h3 className="text-sm font-semibold">{t("title")}</h3>
      {data === null ? null : data.count === 0 ? (
        <p className="text-sm text-muted-foreground">{t("empty")}</p>
      ) : (
        <>
          <p className="text-sm text-muted-foreground">
            {t("total", { count: data.count, km: formatNumber(data.total_m / 1000, locale, 1) })}
          </p>
          <ul className="flex flex-col gap-1.5">
            {data.drives.map((d) => (
              <li key={d.id} className="flex items-center gap-3 rounded-xl border border-border px-3 py-2 text-sm">
                <span className="min-w-0 flex-1">
                  <span className="font-medium">{formatDate(d.started_at, locale)}</span>
                  <span className="text-muted-foreground">
                    {" · "}
                    {time(d.started_at)}–{time(d.ended_at)}
                    {" · "}
                    {t("km", { km: formatNumber(d.distance_m / 1000, locale, 1) })}
                  </span>
                </span>
                <button
                  type="button"
                  onClick={() => void remove(d.id)}
                  className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-full px-3 text-muted-foreground hover:bg-muted"
                  aria-label={t("delete")}
                >
                  <Trash2Icon className="size-4" aria-hidden />
                  {armed === d.id ? t("deleteConfirm") : null}
                </button>
              </li>
            ))}
          </ul>
        </>
      )}
      <p className="text-xs text-muted-foreground">{t("screenNote")}</p>
    </section>
  )
}

/** The map's own menu: the layers, the heat map, the legend, the desk pages, and saving an area for offline use. */
export function MenuPanel({
  onClose,
  layer,
  onLayer,
  heat,
  onHeat,
  bounds,
  transcription,
  showDrives,
  onShowDrives,
  onDrivesChanged,
}: {
  onClose: () => void
  layer: LayerMode
  onLayer: (mode: LayerMode) => void
  heat: boolean
  onHeat: (on: boolean) => void
  bounds: Bounds | null
  transcription: boolean
  showDrives: boolean
  onShowDrives: (on: boolean) => void
  onDrivesChanged: () => void
}) {
  const t = useTranslations("admin.map")
  const locale = useLocale() as Locale
  const [imagery, setImagery] = useState(false)
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null)

  const saveArea = async () => {
    if (!bounds) return
    try {
      const urls = await planOfflineArea(bounds, imagery)
      if (urls.length > MAX_OFFLINE_TILES) {
        toast.error(t("offlineArea.tooBig", { n: urls.length }))
        return
      }
      setProgress({ done: 0, total: urls.length })
      const ok = await saveOfflineArea(urls, (done) => setProgress({ done, total: urls.length }))
      toast.success(t("offlineArea.saved", { n: ok }))
    } catch {
      toast.error(t("offlineArea.failed"))
    } finally {
      setProgress(null)
    }
  }

  const links = [
    { href: "/admin/map/review", icon: ClipboardCheckIcon, label: t("menu.review") },
    { href: "/admin/map/research", icon: PhoneCallIcon, label: t("menu.research") },
    { href: "/admin/map/route", icon: RouteIcon, label: t("menu.route") },
    { href: "/admin/map/coverage", icon: TableIcon, label: t("menu.coverage") },
    { href: "/admin", icon: LayoutDashboardIcon, label: t("menu.admin") },
  ]

  return (
    <MapSheet open tall onClose={onClose} title={t("menu.title")}>
      <div className="flex flex-col gap-5 pt-1">
        <section className="flex flex-col gap-2">
          <h3 className="text-sm font-semibold">{t("menu.layers")}</h3>
          <div className="flex flex-wrap gap-2">
            {(["map", "satellite", "hybrid"] as const).map((m) => (
              <ChoiceChip key={m} selected={layer === m} onClick={() => onLayer(m)}>
                {t(`layers.${m}`)}
              </ChoiceChip>
            ))}
            <ChoiceChip selected={heat} onClick={() => onHeat(!heat)}>
              <FlameIcon className="size-4" aria-hidden />
              {t("layers.heat")}
            </ChoiceChip>
            <ChoiceChip selected={showDrives} onClick={() => onShowDrives(!showDrives)}>
              <RouteIcon className="size-4" aria-hidden />
              {t("drive.show")}
            </ChoiceChip>
          </div>
        </section>

        <nav className="grid grid-cols-2 gap-2">
          {links.map(({ href, icon: Icon, label }) => (
            <Link
              key={href}
              href={href}
              className="flex min-h-14 items-center gap-3 rounded-2xl border border-border px-4 text-[15px] font-medium hover:bg-muted"
            >
              <Icon className="size-5 text-brand-ink" aria-hidden />
              {label}
            </Link>
          ))}
        </nav>

        <DrivesSection onChanged={onDrivesChanged} />

        {!transcription && (
          <p className="rounded-2xl bg-muted/70 p-3 text-sm text-muted-foreground">{t("voice.noTranscription")}</p>
        )}

        <section className="flex flex-col gap-2">
          <h3 className="text-sm font-semibold">{t("offlineArea.title")}</h3>
          <p className="text-sm text-muted-foreground">{t("offlineArea.body")}</p>
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={imagery} onChange={(e) => setImagery(e.target.checked)} className="size-4" />
            {t("offlineArea.imagery")}
          </label>
          <Button type="button" variant="secondary" onClick={saveArea} disabled={!bounds || progress !== null}>
            <DownloadIcon aria-hidden />
            {progress
              ? t("offlineArea.progress", {
                  done: formatNumber(progress.done, locale, 0),
                  total: formatNumber(progress.total, locale, 0),
                })
              : t("offlineArea.save")}
          </Button>
        </section>

        <section className="flex flex-col gap-2">
          <h3 className="text-sm font-semibold">{t("legend.title")}</h3>
          <ul className="grid grid-cols-2 gap-x-4 gap-y-2 text-sm">
            {MAP_STATUSES.map((s) => (
              <li key={s} className="flex items-center gap-2">
                <StatusDot status={s} />
                {t(`status.${s}`)}
              </li>
            ))}
          </ul>
          <ul className="grid grid-cols-2 gap-x-4 gap-y-2 pt-2 text-sm text-muted-foreground">
            <li className="flex items-center gap-2">
              <span className="inline-block size-3 rounded-full" style={{ backgroundColor: STATUS_COLORS.not_contacted }} aria-hidden />
              {t("legend.building")}
            </li>
            <li className="flex items-center gap-2">
              <span
                className="inline-block size-3 rounded-full"
                style={{ backgroundColor: STATUS_COLORS.not_contacted, boxShadow: `0 0 0 2px #fff, 0 0 0 4px ${STATUS_COLORS.not_contacted}` }}
                aria-hidden
              />
              {t("legend.phone")}
            </li>
            <li className="flex items-center gap-2">
              <span className="inline-block size-3 rounded-full" style={{ boxShadow: `inset 0 0 0 2px ${STATUS_COLORS.not_contacted}` }} aria-hidden />
              {t("legend.noSign")}
            </li>
            <li className="flex items-center gap-2">
              <span className="inline-block size-3 rounded-[3px]" style={{ backgroundColor: STATUS_COLORS.not_contacted }} aria-hidden />
              {t("legend.office")}
            </li>
            <li className="flex items-center gap-2">
              <span className="inline-block h-1.5 w-4 rounded-full bg-[#4f6bd8] opacity-60" aria-hidden />
              {t("legend.driven")}
            </li>
          </ul>
        </section>
      </div>
    </MapSheet>
  )
}
