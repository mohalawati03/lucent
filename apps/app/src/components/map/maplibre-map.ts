import type {
  ExpressionSpecification,
  GeoJSONSource,
  LayerSpecification,
  Map as MapLibreMap,
  MapGeoJSONFeature,
  StyleSpecification,
} from "maplibre-gl"

import { MAP_STATUSES, STATUS_COLORS, type PinItem, type ViewportItem } from "@/lib/map/types"

import type { LayerMode, MapHandle, MapView, MeFix } from "./map-provider"

/**
 * THE MAPLIBRE PROVIDER — WebGL, so 500 pins and a few hundred clusters draw
 * as one layer each and pan at frame rate (brief §4). Streets are OpenFreeMap's
 * "liberty" style with its labels switched to Arabic (or English); satellite
 * and hybrid are Esri World Imagery under the same labels. No API key anywhere.
 *
 * Pins, drawn from data alone (brief §2):
 *   round                     a building, in its status colour
 *   round with an outer ring  a phone number is on the sign
 *   hollow (outline only)     no sign at all
 *   square                    a real estate office
 * Clusters are neutral ink discs with their count; a cluster of one never
 * exists — the database hands back a lone pin as itself.
 */

// The few GeoJSON shapes drawn here, written out rather than taken from
// @types/geojson (a dependency of the library, not of this app).
type PointGeometry = { type: "Point"; coordinates: [number, number] }
type PolygonGeometry = { type: "Polygon"; coordinates: [number, number][][] }
type MultiLineGeometry = { type: "MultiLineString"; coordinates: [number, number][][] }
type Feature = {
  type: "Feature"
  properties: Record<string, unknown>
  geometry: PointGeometry | PolygonGeometry | MultiLineGeometry
}
type FeatureCollection = { type: "FeatureCollection"; features: Feature[] }

/** MapLibre counts zoom on 512-px tiles; the map's contract is the 256-px numbering. */
const ML_TO_STD = 1

const OPENFREEMAP_STYLE = "https://tiles.openfreemap.org/styles/liberty"
const ESRI_IMAGERY = "https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}"
const WORKER_URL = "/vendor/maplibre-6.11.2/maplibre-gl-worker.mjs"

const PIN_LAYERS = ["clusters", "pins", "pins-ring", "offices", "pending"] as const

const statusColor = (): ExpressionSpecification =>
  [
    "match",
    ["get", "s"],
    ...MAP_STATUSES.flatMap((s) => [s, STATUS_COLORS[s]]),
    STATUS_COLORS.not_contacted,
  ] as unknown as ExpressionSpecification

/** The office square, one image per status: fill, a white rim, a soft shadow. */
const squareImage = (fill: string, ratio: number) => {
  const size = Math.round(22 * ratio)
  const canvas = document.createElement("canvas")
  canvas.width = size
  canvas.height = size
  const ctx = canvas.getContext("2d")!
  const pad = 2.5 * ratio
  const r = 3.5 * ratio
  ctx.shadowColor = "rgba(15, 23, 42, 0.35)"
  ctx.shadowBlur = 2 * ratio
  ctx.beginPath()
  ctx.roundRect(pad, pad, size - pad * 2, size - pad * 2, r)
  ctx.fillStyle = "#ffffff"
  ctx.fill()
  ctx.shadowColor = "transparent"
  ctx.beginPath()
  ctx.roundRect(pad + 2 * ratio, pad + 2 * ratio, size - (pad + 2 * ratio) * 2, size - (pad + 2 * ratio) * 2, r * 0.6)
  ctx.fillStyle = fill
  ctx.fill()
  return ctx.getImageData(0, 0, size, size)
}

/** A capture still waiting in the outbox: a dashed ring around a pale dot. */
const pendingImage = (ratio: number) => {
  const size = Math.round(26 * ratio)
  const canvas = document.createElement("canvas")
  canvas.width = size
  canvas.height = size
  const ctx = canvas.getContext("2d")!
  const c = size / 2
  ctx.beginPath()
  ctx.arc(c, c, 6 * ratio, 0, Math.PI * 2)
  ctx.fillStyle = STATUS_COLORS.no_contact_info
  ctx.globalAlpha = 0.75
  ctx.fill()
  ctx.globalAlpha = 1
  ctx.setLineDash([3 * ratio, 2.5 * ratio])
  ctx.lineWidth = 2 * ratio
  ctx.strokeStyle = "#1f2a44"
  ctx.beginPath()
  ctx.arc(c, c, 10 * ratio, 0, Math.PI * 2)
  ctx.stroke()
  return ctx.getImageData(0, 0, size, size)
}

