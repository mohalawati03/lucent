/// <reference types="google.maps" />

import { MAP_STATUSES, STATUS_COLORS, type PinItem, type ViewportItem } from "@/lib/map/types"

import type { LayerMode, MapHandle, MapView, MeFix } from "./map-provider"

/**
 * THE GOOGLE MAPS PROVIDER (founder brief §5) — used only when
 * NEXT_PUBLIC_GOOGLE_MAPS_KEY is set; otherwise, and whenever Google refuses
 * the key, the screen stays on MapLibre. Same five verbs, same pins:
 * AdvancedMarkerElement for every building, office and cluster (at most ~700
 * on screen — the database never sends more), polylines for drives, and the
 * map's own roadmap / satellite / hybrid. Arabic labels and region OM.
 *
 * Google numbers zoom on the standard 256-px tiles, which is the map's own
 * contract, so no conversion happens here. Google retired its heatmap layer;
 * the heat map is drawn as density circles under the pins instead.
 */

type Google = typeof google

let loading: Promise<Google> | null = null

/** Google's own bootstrap loader, inlined: one script, libraries on demand. */
const loadGoogle = (key: string, language: string): Promise<Google> => {
  if (loading) return loading
  loading = new Promise<Google>((resolve, reject) => {
    const w = window as unknown as { google?: Google; __lucentGoogleReady?: () => void }
    if (w.google?.maps?.importLibrary) {
      resolve(w.google)
      return
    }
    w.__lucentGoogleReady = () => resolve(w.google as Google)
    const params = new URLSearchParams({
      key,
      v: "weekly",
      language,
      region: "OM",
      loading: "async",
      callback: "__lucentGoogleReady",
    })
    const script = document.createElement("script")
    script.src = `https://maps.googleapis.com/maps/api/js?${params.toString()}`
    script.async = true
    script.onerror = () => {
      loading = null
      reject(new Error("Google Maps could not load"))
    }
    document.head.append(script)
  })
  return loading
}

const statusColor = (s: string) => STATUS_COLORS[(MAP_STATUSES as readonly string[]).includes(s) ? (s as keyof typeof STATUS_COLORS) : "not_contacted"]

const compactCount = (n: number) => (n >= 10_000 ? `${Math.round(n / 1000)}k` : n >= 1000 ? `${(n / 1000).toFixed(1)}k` : String(n))

/** The pin's face: the same encoding as the MapLibre layers (round, ring, hollow, square). */
const pinElement = (item: PinItem | ViewportItem, pending: boolean): HTMLElement => {
  const el = document.createElement("div")
  el.style.cursor = "pointer"
  if (item.t === "c") {
    const size = item.count >= 1000 ? 60 : item.count >= 250 ? 50 : item.count >= 50 ? 40 : item.count >= 10 ? 32 : 26
    el.style.cssText += `width:${size}px;height:${size}px;border-radius:9999px;background:rgba(31,42,68,0.88);border:2px solid #fff;color:#fff;display:flex;align-items:center;justify-content:center;font:600 12px system-ui,sans-serif;box-shadow:0 2px 6px rgba(15,23,42,.3)`
    el.textContent = compactCount(item.count)
    return el
  }
  const color = statusColor(item.s)
  if (pending) {
    el.style.cssText += `width:16px;height:16px;border-radius:9999px;background:${STATUS_COLORS.no_contact_info};opacity:.8;outline:2px dashed #1f2a44;outline-offset:3px`
    return el
  }
  if (item.t === "o") {
    el.style.cssText += `width:16px;height:16px;border-radius:4px;background:${color};border:2.5px solid #fff;box-shadow:0 1px 4px rgba(15,23,42,.35)`
    return el
  }
  const hollow = item.sp === false
  el.style.cssText += `width:14px;height:14px;border-radius:9999px;${hollow ? `background:transparent;border:2.5px solid ${color}` : `background:${color};border:1.5px solid #fff`};${item.ph ? `box-shadow:0 0 0 3px #fff,0 0 0 5px ${color}` : "box-shadow:0 1px 3px rgba(15,23,42,.3)"}`
  return el
}

