"use client"

import { distanceM } from "@/lib/map/geo"

import { enqueue, newId } from "./outbox"
import type { GpsFix } from "./use-gps"

/**
 * THE DRIVE RECORDER (0069): while the toggle is on, the phone's path is kept
 * and sent to the map, so every road already driven shows under the pins.
 *
 * The path goes out in chunks through the same IndexedDB outbox as captures —
 * a chunk every 120 points or every minute — so it is recorded with no signal
 * and sent when there is some. Each chunk starts on the last point of the one
 * before, so the line on the map has no seams.
 *
 * What is kept, and what is not:
 *   • a fix worse than 40 m is ignored (it would draw a zig-zag off the road);
 *   • a move under 15 m is ignored (a car at a light does not paint a blob);
 *   • a jump over 2 km, or ten minutes without a fix (the page was left, the
 *     phone was locked), starts a new piece of line instead of drawing a
 *     straight line across whatever lay between.
 *
 * A web page only hears GPS while it is on screen, so recording asks the
 * phone to keep the screen awake (the Screen Wake Lock API) and takes it again
 * whenever the page comes back.
 */

type Pt = [number, number]

export type DriveState = {
  active: boolean
  trackId: string | null
  startedAt: number | null
  distanceM: number
  /** this session's path, piece by piece, for drawing before the server has it */
  live: Pt[][]
}

type Persisted = { trackId: string; seq: number; startedAt: number; distanceM: number }

const KEY = "lucent-map-drive"
const MAX_POINTS = 120
const FLUSH_EVERY_MS = 60_000
const MIN_STEP_M = 15
const MAX_ACCURACY_M = 40
const BREAK_DISTANCE_M = 2000
const BREAK_GAP_MS = 10 * 60_000
const LIVE_POINT_CAP = 6000

type Chunk = { id: string; points: Pt[]; startedAt: number; lastAt: number }

let state: DriveState = { active: false, trackId: null, startedAt: null, distanceM: 0, live: [] }
let seq = 0
let current: Chunk | null = null
let timer: ReturnType<typeof setInterval> | null = null
let wake: { release: () => Promise<void> } | null = null
let watchId: number | null = null
let restored = false
const listeners = new Set<(s: DriveState) => void>()

const emit = () => listeners.forEach((l) => l(state))

const round6 = (v: number) => Math.round(v * 1e6) / 1e6

const persist = () => {
  try {
    if (!state.active || !state.trackId || state.startedAt === null) {
      window.localStorage.removeItem(KEY)
      return
    }
    const value: Persisted = { trackId: state.trackId, seq, startedAt: state.startedAt, distanceM: state.distanceM }
    window.localStorage.setItem(KEY, JSON.stringify(value))
  } catch {
    /* a private window: a reload ends the drive, nothing else breaks */
  }
}

const holdScreen = async () => {
  try {
    const nav = navigator as Navigator & { wakeLock?: { request: (t: "screen") => Promise<{ release: () => Promise<void> }> } }
    if (nav.wakeLock && document.visibilityState === "visible") wake = await nav.wakeLock.request("screen")
  } catch {
    wake = null
  }
}

const releaseScreen = async () => {
  try {
    await wake?.release()
  } catch {
    /* already released by the browser */
  }
  wake = null
}

const onVisible = () => {
  if (document.visibilityState === "visible" && state.active) void holdScreen()
}

/** The recorder hears GPS itself, so it never depends on what the screen is showing. */
const startWatch = () => {
  if (watchId !== null || typeof navigator === "undefined" || !("geolocation" in navigator)) return
  watchId = navigator.geolocation.watchPosition(
    (p) =>
      addDriveFix({
        lat: p.coords.latitude,
        lng: p.coords.longitude,
        accuracy: Number.isFinite(p.coords.accuracy) ? Math.round(p.coords.accuracy) : null,
        heading: p.coords.heading ?? null,
        speed: p.coords.speed ?? null,
        at: p.timestamp || Date.now(),
      }),
    () => undefined,
    { enableHighAccuracy: true, maximumAge: 2000, timeout: 20_000 }
  )
}

const stopWatch = () => {
  if (watchId !== null) navigator.geolocation.clearWatch(watchId)
  watchId = null
}

