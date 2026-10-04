"use client"

import "maplibre-gl/dist/maplibre-gl.css"
import "./map.css"

import { useCallback, useEffect, useMemo, useRef, useState } from "react"
import { createPortal } from "react-dom"
import { useLocale, useTranslations } from "next-intl"
import {
  CameraIcon,
  CloudOffIcon,
  CrosshairIcon,
  LocateFixedIcon,
  LocateIcon,
  MenuIcon,
  MicIcon,
  RouteIcon,
  SearchIcon,
  SlidersHorizontalIcon,
  SquareIcon,
  ZapIcon,
} from "lucide-react"
import { toast } from "./map-toast"

import { Button } from "@/components/ui/button"
import type { Locale } from "@/i18n/config"
import { formatNumber } from "@/lib/format"
import { distanceM } from "@/lib/map/geo"
import {
  DUPLICATE_RADIUS_M,
  PIN_ZOOM,
  POOR_ACCURACY_M,
  VOICE_MAX_SECONDS,
  type Bounds,
  type CaptureMethod,
  type CaptureResult,
  type MapFilters,
  type MapStatus,
  type PinItem,
  type ViewportResponse,
} from "@/lib/map/types"
import { cn } from "@/lib/utils"

import { DetailPanel, type Selection } from "./detail-panel"
import { startDrive, stopDrive, subscribeDrive, type DriveState } from "./drive-track"
import { activeFilterCount, FiltersPanel } from "./filters-panel"
import { entriesOfPin, entryPinId, pendingPins, releaseSentMedia, withQueuedItems } from "./local-pins"
import type { LayerMode, MapHandle, MapView } from "./map-provider"
import { MenuPanel } from "./menu-panel"
import { planOfflineArea, saveOfflineArea } from "./offline-area"
import { discard, enqueue, newId, onOutboxSent, rewrite, subscribeOutbox, type OutboxState } from "./outbox"
import { OutboxPanel } from "./outbox-panel"
import { audioExtension, preparePhoto } from "./photo"
import { QuickCapture, type QuickDraft } from "./quick-capture"
import { SearchPanel } from "./search-panel"
import { useGps, type GpsFix } from "./use-gps"
import { useRecorder } from "./use-recorder"

/**
 * THE FIELD MAP (founder brief, 0067) — for one hand, in a moving car, with
 * the phone in a cradle. The screen is the map; the one thing that matters is
 * the enormous button in the lower third: tap it, and the building is pinned
 * where the car is and a voice note starts; tap again (or let thirty seconds
 * pass) and it is done. Everything else — quick capture, a photo, search,
 * filters, the detail sheet — is one tap from the edges.
 *
 * Nothing waits for the network. Captures, edits, calls and media go to the
 * outbox on the phone first (outbox.ts) and are sent when there is signal;
 * the header says how many are waiting.
 *
 * The map never asks for every pin: it asks for what is in view, padded a
 * quarter screen each way, 300 ms after the map stops moving, cancelling any
 * request still in flight — clusters below zoom 15, at most 500 pins above.
 */

type Panel = null | "quick" | "filters" | "search" | "menu" | "outbox"

type DupPrompt = {
  newId: string
  existing: { t: "b" | "o"; id: string; name: string | null }
  distance: number
  /** the numbers and people captured with the new pin: if it is the same building, they move over */
  carry: Record<string, unknown>[]
}

/** Setting a place by hand under the crosshair, for quick capture's last step. */
type Placing = { done: (place: { lat: number; lng: number } | null) => void }

/** What a capture brought that is worth keeping if it turns out to be a pin already there. */
const carried = (payload: Record<string, unknown>): Record<string, unknown>[] => {
  const numbers = [payload.sign_phone, payload.sign_phone_2, payload.phone, payload.phone_2].filter(
    (n): n is string => typeof n === "string" && n.trim() !== ""
  )
  const people = Array.isArray(payload.contacts) ? (payload.contacts as Record<string, unknown>[]) : []
  // fresh ids: a contact already sent with the new pin cannot move to another
  return [
    ...numbers.filter((n) => !people.some((c) => c.phone === n)).map((n) => ({ id: newId(), phone: n })),
    ...people.filter((c) => c && typeof c === "object").map((c) => ({ ...c, id: newId() })),
  ]
}

const MUSCAT = { lat: 23.588, lng: 58.3829 }

/* Google Maps when a browser key is configured (brief §5); the free MapLibre
   map otherwise. Both behind the same MapHandle. */
const GOOGLE_KEY = process.env.NEXT_PUBLIC_GOOGLE_MAPS_KEY
const GOOGLE_MAP_ID = process.env.NEXT_PUBLIC_GOOGLE_MAP_ID
/* Google refused the key once in this page load (wrong referrer, no billing):
   every later visit to the map starts on MapLibre instead of trying again —
   Google does not report a refusal twice, it would just sit there broken. */
const googleState = { refused: false }

const readPref = <T,>(key: string, fallback: T): T => {
  try {
    const raw = window.localStorage.getItem(key)
    return raw === null ? fallback : (JSON.parse(raw) as T)
  } catch {
    return fallback
  }
}
const writePref = (key: string, value: unknown) => {
  try {
    window.localStorage.setItem(key, JSON.stringify(value))
  } catch {
    /* private window: the preference simply is not remembered */
  }
}

const padBounds = (b: Bounds, f: number): Bounds => {
  const dx = (b.east - b.west) * f
  const dy = (b.north - b.south) * f
  return { west: b.west - dx, south: b.south - dy, east: b.east + dx, north: b.north + dy }
}
const contains = (outer: Bounds, inner: Bounds) =>
  inner.west >= outer.west && inner.east <= outer.east && inner.south >= outer.south && inner.north <= outer.north

