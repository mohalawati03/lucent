"use client"

import { useEffect, useRef, useState } from "react"
import { useTranslations } from "next-intl"
import { BriefcaseIcon, SearchIcon } from "lucide-react"

import { type MapStatus } from "@/lib/map/types"

import { MapSheet } from "./map-sheet"
import { StatusDot } from "./status-ui"

type Hit = {
  t: "b" | "o"
  id: string
  lat: number
  lng: number
  name: string | null
  area: string | null
  wilayat: string | null
  status: MapStatus
  phone: string | null
}

/** Search by a building's name, a phone number (in either numerals), an area or an office (brief §4). */
export function SearchPanel({ onClose, onPick }: { onClose: () => void; onPick: (hit: Hit) => void }) {
  const t = useTranslations("admin.map")
  const [q, setQ] = useState("")
  const [hits, setHits] = useState<Hit[] | null>(null)
  const abort = useRef<AbortController | null>(null)

  useEffect(() => {
    const text = q.trim()
    abort.current?.abort()
    if (text.length < 2) return
    const ctrl = new AbortController()
    abort.current = ctrl
    const timer = setTimeout(() => {
      fetch(`/admin/map/api/search?q=${encodeURIComponent(text)}`, { signal: ctrl.signal })
        .then((r) => (r.ok ? r.json() : []))
        .then((rows: Hit[]) => setHits(rows))
        .catch(() => undefined)
    }, 250)
    return () => {
      clearTimeout(timer)
      ctrl.abort()
    }
  }, [q])

  const shown = q.trim().length < 2 ? null : hits

  return (
    <MapSheet open tall onClose={onClose} title={t("search.title")}>
      <label className="relative block pt-1">
        <SearchIcon className="pointer-events-none absolute top-1/2 start-3 size-5 -translate-y-1/2 text-muted-foreground" aria-hidden />
        <input
          autoFocus
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder={t("search.placeholder")}
          className="h-12 w-full rounded-2xl border border-input bg-card ps-11 pe-3 text-base outline-none focus-visible:ring-2 focus-visible:ring-ring"
          aria-label={t("search.placeholder")}
        />
      </label>
      {shown !== null && shown.length === 0 && <p className="py-6 text-center text-sm text-muted-foreground">{t("search.empty")}</p>}
      {shown && shown.length > 0 && (
        <ul className="flex flex-col gap-1.5 pt-3">
          {shown.map((h) => (
            <li key={`${h.t}-${h.id}`}>
              <button
                type="button"
                onClick={() => onPick(h)}
                className="flex w-full items-center gap-3 rounded-xl border border-border px-3 py-3 text-start hover:bg-muted"
              >
                {h.t === "o" ? <BriefcaseIcon className="size-4 shrink-0 text-muted-foreground" aria-hidden /> : <StatusDot status={h.status} />}
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-medium">{h.name || (h.t === "o" ? t("detail.office") : t("detail.unnamed"))}</span>
                  <span className="block truncate text-sm text-muted-foreground">
                    {[h.area, h.wilayat].filter(Boolean).join(" · ")}
                  </span>
                </span>
                {h.phone && (
                  <span dir="ltr" className="shrink-0 text-sm tabular-nums text-muted-foreground">
                    {h.phone}
                  </span>
                )}
              </button>
            </li>
          ))}
        </ul>
      )}
    </MapSheet>
  )
}

export type SearchHit = Hit
