import type { Bounds } from "./types"

/**
 * Small geometry for the map: distance, route order, and the links that hand
 * a route to Google Maps and WhatsApp. Pure functions; client and server both
 * use them.
 */

const R = 6_371_000

/** Great-circle distance in metres. */
export const distanceM = (a: { lat: number; lng: number }, b: { lat: number; lng: number }): number => {
  const dLat = ((b.lat - a.lat) * Math.PI) / 180
  const dLng = ((b.lng - a.lng) * Math.PI) / 180
  const s =
    Math.sin(dLat / 2) ** 2 +
    Math.cos((a.lat * Math.PI) / 180) * Math.cos((b.lat * Math.PI) / 180) * Math.sin(dLng / 2) ** 2
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(s)))
}

/**
 * Nearest-neighbour order from a start point (brief §4, route planning): good
 * enough for a morning's calls in one wilayat, and instant. Returns the points
 * reordered; the start itself is not included.
 */
export const nearestNeighbourOrder = <T extends { lat: number; lng: number }>(
  start: { lat: number; lng: number },
  points: readonly T[]
): T[] => {
  const left = [...points]
  const out: T[] = []
  let here = start
  while (left.length > 0) {
    let best = 0
    let bestD = Infinity
    for (let i = 0; i < left.length; i += 1) {
      const d = distanceM(here, left[i])
      if (d < bestD) {
        bestD = d
        best = i
      }
    }
    const [next] = left.splice(best, 1)
    out.push(next)
    here = next
  }
  return out
}

/** Total length of an ordered route, metres. */
export const routeLengthM = (start: { lat: number; lng: number }, stops: readonly { lat: number; lng: number }[]): number => {
  let total = 0
  let here = start
  for (const s of stops) {
    total += distanceM(here, s)
    here = s
  }
  return total
}

const ll = (p: { lat: number; lng: number }) => `${p.lat.toFixed(6)},${p.lng.toFixed(6)}`

/** Driving directions to one place, in whatever maps app the phone prefers. */
export const directionsUrl = (to: { lat: number; lng: number }): string =>
  `https://www.google.com/maps/dir/?api=1&destination=${ll(to)}&travelmode=driving`

/** A place on Google Maps. */
export const placeUrl = (p: { lat: number; lng: number }): string =>
  `https://www.google.com/maps/search/?api=1&query=${ll(p)}`

/**
 * Google Maps multi-stop links. The Maps URL scheme takes at most nine
 * waypoints between origin and destination, so a long route is cut into legs
 * of up to ten stops, each leg starting where the last one ended.
 */
export const multiStopUrls = (
  start: { lat: number; lng: number } | null,
  stops: readonly { lat: number; lng: number }[]
): string[] => {
  const urls: string[] = []
  let origin = start
  for (let i = 0; i < stops.length; i += 10) {
    const leg = stops.slice(i, i + 10)
    const destination = leg[leg.length - 1]
    const waypoints = leg.slice(0, -1)
    const params = new URLSearchParams({ api: "1", destination: ll(destination), travelmode: "driving" })
    if (origin) params.set("origin", ll(origin))
    if (waypoints.length > 0) params.set("waypoints", waypoints.map(ll).join("|"))
    urls.push(`https://www.google.com/maps/dir/?${params.toString()}`)
    origin = destination
  }
  return urls
}

/** An Omani number as wa.me wants it: country code, digits only. */
export const whatsappNumber = (phone: string): string | null => {
  const digits = phone.replace(/\D/g, "")
  if (digits.length === 8) return `968${digits}`
  if (digits.startsWith("00968")) return digits.slice(2)
  if (digits.startsWith("968") && digits.length === 11) return digits
  return digits.length >= 8 ? digits : null
}

export const whatsappUrl = (phone: string, text?: string): string | null => {
  const n = whatsappNumber(phone)
  if (!n) return null
  return `https://wa.me/${n}${text ? `?text=${encodeURIComponent(text)}` : ""}`
}

export const telUrl = (phone: string): string => {
  const digits = phone.replace(/[^\d+]/g, "")
  return `tel:${digits.length === 8 ? `+968${digits}` : digits}`
}

// ── tiles (for saving an area for offline use) ─────────────────────────────

export const lngToTileX = (lng: number, z: number): number => Math.floor(((lng + 180) / 360) * 2 ** z)

export const latToTileY = (lat: number, z: number): number => {
  const rad = (lat * Math.PI) / 180
  return Math.floor(((1 - Math.log(Math.tan(rad) + 1 / Math.cos(rad)) / Math.PI) / 2) * 2 ** z)
}

/** Every tile (x, y, z) covering the bounds at zooms minZ..maxZ. */
export const tilesFor = (b: Bounds, minZ: number, maxZ: number): { z: number; x: number; y: number }[] => {
  const out: { z: number; x: number; y: number }[] = []
  for (let z = minZ; z <= maxZ; z += 1) {
    const x0 = lngToTileX(b.west, z)
    const x1 = lngToTileX(b.east, z)
    const y0 = latToTileY(b.north, z)
    const y1 = latToTileY(b.south, z)
    for (let x = x0; x <= x1; x += 1) for (let y = y0; y <= y1; y += 1) out.push({ z, x, y })
  }
  return out
}

/** Round a coordinate the way the geocode cache keys it (about 110 m). */
export const placeKey = (lat: number, lng: number): string => `${lat.toFixed(3)},${lng.toFixed(3)}`