/** A circle of `radius` metres as a polygon, for the GPS accuracy halo. */
const accuracyRing = (lat: number, lng: number, radius: number): Feature => {
  const points: [number, number][] = []
  const dLat = radius / 111_320
  const dLng = radius / (111_320 * Math.max(Math.cos((lat * Math.PI) / 180), 0.01))
  for (let i = 0; i <= 48; i += 1) {
    const a = (i / 48) * Math.PI * 2
    points.push([lng + dLng * Math.cos(a), lat + dLat * Math.sin(a)])
  }
  return { type: "Feature", properties: { kind: "accuracy" }, geometry: { type: "Polygon", coordinates: [points] } }
}

const compactCount = (n: number) => (n >= 10_000 ? `${Math.round(n / 1000)}k` : n >= 1000 ? `${(n / 1000).toFixed(1)}k` : String(n))

/** Rewrite the street style's labels to one language, falling back to the local name. */
const localizeStyle = (style: StyleSpecification, locale: "ar" | "en"): StyleSpecification => {
  const name: ExpressionSpecification =
    locale === "ar"
      ? ["coalesce", ["get", "name:ar"], ["get", "name"]]
      : ["coalesce", ["get", "name:en"], ["get", "name_en"], ["get", "name"]]
  const layers = style.layers.map((layer) => {
    if (layer.type !== "symbol" || !layer.layout || !("text-field" in layer.layout)) return layer
    const field = JSON.stringify(layer.layout["text-field"])
    // only the NAME labels: route shields and house numbers keep their own fields
    if (!/name/.test(field)) return layer
    return { ...layer, layout: { ...layer.layout, "text-field": name } } as LayerSpecification
  })
  return { ...style, layers }
}