export const createGoogleMap = async (
  container: HTMLElement,
  opts: {
    key: string
    mapId: string | null
    locale: "ar" | "en"
    center: { lat: number; lng: number }
    zoom: number
    layer: LayerMode
    onAuthFailure: () => void
  }
): Promise<MapHandle> => {
  // Google calls this global when it refuses the key (wrong referrer, no
  // billing). Before the first frame that fails the start; after it, the
  // screen swaps providers.
  let refuseStart: (error: Error) => void = () => undefined
  const refused = new Promise<never>((_, reject) => {
    refuseStart = reject
  })
  refused.catch(() => undefined)
  ;(window as unknown as { gm_authFailure?: () => void }).gm_authFailure = () => {
    refuseStart(new Error("Google Maps refused the key"))
    opts.onAuthFailure()
  }

  const g = await loadGoogle(opts.key, opts.locale)
  const { Map } = (await g.maps.importLibrary("maps")) as google.maps.MapsLibrary
  const { AdvancedMarkerElement } = (await g.maps.importLibrary("marker")) as google.maps.MarkerLibrary

  // Google draws into an element of its own: after a refusal it keeps working
  // on its DOM for a while, and none of that may land in the next map's box
  const host = document.createElement("div")
  host.style.cssText = "width:100%;height:100%"
  container.append(host)

  const map = new Map(host, {
    center: opts.center,
    zoom: Math.round(opts.zoom),
    mapId: opts.mapId || "DEMO_MAP_ID",
    disableDefaultUI: true,
    gestureHandling: "greedy",
    clickableIcons: false,
    mapTypeId: opts.layer === "map" ? "roadmap" : opts.layer,
  })

  const viewCbs = new Set<(v: MapView) => void>()
  const pickCbs = new Set<(item: ViewportItem) => void>()
  const userCbs = new Set<() => void>()

  const currentView = (): MapView => {
    const b = map.getBounds()
    const c = map.getCenter()
    const ne = b?.getNorthEast()
    const sw = b?.getSouthWest()
    return {
      bounds: {
        west: sw?.lng() ?? opts.center.lng - 0.05,
        south: sw?.lat() ?? opts.center.lat - 0.05,
        east: ne?.lng() ?? opts.center.lng + 0.05,
        north: ne?.lat() ?? opts.center.lat + 0.05,
      },
      zoom: map.getZoom() ?? opts.zoom,
      center: { lat: c?.lat() ?? opts.center.lat, lng: c?.lng() ?? opts.center.lng },
    }
  }

  const listeners = [
    map.addListener("idle", () => {
      const v = currentView()
      viewCbs.forEach((cb) => cb(v))
    }),
    map.addListener("dragstart", () => userCbs.forEach((cb) => cb())),
  ]

  // wait for the first idle, so view() has bounds — unless the key is refused first
  try {
    await Promise.race([
      new Promise<void>((resolve) => {
        const once = map.addListener("idle", () => {
          once.remove()
          resolve()
        })
      }),
      refused,
    ])
  } catch (error) {
    host.remove()
    throw error
  }

  // ── pins, kept by key so a re-read moves nothing that did not change ─────
  const markers = new globalThis.Map<string, { marker: google.maps.marker.AdvancedMarkerElement; sig: string; el: HTMLElement }>()
  let selected: string | null = null

  const keyOf = (it: ViewportItem) => (it.t === "c" ? `c:${it.lat.toFixed(5)}:${it.lng.toFixed(5)}:${it.count}` : `${it.t}:${it.id}`)
  const sigOf = (it: ViewportItem, pending: boolean) =>
    it.t === "c" ? String(it.count) : `${it.s}|${it.sp}|${it.ph}|${pending}|${it.lat}|${it.lng}`

  const mark = (id: string | null) => {
    for (const [key, m] of markers) {
      const on = id !== null && key.endsWith(`:${id}`)
      m.el.style.transform = on ? "scale(1.45)" : ""
      m.marker.zIndex = on ? 1000 : null
    }
  }

  // ── drives ─────────────────────────────────────────────────────────────
  let trackLines: google.maps.Polyline[] = []
  let liveLines: google.maps.Polyline[] = []
  const drawLines = (lines: [number, number][][], strong: boolean) =>
    lines
      .filter((l) => l.length >= 2)
      .map(
        (l) =>
          new g.maps.Polyline({
            map,
            path: l.map(([lng, lat]) => ({ lat, lng })),
            strokeColor: strong ? "#3049c4" : "#4f6bd8",
            strokeOpacity: strong ? 0.85 : 0.42,
            strokeWeight: strong ? 5 : 4,
            clickable: false,
            zIndex: strong ? 2 : 1,
          })
      )

  // ── heat (density circles) and where I am ────────────────────────────
  let heat = false
  let heatCircles: google.maps.Circle[] = []
  let lastItems: ViewportItem[] = []
  const drawHeat = () => {
    heatCircles.forEach((c) => c.setMap(null))
    heatCircles = []
    if (!heat) return
    const metresPerPx = (156543.03 * Math.cos(((map.getCenter()?.lat() ?? 23.6) * Math.PI) / 180)) / 2 ** (map.getZoom() ?? 12)
    for (const it of lastItems) {
      const weight = it.t === "c" ? it.count : 1
      heatCircles.push(
        new g.maps.Circle({
          map,
          center: { lat: it.lat, lng: it.lng },
          radius: metresPerPx * Math.min(60, 12 + Math.sqrt(weight) * 4),
          fillColor: "#6c70d6",
          fillOpacity: Math.min(0.5, 0.12 + Math.log10(weight + 1) * 0.12),
          strokeOpacity: 0,
          clickable: false,
        })
      )
    }
  }

  let meDot: google.maps.marker.AdvancedMarkerElement | null = null
  let meRing: google.maps.Circle | null = null

  const handle: MapHandle = {
    setItems(items, pending) {
      lastItems = items
      const pendingIds = new Set(pending.map((p) => p.id))
      const next = new globalThis.Map<string, { item: ViewportItem; pending: boolean }>()
      for (const it of items) next.set(keyOf(it), { item: it, pending: false })
      for (const p of pending) next.set(keyOf(p), { item: p, pending: true })

      for (const [key, m] of markers) {
        if (!next.has(key)) {
          m.marker.map = null
          markers.delete(key)
        }
      }
      for (const [key, { item, pending: isPending }] of next) {
        const sig = sigOf(item, isPending || pendingIds.has(key.split(":")[1] ?? ""))
        const existing = markers.get(key)
        if (existing && existing.sig === sig) continue
        if (existing) existing.marker.map = null
        const el = pinElement(item, isPending)
        const marker = new AdvancedMarkerElement({
          map,
          position: { lat: item.lat, lng: item.lng },
          content: el,
          title: item.t === "c" ? String(item.count) : (item.n ?? undefined),
        })
        el.addEventListener("click", (e) => {
          e.stopPropagation()
          if (item.t === "c") {
            map.panTo({ lat: item.lat, lng: item.lng })
            map.setZoom(Math.min((map.getZoom() ?? 12) + 2, 15))
          }
          pickCbs.forEach((cb) => cb(item))
        })
        markers.set(key, { marker, sig, el })
      }
      mark(selected)
      if (heat) drawHeat()
    },
    setSelected(id) {
      selected = id
      mark(id)
    },
    setTracks(lines) {
      trackLines.forEach((l) => l.setMap(null))
      trackLines = drawLines(lines, false)
    },
    setLiveTrack(pieces) {
      liveLines.forEach((l) => l.setMap(null))
      liveLines = drawLines(pieces, true)
    },
    setLayer(mode) {
      map.setMapTypeId(mode === "map" ? "roadmap" : mode)
    },
    setHeat(on) {
      heat = on
      for (const [key, m] of markers) if (key.startsWith("c:")) m.marker.map = on ? null : map
      drawHeat()
    },
    setMe(fix: MeFix | null) {
      if (!fix) {
        if (meDot) meDot.map = null
        meRing?.setMap(null)
        meDot = null
        meRing = null
        return
      }
      if (!meDot) {
        const el = document.createElement("div")
        el.style.cssText = "width:14px;height:14px;border-radius:9999px;background:#3d63d8;border:2.5px solid #fff;box-shadow:0 1px 4px rgba(15,23,42,.35)"
        meDot = new AdvancedMarkerElement({ map, position: fix, content: el, zIndex: 2000 })
        meRing = new g.maps.Circle({ map, center: fix, radius: fix.accuracy ?? 0, fillColor: "#5b7bd5", fillOpacity: 0.12, strokeColor: "#5b7bd5", strokeOpacity: 0.4, strokeWeight: 1, clickable: false })
      } else {
        meDot.position = fix
        meRing?.setCenter(fix)
        meRing?.setRadius(fix.accuracy ?? 0)
      }
    },
    flyTo(lat, lng, zoom) {
      map.panTo({ lat, lng })
      if (zoom !== undefined) map.setZoom(Math.round(zoom))
    },
    jumpTo(lat, lng, zoom) {
      map.panTo({ lat, lng })
      if (zoom !== undefined) map.setZoom(Math.round(zoom))
    },
    view: currentView,
    onView(cb) {
      viewCbs.add(cb)
      return () => viewCbs.delete(cb)
    },
    onPick(cb) {
      pickCbs.add(cb)
      return () => pickCbs.delete(cb)
    },
    onUserMove(cb) {
      userCbs.add(cb)
      return () => userCbs.delete(cb)
    },
    resize() {
      /* Google follows its container by itself */
    },
    destroy() {
      viewCbs.clear()
      pickCbs.clear()
      userCbs.clear()
      // after a refusal Google has already torn its map down and its own
      // teardown throws (measured: marker `map = null` → getRootNode of
      // undefined), so every step is quiet and the element goes regardless
      const quietly = (step: () => void) => {
        try {
          step()
        } catch {
          /* already gone */
        }
      }
      listeners.forEach((l) => quietly(() => l.remove()))
      for (const m of markers.values()) {
        quietly(() => {
          m.marker.map = null
        })
      }
      markers.clear()
      for (const line of [...trackLines, ...liveLines]) quietly(() => line.setMap(null))
      heatCircles.forEach((c) => quietly(() => c.setMap(null)))
      quietly(() => {
        if (meDot) meDot.map = null
      })
      quietly(() => meRing?.setMap(null))
      host.remove()
    },
  }
  return handle
}