const startTimers = () => {
  startWatch()
  if (timer) clearInterval(timer)
  timer = setInterval(() => {
    if (current && current.points.length >= 2 && Date.now() - current.startedAt >= FLUSH_EVERY_MS) void flush(true)
  }, 15_000)
  document.addEventListener("visibilitychange", onVisible)
}

const stopTimers = () => {
  stopWatch()
  if (timer) clearInterval(timer)
  timer = null
  document.removeEventListener("visibilitychange", onVisible)
}

/** Send the chunk in hand; with `bridge`, the next chunk starts on its last point. */
const flush = async (bridge: boolean) => {
  const chunk = current
  if (!chunk || !state.trackId) return
  if (chunk.points.length >= 2) {
    const mySeq = seq
    seq += 1
    persist()
    await enqueue("track", {
      track_id: state.trackId,
      chunk_id: chunk.id,
      seq: mySeq,
      started_at: new Date(chunk.startedAt).toISOString(),
      ended_at: new Date(chunk.lastAt).toISOString(),
      points: chunk.points,
    })
  }
  const last = chunk.points.at(-1)
  current = bridge && last ? { id: newId(), points: [last], startedAt: chunk.lastAt, lastAt: chunk.lastAt } : null
}

const restore = () => {
  if (restored || typeof window === "undefined") return
  restored = true
  try {
    const raw = window.localStorage.getItem(KEY)
    if (!raw) return
    const saved = JSON.parse(raw) as Persisted
    if (!saved.trackId) return
    // a drive left running when the page was closed carries on where it was
    seq = saved.seq
    state = { active: true, trackId: saved.trackId, startedAt: saved.startedAt, distanceM: saved.distanceM, live: [] }
    startTimers()
    void holdScreen()
  } catch {
    /* unreadable: start clean */
  }
}

export const subscribeDrive = (listener: (s: DriveState) => void): (() => void) => {
  restore()
  listeners.add(listener)
  listener(state)
  return () => {
    listeners.delete(listener)
  }
}

export const startDrive = async () => {
  if (state.active) return
  seq = 0
  current = null
  state = { active: true, trackId: newId(), startedAt: Date.now(), distanceM: 0, live: [] }
  persist()
  startTimers()
  await holdScreen()
  emit()
}

/** Ends the drive; returns its length in metres. */
export const stopDrive = async (): Promise<number> => {
  if (!state.active) return 0
  await flush(false)
  const total = state.distanceM
  state = { active: false, trackId: null, startedAt: null, distanceM: 0, live: state.live }
  persist()
  stopTimers()
  await releaseScreen()
  emit()
  return total
}

/** Every GPS fix the map hears, while recording. */
export const addDriveFix = (fix: GpsFix) => {
  if (!state.active) return
  if (fix.accuracy !== null && fix.accuracy > MAX_ACCURACY_M) return
  const point: Pt = [round6(fix.lng), round6(fix.lat)]
  const at = fix.at || Date.now()

  if (!current) {
    current = { id: newId(), points: [point], startedAt: at, lastAt: at }
    state = { ...state, live: [...state.live, [point]] }
    emit()
    return
  }

  const last = current.points[current.points.length - 1]
  const step = distanceM({ lat: last[1], lng: last[0] }, fix)
  if (step < MIN_STEP_M) return

  if (step > BREAK_DISTANCE_M || at - current.lastAt > BREAK_GAP_MS) {
    // the page was away: a new piece of line, not a straight jump across the map
    void flush(false)
    current = { id: newId(), points: [point], startedAt: at, lastAt: at }
    state = { ...state, live: [...state.live, [point]] }
    emit()
    return
  }

  current.points.push(point)
  current.lastAt = at
  const live = state.live.length > 0 ? state.live : [[last]]
  const head = live[live.length - 1]
  let pieces = [...live.slice(0, -1), [...head, point]]
  // keep memory bounded on a long day: the server already has the old pieces
  let total = pieces.reduce((n, p) => n + p.length, 0)
  while (total > LIVE_POINT_CAP && pieces.length > 1) {
    total -= pieces[0].length
    pieces = pieces.slice(1)
  }
  state = { ...state, distanceM: state.distanceM + step, live: pieces }
  if (current.points.length >= MAX_POINTS) void flush(true)
  persist()
  emit()
}
