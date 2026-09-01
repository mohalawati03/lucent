"use client"

import { useCallback, useEffect, useRef, useState } from "react"
import { MinusIcon, PlusIcon } from "lucide-react"

import { Button } from "@/components/ui/button"

/**
 * The map pin of §8.14 step 7. Location is dropped on a map, never typed: "typing
 * an Omani address into a text field is exactly where a less confident user gives
 * up." A self-contained slippy map on OpenStreetMap raster tiles, no library and
 * no marker plugin, because the pin is the fixed crosshair at the centre and the
 * office pans the map beneath it. He drags, the coordinates under the crosshair
 * are the answer.
 *
 * Tiles load from tile.openstreetmap.org (the app sets no CSP that blocks it; if
 * one is added later, this host must be allowed or the tiles self-hosted). No
 * data leaves the browser but the tile requests, and no address is ever geocoded.
 */

const TILE = 256
const MIN_ZOOM = 4
const MAX_ZOOM = 19

type LatLng = { lat: number; lng: number }

const project = (lat: number, lng: number, zoom: number) => {
  const scale = TILE * 2 ** zoom
  const siny = Math.min(Math.max(Math.sin((lat * Math.PI) / 180), -0.9999), 0.9999)
  return {
    x: ((lng + 180) / 360) * scale,
    y: (0.5 - Math.log((1 + siny) / (1 - siny)) / (4 * Math.PI)) * scale,
  }
}

const unproject = (x: number, y: number, zoom: number): LatLng => {
  const scale = TILE * 2 ** zoom
  const lng = (x / scale) * 360 - 180
  const n = Math.PI - (2 * Math.PI * y) / scale
  const lat = (180 / Math.PI) * Math.atan(0.5 * (Math.exp(n) - Math.exp(-n)))
  return { lat, lng }
}

export type MapPinProps = {
  center: LatLng
  zoom: number
  onChange: (value: LatLng) => void
  label: string
  zoomInLabel: string
  zoomOutLabel: string
}

export const MapPin = ({
  center,
  zoom,
  onChange,
  label,
  zoomInLabel,
  zoomOutLabel,
}: MapPinProps) => {
  const frameRef = useRef<HTMLDivElement>(null)
  const [size, setSize] = useState({ w: 0, h: 320 })
  // Seeded once from the parent's centre. The parent recentres by REMOUNTING
  // this component with a new key when the governorate changes (see the call
  // site), so there is no prop-to-state mirror effect to keep in sync; dragging
  // owns the view from then on.
  const [view, setView] = useState({ ...center, zoom })
  const drag = useRef<{ x: number; y: number } | null>(null)

  useEffect(() => {
    const node = frameRef.current
    if (!node) return
    const measure = () =>
      setSize({ w: node.clientWidth, h: node.clientHeight || 320 })
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(node)
    return () => observer.disconnect()
  }, [])

  const centerWorld = project(view.lat, view.lng, view.zoom)
  const topLeftX = centerWorld.x - size.w / 2
  const topLeftY = centerWorld.y - size.h / 2

  const tiles: { key: string; left: number; top: number; url: string }[] = []
  if (size.w > 0) {
    const count = 2 ** view.zoom
    const minTx = Math.floor(topLeftX / TILE)
    const maxTx = Math.floor((topLeftX + size.w) / TILE)
    const minTy = Math.floor(topLeftY / TILE)
    const maxTy = Math.floor((topLeftY + size.h) / TILE)
    for (let tx = minTx; tx <= maxTx; tx += 1) {
      for (let ty = minTy; ty <= maxTy; ty += 1) {
        if (ty < 0 || ty >= count) continue
        const wrappedX = ((tx % count) + count) % count
        tiles.push({
          key: `${tx}-${ty}`,
          left: tx * TILE - topLeftX,
          top: ty * TILE - topLeftY,
          url: `https://tile.openstreetmap.org/${view.zoom}/${wrappedX}/${ty}.png`,
        })
      }
    }
  }

  const onPointerDown = (event: React.PointerEvent) => {
    drag.current = { x: event.clientX, y: event.clientY }
    event.currentTarget.setPointerCapture(event.pointerId)
  }

  const onPointerMove = (event: React.PointerEvent) => {
    if (!drag.current) return
    const dx = event.clientX - drag.current.x
    const dy = event.clientY - drag.current.y
    drag.current = { x: event.clientX, y: event.clientY }
    setView((prev) => {
      const world = project(prev.lat, prev.lng, prev.zoom)
      return { ...unproject(world.x - dx, world.y - dy, prev.zoom), zoom: prev.zoom }
    })
  }

  const endDrag = (event: React.PointerEvent) => {
    if (!drag.current) return
    drag.current = null
    event.currentTarget.releasePointerCapture?.(event.pointerId)
    onChange({ lat: view.lat, lng: view.lng })
  }

  const changeZoom = useCallback(
    (delta: number) =>
      setView((prev) => ({
        ...prev,
        zoom: Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, prev.zoom + delta)),
      })),
    []
  )

  return (
    <div
      ref={frameRef}
      className="relative h-80 w-full touch-none overflow-hidden rounded-lg border border-border bg-muted select-none"
      role="application"
      aria-label={label}
    >
      <div
        className="absolute inset-0 cursor-grab active:cursor-grabbing"
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={endDrag}
        onPointerCancel={endDrag}
      >
        {tiles.map((tile) => (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            key={tile.key}
            src={tile.url}
            alt=""
            draggable={false}
            width={TILE}
            height={TILE}
            className="pointer-events-none absolute max-w-none"
            style={{ left: tile.left, top: tile.top }}
          />
        ))}
      </div>

      {/* The pin: a fixed crosshair over the map's centre. Its point sits on the
          exact centre pixel, so the coordinates it marks are view.lat/lng. */}
      <div
        className="pointer-events-none absolute start-1/2 top-1/2 z-10 -translate-x-1/2 -translate-y-full rtl:translate-x-1/2"
        aria-hidden
      >
        <svg width="28" height="40" viewBox="0 0 28 40" fill="none">
          <path
            d="M14 39C14 39 26 24.5 26 14C26 6.8 20.6 1 14 1C7.4 1 2 6.8 2 14C2 24.5 14 39 14 39Z"
            fill="var(--brand-ink)"
            stroke="var(--card)"
            strokeWidth="2"
          />
          <circle cx="14" cy="14" r="5" fill="var(--card)" />
        </svg>
      </div>

      <div className="absolute end-2 top-2 z-20 flex flex-col gap-1">
        <Button
          type="button"
          variant="outline"
          size="icon"
          onClick={() => changeZoom(1)}
          aria-label={zoomInLabel}
        >
          <PlusIcon aria-hidden />
        </Button>
        <Button
          type="button"
          variant="outline"
          size="icon"
          onClick={() => changeZoom(-1)}
          aria-label={zoomOutLabel}
        >
          <MinusIcon aria-hidden />
        </Button>
      </div>

      <p className="absolute bottom-0 end-0 z-20 bg-card/80 px-1 text-[10px] text-muted-foreground">
        © OpenStreetMap
      </p>
    </div>
  )
}