export default function MapScreen({ transcription }: { transcription: boolean }) {
  const t = useTranslations("admin.map")
  const locale = useLocale() as Locale
  const containerRef = useRef<HTMLDivElement>(null)
  const handleRef = useRef<MapHandle | null>(null)
  const [mapState, setMapState] = useState<"loading" | "ready" | "failed">("loading")
  /** bumps whenever a new map handle is live (a provider switch), so everything bound to the old one re-binds */
  const [mapGen, setMapGen] = useState(0)
  /** Google when its key is set and it has not refused it; MapLibre otherwise */
  const [provider, setProvider] = useState<"google" | "maplibre">(GOOGLE_KEY && !googleState.refused ? "google" : "maplibre")
  const [view, setView] = useState<MapView | null>(null)
  const [filters, setFiltersState] = useState<MapFilters>(() => readPref("lucent-map-filters", {}))
  const [layer, setLayerState] = useState<LayerMode>(() => readPref("lucent-map-layer", "map"))
  const [heat, setHeatState] = useState<boolean>(() => readPref("lucent-map-heat", false))
  const [data, setData] = useState<ViewportResponse | null>(null)
  const [loading, setLoading] = useState(false)
  const [outbox, setOutbox] = useState<OutboxState>({ entries: [], online: true, syncing: false, blocked: null })
  // arriving from the review queue, the research list or the route: that pin, opened
  const [arrival] = useState(() => {
    const q = new URLSearchParams(window.location.search)
    const id = q.get("pin")
    const lat = Number(q.get("lat"))
    const lng = Number(q.get("lng"))
    if (!id || !q.get("lat") || !Number.isFinite(lat) || !Number.isFinite(lng)) return null
    return { id, lat, lng, kind: (q.get("kind") === "office" ? "office" : "building") as Selection["kind"] }
  })
  const [selection, setSelection] = useState<Selection | null>(() => (arrival ? { kind: arrival.kind, id: arrival.id } : null))
  const [detailRefresh, setDetailRefresh] = useState(0)
  const [panel, setPanel] = useState<Panel>(null)
  const [follow, setFollow] = useState(false)
  const [dup, setDup] = useState<DupPrompt | null>(null)
  const [moving, setMoving] = useState<Selection | null>(null)
  const [placing, setPlacing] = useState<Placing | null>(null)
  const [drive, setDrive] = useState<DriveState>({ active: false, trackId: null, startedAt: null, distanceM: 0, live: [] })
  const [showDrives, setShowDrivesState] = useState<boolean>(() => readPref("lucent-map-drives", true))
  const gps = useGps()
  const recorder = useRecorder()
  const photoInput = useRef<HTMLInputElement>(null)
  /** pins the duplicate guard has already asked about */
  const askedAbout = useRef(new Set<string>())
  /** a new pin the founder said was "the same building": its media goes to the old one */
  const retarget = useRef(new Map<string, { id: string; t: "b" | "o" }>())

  const setFilters = (f: MapFilters) => {
    setFiltersState(f)
    writePref("lucent-map-filters", f)
  }
  const setLayer = (m: LayerMode) => {
    setLayerState(m)
    writePref("lucent-map-layer", m)
    handleRef.current?.setLayer(m)
  }
  const setHeat = (on: boolean) => {
    setHeatState(on)
    writePref("lucent-map-heat", on)
    handleRef.current?.setHeat(on)
  }

  // ── the map itself ──────────────────────────────────────────────────────
  useEffect(() => {
    let cancelled = false
    let handle: MapHandle | null = null
    const saved = readPref<{ lat: number; lng: number; zoom: number } | null>("lucent-map-view", null)
    const settings = {
      locale: (locale === "ar" ? "ar" : "en") as "ar" | "en",
      center: arrival ?? saved ?? MUSCAT,
      zoom: arrival ? 17 : (saved?.zoom ?? 12),
      layer: readPref<LayerMode>("lucent-map-layer", "map"),
    }
    const maplibre = () =>
      import("./maplibre-map").then(({ createMapLibreMap }) => createMapLibreMap(containerRef.current!, settings))
    const create: Promise<MapHandle | null> =
      provider === "google" && GOOGLE_KEY
        ? import("./google-map")
            .then(({ createGoogleMap }) =>
              createGoogleMap(containerRef.current!, {
                ...settings,
                key: GOOGLE_KEY,
                mapId: GOOGLE_MAP_ID ?? null,
                // Google refused the key (wrong referrer, no billing): the free map instead
                onAuthFailure: () => {
                  googleState.refused = true
                  setProvider("maplibre")
                },
              })
            )
            .catch((error) => {
              // a refusal rebuilds through the provider switch above; anything
              // else (offline, a blocked script) falls back right here
              if (googleState.refused) return null
              console.error("[map] Google Maps unavailable, using MapLibre", error)
              return maplibre()
            })
        : maplibre()
    create
      .then((h) => {
        if (!h) return
        if (cancelled) {
          h.destroy()
          return
        }
        handle = h
        handleRef.current = h
        h.setHeat(readPref("lucent-map-heat", false))
        setMapState("ready")
        setMapGen((n) => n + 1)
        setView(h.view())
      })
      .catch((error) => {
        console.error("[map]", error)
        if (!cancelled) setMapState("failed")
      })
    return () => {
      cancelled = true
      try {
        handle?.destroy()
      } catch (error) {
        // a library's own teardown must never take the page down with it
        console.error("[map] teardown", error)
      }
      handleRef.current = null
    }
  }, [locale, arrival, provider])

  // the page is the map: nothing behind it scrolls
  useEffect(() => {
    const html = document.documentElement
    const prev = html.style.overflow
    html.style.overflow = "hidden"
    return () => {
      html.style.overflow = prev
    }
  }, [])

  // the service worker keeps the map, its tiles and the page for the road
  useEffect(() => {
    if (!("serviceWorker" in navigator)) return
    navigator.serviceWorker.register("/map-sw.js", { scope: "/admin/map" }).catch(() => undefined)
  }, [])

  useEffect(() => subscribeOutbox(setOutbox), [])
  useEffect(() => subscribeDrive(setDrive), [])

  // the arrival link has done its job: a reload should not reopen it
  useEffect(() => {
    if (arrival) window.history.replaceState(null, "", window.location.pathname)
  }, [arrival])

  // ── reading the view ────────────────────────────────────────────────────
  const lastFetch = useRef<{ key: string; bounds: Bounds; at: number } | null>(null)
  const inflight = useRef<AbortController | null>(null)
  const debounce = useRef<ReturnType<typeof setTimeout> | null>(null)
  const filtersKey = JSON.stringify(filters)

  const loadView = useCallback(
    (v: MapView, force = false) => {
      const z = Math.floor(v.zoom)
      const zKey = z >= PIN_ZOOM ? PIN_ZOOM : z
      const key = `${zKey}|${filtersKey}`
      const last = lastFetch.current
      if (!force && last && last.key === key && contains(last.bounds, v.bounds) && Date.now() - last.at < 90_000) return
      if (debounce.current) clearTimeout(debounce.current)
      debounce.current = setTimeout(
        async () => {
          inflight.current?.abort()
          const ctrl = new AbortController()
          inflight.current = ctrl
          const padded = padBounds(v.bounds, 0.25)
          const qs = new URLSearchParams({
            w: padded.west.toFixed(5),
            s: padded.south.toFixed(5),
            e: padded.east.toFixed(5),
            n: padded.north.toFixed(5),
            z: String(z),
            f: filtersKey,
          })
          setLoading(true)
          try {
            const res = await fetch(`/admin/map/api/viewport?${qs.toString()}`, { signal: ctrl.signal })
            if (!res.ok) throw new Error(String(res.status))
            const json = (await res.json()) as ViewportResponse
            lastFetch.current = { key, bounds: padded, at: Date.now() }
            setData(json)
          } catch {
            /* offline, or superseded: the last answer stays on screen */
          } finally {
            if (inflight.current === ctrl) {
              inflight.current = null
              setLoading(false)
            }
          }
        },
        force ? 0 : 300
      )
    },
    [filtersKey]
  )

  // ── the roads already driven (0069), read with the view ──────────────────
  const tracksFetch = useRef<{ key: string; bounds: Bounds; at: number } | null>(null)
  const tracksInflight = useRef<AbortController | null>(null)
  const tracksDebounce = useRef<ReturnType<typeof setTimeout> | null>(null)

  const loadTracks = useCallback(
    (v: MapView, force = false) => {
      if (!showDrives) return
      const z = Math.floor(v.zoom)
      const key = String(z >= 14 ? 14 : z >= 12 ? 12 : z >= 10 ? 10 : 8)
      const last = tracksFetch.current
      if (!force && last && last.key === key && contains(last.bounds, v.bounds) && Date.now() - last.at < 120_000) return
      if (tracksDebounce.current) clearTimeout(tracksDebounce.current)
      tracksDebounce.current = setTimeout(
        async () => {
          tracksInflight.current?.abort()
          const ctrl = new AbortController()
          tracksInflight.current = ctrl
          const padded = padBounds(v.bounds, 0.25)
          const qs = new URLSearchParams({
            w: padded.west.toFixed(5),
            s: padded.south.toFixed(5),
            e: padded.east.toFixed(5),
            n: padded.north.toFixed(5),
            z: String(z),
          })
          try {
            const res = await fetch(`/admin/map/api/tracks?${qs.toString()}`, { signal: ctrl.signal })
            if (!res.ok) throw new Error(String(res.status))
            const json = (await res.json()) as { lines?: [number, number][][] }
            tracksFetch.current = { key, bounds: padded, at: Date.now() }
            handleRef.current?.setTracks(json.lines ?? [])
          } catch {
            /* offline, or superseded: the roads already drawn stay */
          }
        },
        force ? 0 : 350
      )
    },
    [showDrives]
  )

  const setShowDrives = (on: boolean) => {
    setShowDrivesState(on)
    writePref("lucent-map-drives", on)
    tracksFetch.current = null
    if (!on) handleRef.current?.setTracks([])
    else {
      const v = handleRef.current?.view()
      if (v) setTimeout(() => loadTracks(v, true), 0)
    }
  }

  useEffect(() => {
    const h = handleRef.current
    if (!h || mapState !== "ready") return
    const offView = h.onView((v) => {
      setView(v)
      writePref("lucent-map-view", { lat: v.center.lat, lng: v.center.lng, zoom: v.zoom })
      loadView(v)
      loadTracks(v)
    })
    loadView(h.view(), true)
    loadTracks(h.view(), true)
    return () => {
      offView()
    }
  }, [mapState, mapGen, loadView, loadTracks])

  useEffect(() => {
    handleRef.current?.setLiveTrack(drive.live)
  }, [drive.live, mapState, mapGen])

  const toggleDrive = async () => {
    if (drive.active) {
      const metres = await stopDrive()
      toast.success(t("drive.saved", { km: formatNumber(metres / 1000, locale, 1) }))
      const v = handleRef.current?.view()
      if (v) setTimeout(() => loadTracks(v, true), 2500)
      return
    }
    await startDrive()
    setFollow(true)
    if (gps.fix) handleRef.current?.flyTo(gps.fix.lat, gps.fix.lng, Math.max(handleRef.current.view().zoom, 16))
    toast.success(t("drive.started"))
  }

  // after anything is sent, the view is read again so colours and pins catch up
  useEffect(
    () =>
      onOutboxSent(({ entry, response }) => {
        if (entry.op === "track") return
        const v = handleRef.current?.view()
        if (v) setTimeout(() => loadView(v, true), 600)
        const pinId = entryPinId(entry)
        if (selection && (pinId === selection.id || entry.op === "contact-delete")) setDetailRefresh((n) => n + 1)
        if (entry.op === "capture") {
          const r = response as (CaptureResult & { same_phone?: number }) | null
          if (r?.same_phone && r.same_phone > 0) toast(t("samePhone.toast", { count: r.same_phone }))
          // the server's duplicate check, for a pin the screen could not see
          if (r?.created && r.nearby?.length > 0 && !askedAbout.current.has(r.id)) {
            askedAbout.current.add(r.id)
            const near = r.nearby[0]
            setDup({
              newId: r.id,
              existing: { t: near.t, id: near.id, name: near.name },
              distance: near.distance_m,
              carry: carried((entry.body.payload ?? {}) as Record<string, unknown>),
            })
          }
        }
      }),
    [loadView, selection, t]
  )

  // ── what goes on the map ────────────────────────────────────────────────
  // pins still on the phone where they now stand, and the server's pins with
  // the moves and deletions still queued already applied
  const pending: PinItem[] = useMemo(() => pendingPins(outbox.entries), [outbox.entries])
  const pendingIds = useMemo(() => new Set(pending.map((p) => p.id)), [pending])
  const items = useMemo(() => withQueuedItems(data?.items ?? [], outbox.entries), [data, outbox.entries])

  useEffect(() => {
    handleRef.current?.setItems(items, pending)
  }, [items, pending, mapState, mapGen])

  // photos and voice notes shown from the phone are let go once they are sent
  useEffect(() => releaseSentMedia(outbox.entries), [outbox.entries])

  useEffect(() => {
    handleRef.current?.setSelected(selection?.id ?? null)
  }, [selection, mapState, mapGen])

  // The streets around wherever the phone is are fetched once in a while —
  // about 13 km square, every street-level tile — so the map still draws when
  // the signal goes (brief §3.5, "cache the tiles for the current wilayat").
  // Once per ~10 km cell a week, only online, and quietly.
  const cachingArea = useRef(false)
  useEffect(() => {
    const fix = gps.fix
    if (!fix || cachingArea.current || mapState !== "ready" || !navigator.onLine) return
    const cell = `${Math.floor(fix.lat * 10)}:${Math.floor(fix.lng * 10)}`
    const done = readPref<Record<string, number>>("lucent-map-area-cache", {})
    if (done[cell] && Date.now() - done[cell] < 7 * 86_400_000) return
    cachingArea.current = true
    const box = { west: fix.lng - 0.06, south: fix.lat - 0.06, east: fix.lng + 0.06, north: fix.lat + 0.06 }
    void planOfflineArea(box, false)
      .then((urls) => saveOfflineArea(urls.slice(0, 600), () => undefined))
      .then(() => writePref("lucent-map-area-cache", { ...done, [cell]: Date.now() }))
      .catch(() => undefined)
      .finally(() => {
        cachingArea.current = false
      })
  }, [gps.fix, mapState, mapGen])

  // where I am, and following it while driving
  useEffect(() => {
    const h = handleRef.current
    if (!h) return
    h.setMe(gps.fix)
    if (follow && gps.fix) h.jumpTo(gps.fix.lat, gps.fix.lng, Math.max(h.view().zoom, 16))
  }, [gps.fix, follow, mapState, mapGen])

  useEffect(() => {
    const h = handleRef.current
    if (!h) return
    return h.onUserMove(() => setFollow(false))
  }, [mapState, mapGen])

  // The very first visit has no remembered view: go to where the phone is
  // the moment GPS answers, instead of leaving the founder over Muscat.
  const centredOnFirstFix = useRef(false)
  useEffect(() => {
    if (centredOnFirstFix.current || !gps.fix || mapState !== "ready") return
    centredOnFirstFix.current = true
    if (arrival || readPref("lucent-map-view", null)) return
    handleRef.current?.flyTo(gps.fix.lat, gps.fix.lng, 16)
  }, [gps.fix, mapState, arrival])

  useEffect(() => {
    const h = handleRef.current
    if (!h) return
    return h.onPick((item) => {
      if (item.t === "c") return
      setPanel(null)
      setSelection({ kind: item.t === "o" ? "office" : "building", id: item.id, pending: pendingIds.has(item.id) })
    })
  }, [mapState, mapGen, pendingIds])

  const statusCounts = useMemo(() => {
    const counts: Partial<Record<MapStatus, number>> = {}
    for (const it of data?.items ?? []) {
      if (it.t === "c") for (const [s, n] of Object.entries(it.st)) counts[s as MapStatus] = (counts[s as MapStatus] ?? 0) + (n ?? 0)
      else counts[it.s] = (counts[it.s] ?? 0) + 1
    }
    return counts
  }, [data])

  // ── capture ─────────────────────────────────────────────────────────────

  /** The nearest pin already on screen within the duplicate radius. */
  const nearestOnScreen = (at: { lat: number; lng: number }, except: string) => {
    let best: DupPrompt["existing"] | null = null
    let bestD = Infinity
    for (const it of [...items, ...pending]) {
      if (it.t === "c" || it.id === except) continue
      const d = distanceM(at, it)
      if (d <= DUPLICATE_RADIUS_M && d < bestD) {
        bestD = d
        best = { t: it.t === "o" ? "o" : "b", id: it.id, name: it.n ?? null }
      }
    }
    return best ? { existing: best, distance: Math.round(bestD) } : null
  }

  const captureBuilding = async (
    method: CaptureMethod,
    fields: Record<string, unknown> = {},
    given?: GpsFix | { lat: number; lng: number; accuracy: number | null } | null
  ): Promise<{ id: string } | null> => {
    const fix = given ?? (await gps.fixNow())
    const center = handleRef.current?.view().center
    const where = fix ?? center ?? null
    if (!where) {
      toast.error(t("gps.none"))
      return null
    }
    const accuracy = fix?.accuracy ?? null
    const poor = !fix || (accuracy !== null && accuracy > POOR_ACCURACY_M)
    const id = newId()
    const payload = {
      id,
      lat: where.lat,
      lng: where.lng,
      gps_accuracy_m: accuracy,
      capture_method: method,
      needs_review: method === "voice" || method === "photo" || poor,
      captured_at: new Date().toISOString(),
      ...fields,
    }
    await enqueue("capture", { kind: "building", payload })
    if (!follow) {
      const h = handleRef.current
      if (h) h.jumpTo(where.lat, where.lng, Math.max(h.view().zoom, 16))
    }
    if (!fix) toast(t("gps.none"))
    else if (poor) toast(t("gps.poor", { m: Math.round(accuracy ?? 0) }))
    const near = nearestOnScreen(where, id)
    if (near) {
      askedAbout.current.add(id)
      setDup({ newId: id, ...near, carry: carried(payload) })
    }
    return { id }
  }

  /** "Saved" — with a way straight into the new pin, to add its people, photos or place. */
  const savedToast = (message: string, pin: { id: string; kind: Selection["kind"] }) =>
    toast.success(message, {
      action: {
        label: t("quick.openPin"),
        onClick: () => {
          setPanel(null)
          setSelection({ kind: pin.kind, id: pin.id })
        },
      },
    })

  const attachMedia = async (pinId: string, kind: "voice" | "photo" | "office_photo", blob: Blob, name: string) => {
    const moved = retarget.current.get(pinId)
    const as = moved && kind !== "voice" ? (moved.t === "o" ? "office_photo" : "photo") : kind
    await enqueue("media", { kind: as, id: moved?.id ?? pinId, mediaId: newId(), name }, blob)
  }

  const onVoice = async () => {
    if (recorder.recording) {
      recorder.stop()
      return
    }
    const pin = captureBuilding("voice")
    const started = await recorder.start((blob, seconds) => {
      void pin.then((p) => {
        if (!p || !blob || seconds < 1) return
        void attachMedia(p.id, "voice", blob, `voice.${audioExtension(blob.type)}`).then(() => {
          const moved = retarget.current.get(p.id)
          savedToast(t("voice.done"), { id: moved?.id ?? p.id, kind: moved?.t === "o" ? "office" : "building" })
        })
      })
    })
    const p = await pin
    if (p) toast.success(started ? t("voice.saved") : t("voice.denied"))
  }

  const onPhotoFile = async (file: File) => {
    try {
      const { blob, fix } = await preparePhoto(file)
      const pin = await captureBuilding("photo", {}, fix ? { lat: fix.lat, lng: fix.lng, accuracy: fix.accuracy } : undefined)
      if (!pin) return
      await attachMedia(pin.id, "photo", blob, "photo.jpg")
      savedToast(fix ? t("photo.savedExif") : t("photo.saved"), { id: pin.id, kind: "building" })
    } catch {
      toast.error(t("photo.failed"))
    }
  }

  const onQuickSave = async (draft: QuickDraft) => {
    // every number entered: the first two are the sign's, any more are contacts
    const numbers = [...(draft.phones ?? []), ...(draft.phone && draft.phone.length >= 8 ? [draft.phone] : [])].filter(
      (n, i, all) => all.indexOf(n) === i
    )
    const phone = numbers[0]
    // ...and after them, every person added on the last step
    const contacts = [...numbers.slice(2).map((n) => ({ id: newId(), phone: n })), ...(draft.contacts ?? [])]
    let pinId: string
    if (draft.target === "office") {
      const fix = draft.fix ?? (await gps.fixNow())
      const where = fix ?? handleRef.current?.view().center
      if (!where) {
        toast.error(t("gps.none"))
        return
      }
      pinId = newId()
      await enqueue("capture", {
        kind: "office",
        payload: {
          id: pinId,
          lat: where.lat,
          lng: where.lng,
          gps_accuracy_m: fix?.accuracy ?? null,
          business_type: draft.businessType ?? "unknown",
          phone,
          phone_2: numbers[1],
          contacts,
          captured_at: new Date().toISOString(),
        },
      })
    } else {
      const pin = await captureBuilding(
        "quick",
        {
          kind: draft.kind ?? "unknown",
          offers: draft.offers ?? "unknown",
          sign_phone: phone,
          sign_phone_2: numbers[1],
          sign_present: phone ? true : undefined,
          contacts,
        },
        draft.fix
      )
      if (!pin) return
      pinId = pin.id
    }
    // the photos queue behind the pin, so they always arrive after it
    for (const photo of draft.photos ?? []) {
      await attachMedia(pinId, draft.target === "office" ? "office_photo" : "photo", photo.blob, "photo.jpg")
    }
    savedToast(t("quick.saved"), { id: pinId, kind: draft.target })
  }

  // ── the duplicate guard's answer ────────────────────────────────────────
  const answerDup = async (same: boolean) => {
    const d = dup
    setDup(null)
    if (!d || !same) return
    const toOffice = d.existing.t === "o"
    const pinKey = toOffice ? "office_id" : "building_id"
    retarget.current.set(d.newId, { id: d.existing.id, t: d.existing.t })
    // what is queued for the new pin goes to the one already there: photos,
    // calls and notes, people. Its own edits are dropped with it.
    const repoint = (body: Record<string, unknown>) => {
      const rest = { ...body }
      delete rest.building_id
      delete rest.office_id
      return { ...rest, [pinKey]: d.existing.id }
    }
    await rewrite(
      (e) => entryPinId(e) === d.newId && (e.op === "media" || e.op === "visit" || e.op === "contact"),
      (e) =>
        e.op === "media"
          ? {
              ...e,
              body: { ...e.body, id: d.existing.id, kind: e.body.kind === "voice" ? "voice" : toOffice ? "office_photo" : "photo" },
            }
          : e.op === "visit"
            ? { ...e, body: { ...e.body, payload: repoint((e.body.payload ?? {}) as Record<string, unknown>) } }
            : { ...e, body: repoint(e.body) }
    )
    const own = outbox.entries.filter(
      (e) => entryPinId(e) === d.newId && (e.op === "capture" || e.op === "update" || e.op === "convert" || e.op === "delete")
    )
    for (const e of own) await discard(e.key)
    // already on the server: it is deleted there, which takes nothing it carried
    if (!own.some((e) => e.op === "capture")) await enqueue("delete", { kind: "building", id: d.newId })
    // the numbers and people captured with it move over, so nothing typed is lost
    for (const contact of d.carry) await enqueue("contact", { ...contact, [pinKey]: d.existing.id })
    await enqueue("visit", {
      payload: {
        id: newId(),
        [pinKey]: d.existing.id,
        kind: "drive_by",
        occurred_at: new Date().toISOString(),
      },
    })
    setSelection({ kind: d.existing.t === "o" ? "office" : "building", id: d.existing.id })
    toast(t("dup.merged"))
  }

  useEffect(() => {
    if (!dup) return
    const timer = setTimeout(() => setDup(null), 15_000)
    return () => clearTimeout(timer)
  }, [dup])

  // ── the detail sheet's writes ───────────────────────────────────────────
  const onEdit = (sel: Selection, patch: Record<string, unknown>) =>
    void enqueue("update", { kind: sel.kind, id: sel.id, patch })
  const onVisit = (sel: Selection, visit: { kind: string; outcome?: string | null; note?: string | null }) =>
    void enqueue("visit", {
      payload: {
        id: newId(),
        [sel.kind === "office" ? "office_id" : "building_id"]: sel.id,
        kind: visit.kind,
        outcome: visit.outcome ?? null,
        note: visit.note ?? null,
        occurred_at: new Date().toISOString(),
      },
    })
  const onDelete = (sel: Selection) => {
    void enqueue("delete", { kind: sel.kind, id: sel.id })
    setSelection(null)
    toast(t("detail.deleted"))
  }
  /** A pin that never left the phone is simply forgotten, with everything queued behind it. */
  const onDiscardPending = async (sel: Selection) => {
    for (const e of entriesOfPin(outbox.entries, sel.id)) await discard(e.key)
    setSelection(null)
    toast(t("detail.deleted"))
  }
  const confirmMove = () => {
    const h = handleRef.current
    if (!h) return
    const c = h.view().center
    if (placing) {
      placing.done({ lat: c.lat, lng: c.lng })
      setPlacing(null)
      return
    }
    if (!moving) return
    void enqueue("update", { kind: moving.kind, id: moving.id, patch: { lat: c.lat, lng: c.lng } })
    toast.success(t("move.done"))
    setSelection(moving)
    setMoving(null)
  }
  const cancelMove = () => {
    placing?.done(null)
    setPlacing(null)
    setMoving(null)
  }

  /** Quick capture hands the map over: the crosshair starts where its pin would go. */
  const startPlacing = (at: { lat: number; lng: number } | null, done: Placing["done"]) => {
    setFollow(false)
    const h = handleRef.current
    if (h && at) h.flyTo(at.lat, at.lng, Math.max(h.view().zoom, 18))
    setPlacing({ done })
  }
  const crosshair = Boolean(moving || placing)

  // ── chrome ──────────────────────────────────────────────────────────────
  const waiting = outbox.entries.filter((e) => !e.failed).length
  const failedCount = outbox.entries.filter((e) => e.failed).length
  const filterCount = activeFilterCount(filters)
  const accuracy = gps.fix?.accuracy ?? null
  const remaining = VOICE_MAX_SECONDS - recorder.seconds

  const locateMe = () => {
    const h = handleRef.current
    if (!h) return
    if (gps.fix) {
      if (follow) setFollow(false)
      else {
        setFollow(true)
        h.flyTo(gps.fix.lat, gps.fix.lng, Math.max(h.view().zoom, 16))
      }
    } else toast(gps.error === "denied" ? t("gps.denied") : t("gps.waiting"))
  }

  const roundBtn =
    "pointer-events-auto inline-flex items-center justify-center rounded-full bg-card text-foreground shadow-[0_4px_16px_-4px_rgba(15,23,42,0.35)] active:scale-95"

  // Portalled to <body>: a page-entrance transform on any ancestor would
  // otherwise become the containing block and trap "fixed" inside the page.
  return createPortal(
    <div className="map-root fixed inset-0 z-[60] bg-page">
      {/* The library styles its container `position: relative`, and in the
          production CSS order that wins over `absolute` — the box collapsed
          to 0 px and the map drew into nothing. The positioning lives on a
          wrapper the library never touches; the container just fills it. */}
      {/* `isolate`: whatever the map library stacks inside (Google's own
          notices carry huge z-indexes) stays under the controls. */}
      <div className="absolute inset-0 isolate">
        <div ref={containerRef} className="size-full" aria-label={t("title")} role="application" />
      </div>

      {mapState === "loading" && (
        <div className="pointer-events-none absolute inset-0 flex items-center justify-center text-sm text-muted-foreground">
          {t("loadingMap")}
        </div>
      )}
      {mapState === "failed" && (
        <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 p-6 text-center">
          <p className="max-w-sm text-sm text-muted-foreground">{t("mapFailed")}</p>
          <Button type="button" onClick={() => window.location.reload()}>
            {t("reload")}
          </Button>
        </div>
      )}

      {/* ── top: menu, search, filters; the outbox and GPS beneath ── */}
      <div className="pointer-events-none absolute inset-x-0 top-0 flex flex-col gap-2 px-3 pt-[max(env(safe-area-inset-top),0.75rem)]">
        <div className="flex items-center gap-2 lg:max-w-xl">
          <button type="button" className={cn(roundBtn, "size-12")} onClick={() => setPanel("menu")} aria-label={t("menu.title")}>
            <MenuIcon className="size-5" aria-hidden />
          </button>
          <button
            type="button"
            onClick={() => setPanel("search")}
            className={cn(roundBtn, "h-12 min-w-0 flex-1 justify-start gap-2 px-4 text-[15px] text-muted-foreground")}
          >
            <SearchIcon className="size-5 shrink-0" aria-hidden />
            <span className="truncate">{t("search.placeholder")}</span>
          </button>
          <button type="button" className={cn(roundBtn, "relative size-12")} onClick={() => setPanel("filters")} aria-label={t("filters.title")}>
            <SlidersHorizontalIcon className="size-5" aria-hidden />
            {filterCount > 0 && (
              <span className="absolute -top-1 -end-1 flex size-5 items-center justify-center rounded-full bg-ink text-[11px] font-semibold text-ink-foreground">
                {filterCount}
              </span>
            )}
          </button>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {(waiting > 0 || failedCount > 0 || !outbox.online || outbox.blocked) && (
            <button
              type="button"
              onClick={() => setPanel("outbox")}
              className={cn(roundBtn, "h-9 gap-2 px-3 text-sm font-medium", (failedCount > 0 || outbox.blocked) && "text-destructive-ink")}
            >
              {!outbox.online && <CloudOffIcon className="size-4" aria-hidden />}
              {outbox.blocked
                ? t("authBlocked")
                : waiting > 0
                  ? t("pending", { count: formatNumber(waiting, locale, 0) })
                  : failedCount > 0
                    ? t("failedCount", { count: failedCount })
                    : t("offline")}
            </button>
          )}
          <span className={cn(roundBtn, "pointer-events-none h-9 px-3 text-sm text-muted-foreground")}>
            {gps.error === "denied"
              ? t("gps.deniedShort")
              : accuracy === null
                ? t("gps.waiting")
                : t("gps.accuracy", { m: formatNumber(accuracy, locale, 0) })}
          </span>
          {drive.active && (
            <span className={cn(roundBtn, "pointer-events-none h-9 gap-2 px-3 text-sm font-medium")}>
              <span className="map-breathe size-2.5 rounded-full bg-brand-ink" aria-hidden />
              {t("drive.recording", { km: formatNumber(drive.distanceM / 1000, locale, 1) })}
            </span>
          )}
          {loading && <span className={cn(roundBtn, "pointer-events-none h-9 px-3 text-sm text-muted-foreground")}>{t("loading")}</span>}
          {data?.truncated && (
            <span className={cn(roundBtn, "pointer-events-none h-9 px-3 text-sm text-muted-foreground")}>{t("truncated")}</span>
          )}
        </div>
      </div>

      {/* ── moving a pin, or placing a new one: the crosshair is where it will land ── */}
      {crosshair && (
        <>
          <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
            <CrosshairIcon className="size-10 text-ink drop-shadow" aria-hidden />
          </div>
          <div className="absolute inset-x-3 bottom-[max(env(safe-area-inset-bottom),1rem)] z-[65] mx-auto flex max-w-md flex-col gap-3 rounded-[1.5rem] bg-card p-4 shadow-xl">
            <p className="text-sm">{t("move.hint")}</p>
            <div className="grid grid-cols-2 gap-2">
              <Button type="button" variant="secondary" onClick={cancelMove}>
                {t("move.cancel")}
              </Button>
              <Button type="button" onClick={confirmMove}>
                {t("move.confirm")}
              </Button>
            </div>
          </div>
        </>
      )}

      {/* ── the duplicate guard: asked, never blocking ── */}
      {dup && !crosshair && (
        <div className="absolute inset-x-3 bottom-[calc(max(env(safe-area-inset-bottom),1rem)+9rem)] z-[66] mx-auto flex max-w-md flex-col gap-3 rounded-[1.5rem] bg-card p-4 shadow-xl" role="alertdialog">
          <p className="text-[15px] font-medium">{t("dup.question", { m: formatNumber(dup.distance, locale, 0) })}</p>
          <div className="grid grid-cols-2 gap-2">
            <Button type="button" variant="secondary" onClick={() => void answerDup(true)}>
              {t("dup.same")}
            </Button>
            <Button type="button" onClick={() => void answerDup(false)}>
              {t("dup.different")}
            </Button>
          </div>
        </div>
      )}

      {/* ── the lower third: capture ── */}
      {!crosshair && (
        <div className="pointer-events-none absolute inset-x-0 bottom-0 flex flex-col items-center gap-2 px-4 pb-[max(env(safe-area-inset-bottom),1rem)]">
          <div className="flex w-full max-w-md items-end justify-between">
            <span className="w-16" />
            <span className="w-16" />
            <div className="mb-2 flex flex-col items-center gap-2">
              <button
                type="button"
                onClick={() => void toggleDrive()}
                className={cn(roundBtn, "size-14", drive.active && "bg-ink text-ink-foreground")}
                aria-label={drive.active ? t("drive.stop") : t("drive.start")}
                aria-pressed={drive.active}
              >
                <RouteIcon className="size-6" aria-hidden />
              </button>
              <button
                type="button"
                onClick={locateMe}
                className={cn(roundBtn, "size-14", follow && "bg-ink text-ink-foreground")}
                aria-label={follow ? t("follow.off") : t("follow.on")}
                aria-pressed={follow}
              >
                {follow ? <LocateFixedIcon className="size-6" aria-hidden /> : <LocateIcon className="size-6" aria-hidden />}
              </button>
            </div>
          </div>
          <div className="flex w-full max-w-md items-center justify-between gap-4">
            <button
              type="button"
              onClick={() => setPanel("quick")}
              className={cn(roundBtn, "size-16 flex-col gap-0.5 text-xs font-medium")}
              aria-label={t("quick.open")}
            >
              <ZapIcon className="size-6" aria-hidden />
              {t("quick.short")}
            </button>

            <div className="relative flex flex-col items-center">
              {recorder.recording && <span className="map-breathe absolute top-0 size-28 rounded-full bg-brand-accent" aria-hidden />}
              <button
                type="button"
                onClick={() => void onVoice()}
                className={cn(
                  "pointer-events-auto relative flex size-28 items-center justify-center rounded-full bg-ink text-ink-foreground shadow-[0_10px_30px_-8px_rgba(15,23,42,0.55)] active:scale-95",
                  recorder.recording && "ring-4 ring-brand-accent"
                )}
                aria-label={recorder.recording ? t("voice.stop") : t("voice.tap")}
              >
                {recorder.recording ? (
                  <span className="flex flex-col items-center gap-1">
                    <SquareIcon className="size-8 fill-current" aria-hidden />
                    <span className="text-sm tabular-nums">{remaining}</span>
                  </span>
                ) : (
                  <MicIcon className="size-11" aria-hidden />
                )}
              </button>
              <span className="pointer-events-none mt-1.5 rounded-full bg-card/90 px-2.5 py-0.5 text-xs font-medium text-foreground shadow-sm">
                {recorder.recording ? t("voice.stop") : t("voice.tap")}
              </span>
            </div>

            <button
              type="button"
              onClick={() => photoInput.current?.click()}
              className={cn(roundBtn, "size-16 flex-col gap-0.5 text-xs font-medium")}
              aria-label={t("photo.take")}
            >
              <CameraIcon className="size-6" aria-hidden />
              {t("photo.short")}
            </button>
          </div>
        </div>
      )}

      <input
        ref={photoInput}
        type="file"
        accept="image/*"
        capture="environment"
        className="hidden"
        onChange={(e) => {
          const file = e.target.files?.[0]
          e.target.value = ""
          if (file) void onPhotoFile(file)
        }}
      />

      {panel === "quick" && (
        <QuickCapture
          onClose={() => setPanel(null)}
          gpsFix={gps.fix}
          gpsError={gps.error}
          fixNow={gps.fixNow}
          onPlace={startPlacing}
          onSave={onQuickSave}
        />
      )}
      {panel === "filters" && (
        <FiltersPanel filters={filters} onChange={setFilters} onClose={() => setPanel(null)} statusCounts={statusCounts} />
      )}
      {panel === "search" && (
        <SearchPanel
          onClose={() => setPanel(null)}
          onPick={(hit) => {
            setPanel(null)
            setFollow(false)
            handleRef.current?.flyTo(hit.lat, hit.lng, 17)
            setSelection({ kind: hit.t === "o" ? "office" : "building", id: hit.id })
          }}
        />
      )}
      {panel === "menu" && (
        <MenuPanel
          onClose={() => setPanel(null)}
          layer={layer}
          onLayer={setLayer}
          showDrives={showDrives}
          onShowDrives={setShowDrives}
          onDrivesChanged={() => {
            const v = handleRef.current?.view()
            if (v) loadTracks(v, true)
          }}
          heat={heat}
          onHeat={setHeat}
          bounds={view?.bounds ?? null}
          transcription={transcription}
        />
      )}
      {panel === "outbox" && <OutboxPanel state={outbox} onClose={() => setPanel(null)} />}

      {selection && !panel && !crosshair && (
        <DetailPanel
          key={`${selection.kind}-${selection.id}`}
          // "still on the phone" is read live: the sheet turns into the server's copy the moment the pin arrives
          selection={{ ...selection, pending: pendingIds.has(selection.id) }}
          entries={outbox.entries}
          refreshKey={detailRefresh}
          online={outbox.online}
          onClose={() => setSelection(null)}
          onEdit={onEdit}
          onVisit={onVisit}
          onDelete={onDelete}
          onMove={(sel, at) => {
            setMoving(sel)
            setFollow(false)
            handleRef.current?.flyTo(at.lat, at.lng, Math.max(handleRef.current.view().zoom, 18))
          }}
          onAddPhoto={(sel, file) =>
            void preparePhoto(file)
              .then(({ blob }) => attachMedia(sel.id, sel.kind === "office" ? "office_photo" : "photo", blob, "photo.jpg"))
              .then(() => toast.success(t("photo.added")))
              .catch(() => toast.error(t("photo.failed")))
          }
          onSelect={(sel, at) => {
            handleRef.current?.flyTo(at.lat, at.lng, 17)
            setSelection(sel)
          }}
          onDiscardPending={(sel) => void onDiscardPending(sel)}
          onContactSave={(sel, contact) =>
            void enqueue("contact", {
              ...contact,
              [sel.kind === "office" ? "office_id" : "building_id"]: sel.id,
            })
          }
          onContactDelete={(_sel, id) => void enqueue("contact-delete", { id })}
        />
      )}
    </div>,
    document.body
  )
}
