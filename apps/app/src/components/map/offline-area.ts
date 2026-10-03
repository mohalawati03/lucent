"use client"

import { tilesFor } from "@/lib/map/geo"
import type { Bounds } from "@/lib/map/types"

/**
 * "Save this area" (founder brief §3: cached tiles for the current wilayat):
 * every street tile covering the view, from the country down to street level,
 * fetched once so the map service worker keeps them. Imagery is optional and
 * heavier, so it stops a few levels sooner.
 */

const TILEJSON = "https://tiles.openfreemap.org/planet"
const ESRI = (z: number, x: number, y: number) =>
  `https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/${z}/${y}/${x}`

export const MAX_OFFLINE_TILES = 2500

const pad = (b: Bounds, f: number): Bounds => {
  const dx = (b.east - b.west) * f
  const dy = (b.north - b.south) * f
  return { west: b.west - dx, south: b.south - dy, east: b.east + dx, north: b.north + dy }
}

export const planOfflineArea = async (bounds: Bounds, withImagery: boolean): Promise<string[]> => {
  const area = pad(bounds, 0.15)
  const res = await fetch(TILEJSON)
  const tj = (await res.json()) as { tiles: string[] }
  const template = tj.tiles[0]
  const urls = tilesFor(area, 5, 14).map(({ z, x, y }) =>
    template.replace("{z}", String(z)).replace("{x}", String(x)).replace("{y}", String(y))
  )
  if (withImagery) urls.push(...tilesFor(area, 10, 17).map(({ z, x, y }) => ESRI(z, x, y)))
  return urls
}

/** Fetch them, six at a time; reports progress. Returns how many arrived. */
export const saveOfflineArea = async (urls: string[], onProgress: (done: number) => void): Promise<number> => {
  let done = 0
  let ok = 0
  let i = 0
  const worker = async () => {
    while (i < urls.length) {
      const url = urls[i++]
      try {
        const res = await fetch(url, { mode: "cors" })
        if (res.ok) ok += 1
      } catch {
        /* a missing tile is not a failure of the whole area */
      }
      done += 1
      if (done % 10 === 0 || done === urls.length) onProgress(done)
    }
  }
  await Promise.all(Array.from({ length: 6 }, worker))
  return ok
}
