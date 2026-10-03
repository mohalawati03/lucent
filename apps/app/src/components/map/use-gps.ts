"use client"

import { useCallback, useEffect, useRef, useState } from "react"

/**
 * The phone's position, watched for as long as the map is open (founder
 * brief §3): a capture uses the fix it already has instead of waiting for one,
 * which is what keeps a capture inside three seconds of attention.
 */

export type GpsFix = {
  lat: number
  lng: number
  accuracy: number | null
  heading: number | null
  speed: number | null
  at: number
}

export type GpsState = { fix: GpsFix | null; error: "denied" | "unavailable" | "unsupported" | null }

const toFix = (p: GeolocationPosition): GpsFix => ({
  lat: p.coords.latitude,
  lng: p.coords.longitude,
  accuracy: Number.isFinite(p.coords.accuracy) ? Math.round(p.coords.accuracy) : null,
  heading: p.coords.heading ?? null,
  speed: p.coords.speed ?? null,
  at: p.timestamp || Date.now(),
})

export const useGps = () => {
  const [state, setState] = useState<GpsState>(() => ({
    fix: null,
    error: typeof navigator !== "undefined" && !("geolocation" in navigator) ? "unsupported" : null,
  }))
  const latest = useRef<GpsFix | null>(null)

  useEffect(() => {
    if (typeof navigator === "undefined" || !("geolocation" in navigator)) return
    const id = navigator.geolocation.watchPosition(
      (p) => {
        const fix = toFix(p)
        latest.current = fix
        setState({ fix, error: null })
      },
      (e) => setState((s) => ({ ...s, error: e.code === e.PERMISSION_DENIED ? "denied" : "unavailable" })),
      { enableHighAccuracy: true, maximumAge: 2000, timeout: 20_000 }
    )
    return () => navigator.geolocation.clearWatch(id)
  }, [])

  /**
   * The best fix for a capture RIGHT NOW, without making the founder wait:
   * the watched one when it is under a minute old — a phone reports again the
   * moment it moves, so in a moving car the watched fix is always seconds old,
   * and a phone that has stopped has not moved — otherwise a fresh one (up to
   * five seconds), otherwise whatever is known. Null only with no fix ever.
   */
  const fixNow = useCallback(async (): Promise<GpsFix | null> => {
    const known = latest.current
    if (known && Date.now() - known.at < 60_000) return known
    if (typeof navigator === "undefined" || !("geolocation" in navigator)) return known
    const fresh = await new Promise<GpsFix | null>((resolve) => {
      navigator.geolocation.getCurrentPosition(
        (p) => resolve(toFix(p)),
        () => resolve(null),
        { enableHighAccuracy: true, maximumAge: 5000, timeout: 5000 }
      )
    })
    if (fresh) latest.current = fresh
    return fresh ?? known
  }, [])

  return { ...state, fixNow }
}
