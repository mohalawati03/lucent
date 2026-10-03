"use client"

import { useCallback, useEffect, useRef, useState } from "react"

import { VOICE_MAX_SECONDS } from "@/lib/map/types"

/**
 * The voice note (founder brief §3): up to thirty seconds, stopped by a second
 * tap or by the clock. Opus in WebM where the browser has it (Android, desktop
 * Chrome), AAC in MP4 on iPhone; the server reads either.
 */

const pickMime = (): string | undefined => {
  if (typeof MediaRecorder === "undefined") return undefined
  for (const type of ["audio/webm;codecs=opus", "audio/webm", "audio/mp4;codecs=mp4a.40.2", "audio/mp4", "audio/ogg;codecs=opus"]) {
    if (MediaRecorder.isTypeSupported(type)) return type
  }
  return undefined
}

export type RecorderState = { recording: boolean; seconds: number; error: "denied" | "unsupported" | null }

export const useRecorder = () => {
  const [state, setState] = useState<RecorderState>({ recording: false, seconds: 0, error: null })
  const recorder = useRef<MediaRecorder | null>(null)
  const stream = useRef<MediaStream | null>(null)
  const chunks = useRef<Blob[]>([])
  const tick = useRef<ReturnType<typeof setInterval> | null>(null)
  const done = useRef<((blob: Blob | null, seconds: number) => void) | null>(null)
  const startedAt = useRef(0)

  const cleanup = () => {
    if (tick.current) clearInterval(tick.current)
    tick.current = null
    stream.current?.getTracks().forEach((t) => t.stop())
    stream.current = null
    recorder.current = null
  }

  useEffect(() => () => cleanup(), [])

  const stop = useCallback(() => {
    const r = recorder.current
    if (r && r.state !== "inactive") r.stop()
  }, [])

  /** Start recording; `onDone` receives the note when it ends (null if nothing was heard). */
  const start = useCallback(
    async (onDone: (blob: Blob | null, seconds: number) => void): Promise<boolean> => {
      if (recorder.current) return false
      if (typeof navigator === "undefined" || !navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === "undefined") {
        setState((s) => ({ ...s, error: "unsupported" }))
        return false
      }
      try {
        stream.current = await navigator.mediaDevices.getUserMedia({
          audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
        })
      } catch {
        setState((s) => ({ ...s, error: "denied" }))
        cleanup()
        return false
      }
      const mimeType = pickMime()
      const r = new MediaRecorder(stream.current, mimeType ? { mimeType, audioBitsPerSecond: 32_000 } : undefined)
      recorder.current = r
      chunks.current = []
      done.current = onDone
      startedAt.current = Date.now()
      r.ondataavailable = (e) => {
        if (e.data && e.data.size > 0) chunks.current.push(e.data)
      }
      r.onstop = () => {
        const seconds = Math.round((Date.now() - startedAt.current) / 1000)
        const blob = chunks.current.length > 0 ? new Blob(chunks.current, { type: r.mimeType || mimeType || "audio/webm" }) : null
        cleanup()
        setState({ recording: false, seconds: 0, error: null })
        done.current?.(blob, seconds)
        done.current = null
      }
      r.start(1000)
      setState({ recording: true, seconds: 0, error: null })
      tick.current = setInterval(() => {
        const s = Math.floor((Date.now() - startedAt.current) / 1000)
        setState((prev) => ({ ...prev, seconds: s }))
        if (s >= VOICE_MAX_SECONDS) stop()
      }, 250)
      return true
    },
    [stop]
  )

  return { ...state, start, stop }
}