export const createMapLibreMap = async (
  container: HTMLElement,
  opts: { locale: "ar" | "en"; center: { lat: number; lng: number }; zoom: number; layer: LayerMode }
): Promise<MapHandle> => {
  const maplibregl = await import("maplibre-gl")
  maplibregl.setWorkerUrl(WORKER_URL)

  let style: StyleSpecification
  try {
    const res = await fetch(OPENFREEMAP_STYLE)
    style = localizeStyle((await res.json()) as StyleSpecification, opts.locale)
  } catch {
    // Offline with nothing cached: a blank ground still shows the pins.
    style = { version: 8, sources: {}, layers: [{ id: "background", type: "background", paint: { "background-color": "#eef1f5" } }] }
  }
  style.glyphs ??= "https://tiles.openfreemap.org/fonts/{fontstack}/{range}.pbf"
  const baseLayerIds = style.layers.map((l) => l.id)

  const map: MapLibreMap = new maplibregl.Map({
    container,
    style,
    center: [opts.center.lng, opts.center.lat],
    zoom: Math.max(0, opts.zoom - ML_TO_STD),
    attributionControl: { compact: true },
    dragRotate: false,
    pitchWithRotate: false,
    touchPitch: false,
    maxPitch: 0,
    fadeDuration: 120,
    clickTolerance: 4,
  })
  map.touchZoomRotate.disableRotation()
  map.keyboard.disableRotation()

  await new Promise<void>((resolve) => {
    if (map.loaded()) resolve()
    else map.once("load", () => resolve())
  })

  // ── imagery under the labels ─────────────────────────────────────────────
  map.addSource("imagery", {
    type: "raster",
    tiles: [ESRI_IMAGERY],
    tileSize: 256,
    maxzoom: 19,
    attribution: "Imagery © Esri, Maxar, Earthstar Geographics",
  })
  const firstNonBackground = style.layers.find((l) => l.type !== "background")?.id
  map.addLayer({ id: "imagery", type: "raster", source: "imagery", layout: { visibility: "none" } }, firstNonBackground)

  // ── the pins ─────────────────────────────────────────────────────────────
  const ratio = Math.min(window.devicePixelRatio || 1, 3)
  for (const s of MAP_STATUSES) map.addImage(`office-${s}`, squareImage(STATUS_COLORS[s], ratio), { pixelRatio: ratio })
  map.addImage("pending", pendingImage(ratio), { pixelRatio: ratio })

  const empty: FeatureCollection = { type: "FeatureCollection", features: [] }
  map.addSource("pins", { type: "geojson", data: empty })
  map.addSource("me", { type: "geojson", data: empty })
  map.addSource("tracks", { type: "geojson", data: empty })
  map.addSource("track-live", { type: "geojson", data: empty })

  // the roads already driven (0069): soft brand-blue under everything else,
  // and the drive being recorded now a shade stronger on top of them
  map.addLayer({
    id: "tracks-line",
    type: "line",
    source: "tracks",
    layout: { "line-cap": "round", "line-join": "round" },
    paint: {
      "line-color": "#4f6bd8",
      "line-opacity": 0.42,
      "line-width": ["interpolate", ["linear"], ["zoom"], 8, 2, 13, 4, 16, 7],
    },
  })
  map.addLayer({
    id: "track-live-line",
    type: "line",
    source: "track-live",
    layout: { "line-cap": "round", "line-join": "round" },
    paint: {
      "line-color": "#3049c4",
      "line-opacity": 0.85,
      "line-width": ["interpolate", ["linear"], ["zoom"], 8, 2.5, 13, 4.5, 16, 7.5],
    },
  })

  const isType = (t: string): ExpressionSpecification => ["==", ["get", "t"], t]

  map.addLayer({
    id: "heat",
    type: "heatmap",
    source: "pins",
    layout: { visibility: "none" },
    paint: {
      "heatmap-weight": ["interpolate", ["linear"], ["coalesce", ["get", "count"], 1], 1, 0.15, 50, 0.6, 500, 1],
      "heatmap-intensity": ["interpolate", ["linear"], ["zoom"], 5, 0.6, 14, 1.6],
      "heatmap-radius": ["interpolate", ["linear"], ["zoom"], 5, 18, 10, 26, 15, 34],
      "heatmap-opacity": 0.75,
      // the brand's own ramp: ice to periwinkle to deep navy
      "heatmap-color": [
        "interpolate",
        ["linear"],
        ["heatmap-density"],
        0,
        "rgba(197, 214, 240, 0)",
        0.2,
        "rgba(197, 214, 240, 0.55)",
        0.45,
        "rgba(143, 165, 230, 0.75)",
        0.7,
        "rgba(108, 112, 214, 0.85)",
        1,
        "rgba(31, 42, 94, 0.95)",
      ],
    },
  })

  map.addLayer({
    id: "clusters",
    type: "circle",
    source: "pins",
    filter: isType("c"),
    paint: {
      "circle-color": "#1f2a44",
      "circle-opacity": 0.88,
      "circle-radius": ["step", ["get", "count"], 13, 10, 16, 50, 20, 250, 25, 1000, 30],
      "circle-stroke-color": "#ffffff",
      "circle-stroke-width": 2,
      "circle-stroke-opacity": 0.95,
    },
  })
  map.addLayer({
    id: "cluster-count",
    type: "symbol",
    source: "pins",
    filter: isType("c"),
    layout: {
      "text-field": ["get", "label"],
      "text-font": ["Noto Sans Bold"],
      "text-size": 12,
      "text-allow-overlap": true,
    },
    paint: { "text-color": "#ffffff" },
  })

  // the ring: a number on the sign
  map.addLayer({
    id: "pins-ring",
    type: "circle",
    source: "pins",
    filter: ["all", isType("b"), ["==", ["get", "ph"], true]],
    paint: {
      "circle-radius": ["interpolate", ["linear"], ["zoom"], 12, 8, 17, 12],
      "circle-color": "rgba(0,0,0,0)",
      "circle-stroke-color": statusColor(),
      "circle-stroke-width": 2,
    },
  })
  map.addLayer({
    id: "pins",
    type: "circle",
    source: "pins",
    filter: isType("b"),
    paint: {
      "circle-radius": ["interpolate", ["linear"], ["zoom"], 12, 5, 17, 7.5],
      "circle-color": statusColor(),
      // hollow when there is no sign at all
      "circle-opacity": ["case", ["==", ["get", "sp"], false], 0, 1],
      "circle-stroke-color": ["case", ["==", ["get", "sp"], false], statusColor(), "#ffffff"],
      "circle-stroke-width": ["case", ["==", ["get", "sp"], false], 2.5, 1.5],
    },
  })
  map.addLayer({
    id: "offices",
    type: "symbol",
    source: "pins",
    filter: isType("o"),
    layout: {
      "icon-image": ["concat", "office-", ["get", "s"]],
      "icon-allow-overlap": true,
      "icon-ignore-placement": true,
    },
  })
  map.addLayer({
    id: "pending",
    type: "symbol",
    source: "pins",
    filter: isType("p"),
    layout: { "icon-image": "pending", "icon-allow-overlap": true, "icon-ignore-placement": true },
  })
  map.addLayer({
    id: "pin-names",
    type: "symbol",
    source: "pins",
    minzoom: 16 - ML_TO_STD,
    filter: ["all", ["any", isType("b"), isType("o")], ["has", "n"]],
    layout: {
      "text-field": ["get", "n"],
      "text-font": ["Noto Sans Regular"],
      "text-size": 11,
      "text-offset": [0, 1.3],
      "text-anchor": "top",
      "text-optional": true,
    },
    paint: { "text-color": "#1f2a44", "text-halo-color": "#ffffff", "text-halo-width": 1.4 },
  })
  map.addLayer({
    id: "selected",
    type: "circle",
    source: "pins",
    filter: ["==", ["get", "id"], "__none__"],
    paint: {
      "circle-radius": 16,
      "circle-color": "rgba(0,0,0,0)",
      "circle-stroke-color": "#1f2a44",
      "circle-stroke-width": 3,
    },
  })

  // ── where I am ───────────────────────────────────────────────────────────
  map.addLayer({
    id: "me-accuracy",
    type: "fill",
    source: "me",
    filter: ["==", ["get", "kind"], "accuracy"],
    paint: { "fill-color": "#5b7bd5", "fill-opacity": 0.12, "fill-outline-color": "#5b7bd5" },
  })
  map.addLayer({
    id: "me-dot",
    type: "circle",
    source: "me",
    filter: ["==", ["get", "kind"], "me"],
    paint: {
      "circle-radius": 7,
      "circle-color": "#3d63d8",
      "circle-stroke-color": "#ffffff",
      "circle-stroke-width": 2.5,
    },
  })

  // ── events ───────────────────────────────────────────────────────────────
  const viewCbs = new Set<(v: MapView) => void>()
  const pickCbs = new Set<(item: ViewportItem) => void>()
  const userCbs = new Set<() => void>()

  const currentView = (): MapView => {
    const b = map.getBounds()
    const c = map.getCenter()
    return {
      bounds: { west: b.getWest(), south: b.getSouth(), east: b.getEast(), north: b.getNorth() },
      zoom: map.getZoom() + ML_TO_STD,
      center: { lat: c.lat, lng: c.lng },
    }
  }

  map.on("moveend", () => {
    const v = currentView()
    viewCbs.forEach((cb) => cb(v))
  })
  const userMoved = (e: { originalEvent?: unknown }) => {
    if (e.originalEvent) userCbs.forEach((cb) => cb())
  }
  map.on("dragstart", userMoved)
  map.on("zoomstart", userMoved)

  const featureToItem = (f: MapGeoJSONFeature): ViewportItem | null => {
    const p = f.properties as Record<string, unknown>
    const [lng, lat] = (f.geometry as unknown as PointGeometry).coordinates
    if (p.t === "c") {
      return {
        t: "c",
        lat,
        lng,
        count: Number(p.count),
        phone: Number(p.phone ?? 0),
        offices: Number(p.offices ?? 0),
        units: Number(p.units ?? 0),
        st: typeof p.st === "string" ? JSON.parse(p.st) : (p.st as ClusterSt) ?? {},
      }
    }
    if (p.t === "b" || p.t === "o" || p.t === "p") {
      return {
        t: p.t === "o" ? "o" : "b",
        id: String(p.id),
        lat,
        lng,
        s: p.s as PinItem["s"],
        n: (p.n as string | undefined) ?? null,
        ph: p.ph === true,
        sp: p.sp === undefined ? null : (p.sp as boolean | null),
        u: p.u === undefined ? null : Number(p.u),
      }
    }
    return null
  }

  map.on("click", (e) => {
    const { x, y } = e.point
    const hits = map.queryRenderedFeatures(
      [
        [x - 14, y - 14],
        [x + 14, y + 14],
      ],
      { layers: [...PIN_LAYERS] }
    )
    if (hits.length === 0) return
    // the nearest hit to the finger, pins before clusters
    const ranked = hits
      .map((f) => {
        const pt = map.project((f.geometry as unknown as PointGeometry).coordinates as [number, number])
        const isCluster = (f.properties as { t?: string }).t === "c"
        return { f, d: Math.hypot(pt.x - x, pt.y - y) + (isCluster ? 20 : 0) }
      })
      .sort((a, b) => a.d - b.d)
    const item = featureToItem(ranked[0].f)
    if (!item) return
    if (item.t === "c") {
      map.easeTo({ center: [item.lng, item.lat], zoom: Math.min(map.getZoom() + 2, 14 - ML_TO_STD + 1), duration: 450 })
    }
    pickCbs.forEach((cb) => cb(item))
  })
  for (const id of PIN_LAYERS) {
    map.on("mouseenter", id, () => (map.getCanvas().style.cursor = "pointer"))
    map.on("mouseleave", id, () => (map.getCanvas().style.cursor = ""))
  }

  // ── the handle ───────────────────────────────────────────────────────────
  let heat = false
  const setVisibility = (id: string, on: boolean) => {
    if (map.getLayer(id)) map.setLayoutProperty(id, "visibility", on ? "visible" : "none")
  }

  const applyLayer = (mode: LayerMode) => {
    setVisibility("imagery", mode !== "map")
    for (const id of baseLayerIds) {
      const layer = map.getLayer(id)
      if (!layer) continue
      const type = layer.type
      const keep =
        mode === "map" ||
        (mode === "hybrid" && (type === "symbol" || (type === "line" && /boundary|road|highway|street|bridge|tunnel/.test(id))))
      setVisibility(id, keep && !(mode !== "map" && type === "background"))
    }
  }
  applyLayer(opts.layer)

  const handle: MapHandle = {
    setItems(items, pending) {
      const features: Feature[] = []
      for (const it of items) {
        if (it.t === "c") {
          features.push({
            type: "Feature",
            properties: {
              t: "c",
              count: it.count,
              label: compactCount(it.count),
              phone: it.phone,
              offices: it.offices,
              units: it.units,
              st: JSON.stringify(it.st ?? {}),
            },
            geometry: { type: "Point", coordinates: [it.lng, it.lat] },
          })
        } else {
          const props: Record<string, unknown> = { t: it.t, id: it.id, s: it.s, ph: it.ph === true }
          if (it.n) props.n = it.n
          if (it.sp !== undefined && it.sp !== null) props.sp = it.sp
          if (it.u !== undefined && it.u !== null) props.u = it.u
          features.push({ type: "Feature", properties: props, geometry: { type: "Point", coordinates: [it.lng, it.lat] } })
        }
      }
      for (const p of pending) {
        features.push({
          type: "Feature",
          properties: { t: "p", id: p.id, s: p.s },
          geometry: { type: "Point", coordinates: [p.lng, p.lat] },
        })
      }
      void (map.getSource("pins") as GeoJSONSource | undefined)?.setData({ type: "FeatureCollection", features })
    },
    setSelected(id) {
      map.setFilter("selected", ["==", ["get", "id"], id ?? "__none__"])
    },
    setTracks(lines) {
      const usable = lines.filter((l) => l.length >= 2)
      void (map.getSource("tracks") as GeoJSONSource | undefined)?.setData({
        type: "FeatureCollection",
        features: usable.length
          ? [{ type: "Feature", properties: {}, geometry: { type: "MultiLineString", coordinates: usable } }]
          : [],
      })
    },
    setLiveTrack(pieces) {
      const usable = pieces.filter((l) => l.length >= 2)
      void (map.getSource("track-live") as GeoJSONSource | undefined)?.setData({
        type: "FeatureCollection",
        features: usable.length
          ? [{ type: "Feature", properties: {}, geometry: { type: "MultiLineString", coordinates: usable } }]
          : [],
      })
    },
    setLayer(mode) {
      applyLayer(mode)
    },
    setHeat(on) {
      heat = on
      setVisibility("heat", heat)
      setVisibility("clusters", !heat)
      setVisibility("cluster-count", !heat)
    },
    setMe(fix: MeFix | null) {
      const src = map.getSource("me") as GeoJSONSource | undefined
      if (!src) return
      if (!fix) {
        void src.setData({ type: "FeatureCollection", features: [] })
        return
      }
      const features: Feature[] = [
        { type: "Feature", properties: { kind: "me" }, geometry: { type: "Point", coordinates: [fix.lng, fix.lat] } },
      ]
      if (fix.accuracy && fix.accuracy > 5) features.unshift(accuracyRing(fix.lat, fix.lng, Math.min(fix.accuracy, 2000)))
      void src.setData({ type: "FeatureCollection", features })
    },
    flyTo(lat, lng, zoom) {
      map.flyTo({ center: [lng, lat], zoom: zoom === undefined ? map.getZoom() : zoom - ML_TO_STD, duration: 900 })
    },
    jumpTo(lat, lng, zoom) {
      map.easeTo({ center: [lng, lat], zoom: zoom === undefined ? map.getZoom() : zoom - ML_TO_STD, duration: 500 })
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
      map.resize()
    },
    destroy() {
      viewCbs.clear()
      pickCbs.clear()
      userCbs.clear()
      map.remove()
    },
  }
  return handle
}

type ClusterSt = Record<string, number>
