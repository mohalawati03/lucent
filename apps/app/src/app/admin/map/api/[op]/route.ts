import { after, NextResponse } from "next/server"

import { getPlatformAdmin, platformTwoFactorSatisfied } from "@/lib/admin"
import { fillPlace, signMapMedia, transcribeVoiceNote, transcriptionConfigured } from "@/lib/map/server"
import { MAP_MEDIA_BUCKET } from "@/lib/map/types"
import { stripJpegMetadata } from "@/lib/storage/sniff"
import { createAdminClient } from "@/lib/supabase/admin"
import { createServerSupabase } from "@/lib/supabase/server"

/**
 * THE MAP'S ONE DOOR (0067): /admin/map/api/{op}, on the admin host only (the
 * proxy refuses /admin/* on every customer host). The session cookie is
 * httpOnly, so the browser cannot talk to the database itself; every read and
 * write passes through here under the CALLER's own session, and the database
 * decides — each map function opens with app.require_affiliate_admin, which
 * refuses anyone but Lucent's admin and refuses a write without two-factor.
 * The service role is used only for the two jobs that belong to the server
 * (filing a place, a transcript), and only after the caller has been proven.
 *
 * Every write is idempotent by an id the phone generated, so the offline
 * queue can send the same capture, edit, visit or upload as often as the
 * network demands.
 */
export const runtime = "nodejs"
export const dynamic = "force-dynamic"
export const maxDuration = 60

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

type PgError = { code?: string; message: string; hint?: string | null }

const json = (body: unknown, status = 200) =>
  NextResponse.json(body, { status, headers: { "Cache-Control": "private, no-store" } })

/** A database refusal, as an HTTP answer the client can act on. */
const fail = (error: PgError) => {
  const status =
    error.code === "42501"
      ? /two-factor/.test(error.message)
        ? 401
        : 403
      : error.code === "23514" || error.code === "22P02" || error.code === "22023"
        ? 422
        : error.code === "23503"
          ? 404
          : 500
  if (status === 500) console.error("[map:api]", error.code, error.message)
  return json({ ok: false, error: error.hint || error.code || "server", message: status === 500 ? undefined : error.message }, status)
}

const num = (v: string | null): number | null => {
  if (v === null || v.trim() === "") return null
  const n = Number(v)
  return Number.isFinite(n) ? n : null
}

const kindOf = (v: unknown): "building" | "office" => (v === "office" ? "office" : "building")

// ═══════════════════════════════════════════════════════════════════════════
//  Reads
// ═══════════════════════════════════════════════════════════════════════════

export const GET = async (request: Request, ctx: { params: Promise<{ op: string }> }) => {
  const { op } = await ctx.params
  const url = new URL(request.url)
  const q = url.searchParams
  const supabase = await createServerSupabase()

  switch (op) {
    case "viewport": {
      const west = num(q.get("w"))
      const south = num(q.get("s"))
      const east = num(q.get("e"))
      const north = num(q.get("n"))
      const zoom = num(q.get("z"))
      if (west === null || south === null || east === null || north === null || zoom === null) {
        return json({ ok: false, error: "bad_request" }, 400)
      }
      let filters: unknown = {}
      const raw = q.get("f")
      if (raw) {
        if (raw.length > 4000) return json({ ok: false, error: "bad_request" }, 400)
        try {
          filters = JSON.parse(raw)
        } catch {
          return json({ ok: false, error: "bad_request" }, 400)
        }
        if (typeof filters !== "object" || filters === null || Array.isArray(filters)) filters = {}
      }
      const { data, error } = await supabase.rpc("map_viewport", {
        p_west: Math.max(-180, west),
        p_south: Math.max(-90, south),
        p_east: Math.min(180, east),
        p_north: Math.min(90, north),
        p_zoom: Math.max(0, Math.min(22, Math.floor(zoom))),
        p_filters: filters,
      })
      if (error) return fail(error)
      return json(data)
    }

    case "detail": {
      const id = q.get("id") ?? ""
      if (!UUID.test(id)) return json({ ok: false, error: "bad_request" }, 400)
      const kind = kindOf(q.get("kind"))
      const { data, error } = await supabase.rpc("map_detail", { p_kind: kind, p_id: id })
      if (error) return fail(error)
      if (!data) return json({ ok: false, error: "not_found" }, 404)
      const row = (data as { row: { photos?: string[]; voice_note_path?: string | null } }).row
      const media = await signMapMedia(supabase, [...(row.photos ?? []), row.voice_note_path ?? ""])
      return json({ ...data, media })
    }

    case "search": {
      const text = (q.get("q") ?? "").slice(0, 80)
      const { data, error } = await supabase.rpc("map_search", { p_q: text })
      if (error) return fail(error)
      return json(data ?? [])
    }

    case "nearby": {
      const lat = num(q.get("lat"))
      const lng = num(q.get("lng"))
      if (lat === null || lng === null) return json({ ok: false, error: "bad_request" }, 400)
      const { data, error } = await supabase.rpc("map_nearby", {
        p_lat: lat,
        p_lng: lng,
        p_radius_m: Math.max(1, Math.min(2000, num(q.get("r")) ?? 25)),
      })
      if (error) return fail(error)
      return json(data ?? [])
    }

    case "places": {
      const { data, error } = await supabase.rpc("map_places")
      if (error) return fail(error)
      return json(data ?? [])
    }

    case "tracks": {
      // the roads already driven, crossing the view (0069)
      const west = num(q.get("w"))
      const south = num(q.get("s"))
      const east = num(q.get("e"))
      const north = num(q.get("n"))
      const zoom = num(q.get("z"))
      if (west === null || south === null || east === null || north === null || zoom === null) {
        return json({ ok: false, error: "bad_request" }, 400)
      }
      const { data, error } = await supabase.rpc("map_tracks_viewport", {
        p_west: Math.max(-180, west),
        p_south: Math.max(-90, south),
        p_east: Math.min(180, east),
        p_north: Math.min(90, north),
        p_zoom: Math.max(0, Math.min(22, Math.floor(zoom))),
      })
      if (error) return fail(error)
      return json(data ?? { lines: [] })
    }

    case "drives": {
      const { data, error } = await supabase.rpc("map_tracks_list", { p_limit: 30 })
      if (error) return fail(error)
      return json(data ?? { drives: [], total_m: 0, count: 0 })
    }

    case "review": {
      const { data, error } = await supabase.rpc("map_review_queue", { p_limit: 200 })
      if (error) return fail(error)
      const rows = (data ?? []) as { photos?: string[]; voice_note_path?: string | null }[]
      const media = await signMapMedia(
        supabase,
        rows.flatMap((r) => [...(r.photos ?? []), r.voice_note_path ?? ""])
      )
      return json({ rows, media })
    }

    case "route": {
      let filters: unknown = {}
      try {
        filters = JSON.parse(q.get("f") ?? "{}")
      } catch {
        filters = {}
      }
      const { data, error } = await supabase.rpc("map_route_candidates", {
        p_filters: filters,
        p_limit: Math.max(1, Math.min(500, num(q.get("limit")) ?? 200)),
      })
      if (error) return fail(error)
      return json(data ?? [])
    }

    default:
      return json({ ok: false, error: "not_found" }, 404)
  }
}

// ═══════════════════════════════════════════════════════════════════════════
//  Writes
// ═══════════════════════════════════════════════════════════════════════════

const IMAGE_MAX = 6 * 1024 * 1024
const VOICE_MAX = 6 * 1024 * 1024

/** What an audio upload really is, from its first bytes — never its name or declared type. */
const sniffAudio = (b: Buffer): { type: string; ext: string } | null => {
  if (b.length < 12) return null
  if (b[0] === 0x1a && b[1] === 0x45 && b[2] === 0xdf && b[3] === 0xa3) return { type: "audio/webm", ext: "webm" }
  if (b.toString("latin1", 4, 8) === "ftyp") return { type: "audio/mp4", ext: "m4a" }
  if (b.toString("latin1", 0, 4) === "OggS") return { type: "audio/ogg", ext: "ogg" }
  if (b.toString("latin1", 0, 4) === "RIFF" && b.toString("latin1", 8, 12) === "WAVE") return { type: "audio/wav", ext: "wav" }
  if (b.toString("latin1", 0, 3) === "ID3" || (b[0] === 0xff && (b[1] & 0xe0) === 0xe0 && (b[1] & 0x06) !== 0)) {
    return { type: "audio/mpeg", ext: "mp3" }
  }
  if (b[0] === 0xff && (b[1] & 0xf6) === 0xf0) return { type: "audio/aac", ext: "aac" }
  return null
}

const isJpeg = (b: Buffer) => b.length > 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff

/** The caller is Lucent's admin AND holds two-factor: the gate for the service-role jobs. */
const provenAdmin = async (): Promise<boolean> => {
  const admin = await getPlatformAdmin()
  return Boolean(admin) && (await platformTwoFactorSatisfied())
}

export const POST = async (request: Request, ctx: { params: Promise<{ op: string }> }) => {
  const { op } = await ctx.params
  const supabase = await createServerSupabase()

  // ── uploads arrive as multipart; everything else as JSON ─────────────────
  if (op === "media") {
    const form = await request.formData().catch(() => null)
    if (!form) return json({ ok: false, error: "bad_request" }, 400)
    const kind = String(form.get("kind") ?? "")
    const id = String(form.get("id") ?? "")
    const mediaId = String(form.get("mediaId") ?? "")
    const file = form.get("file")
    if (!["photo", "voice", "office_photo"].includes(kind) || !UUID.test(id) || !UUID.test(mediaId) || !(file instanceof Blob)) {
      return json({ ok: false, error: "bad_request" }, 400)
    }
    let bytes: Buffer = Buffer.from(await file.arrayBuffer())
    let contentType: string
    let ext: string
    if (kind === "voice") {
      if (bytes.length > VOICE_MAX) return json({ ok: false, error: "too_large" }, 413)
      const sniffed = sniffAudio(bytes)
      if (!sniffed) return json({ ok: false, error: "unsupported" }, 415)
      contentType = sniffed.type
      ext = sniffed.ext
    } else {
      if (bytes.length > IMAGE_MAX) return json({ ok: false, error: "too_large" }, 413)
      if (!isJpeg(bytes)) return json({ ok: false, error: "unsupported" }, 415)
      bytes = stripJpegMetadata(bytes)
      contentType = "image/jpeg"
      ext = "jpg"
    }

    const folder = kind === "voice" ? "voice" : kind === "office_photo" ? "office-photos" : "photos"
    const path = `${folder}/${id}/${mediaId}.${ext}`
    // The caller's own session writes the object: the bucket's policies admit
    // Lucent's admin and nobody else. upsert makes a resend harmless.
    const { error: upError } = await supabase.storage
      .from(MAP_MEDIA_BUCKET)
      .upload(path, bytes, { contentType, upsert: true })
    if (upError) {
      console.error("[map:media]", upError.message)
      return json({ ok: false, error: "upload_failed" }, 502)
    }
    const { error } = await supabase.rpc("map_attach_media", { p_kind: kind, p_id: id, p_media: { path } })
    if (error) return fail(error)
    if (kind === "voice") after(() => transcribeVoiceNote(id, path).then(() => undefined))
    return json({ ok: true, path, transcription: kind === "voice" ? transcriptionConfigured() : undefined })
  }

  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null
  if (!body || typeof body !== "object") return json({ ok: false, error: "bad_request" }, 400)

  switch (op) {
    case "capture": {
      const kind = kindOf(body.kind)
      const payload = (body.payload ?? {}) as Record<string, unknown>
      if (typeof payload.id !== "string" || !UUID.test(payload.id)) return json({ ok: false, error: "bad_request" }, 400)
      const { data, error } = await supabase.rpc(kind === "office" ? "map_capture_office" : "map_capture_building", {
        p: payload,
      })
      if (error) return fail(error)
      const result = data as { id: string; created: boolean }
      const lat = Number(payload.lat)
      const lng = Number(payload.lng)
      if (result.created && Number.isFinite(lat) && Number.isFinite(lng)) {
        after(() => fillPlace(kind, result.id, lat, lng).then(() => undefined))
      }
      return json(data)
    }

    case "update": {
      const kind = kindOf(body.kind)
      const id = String(body.id ?? "")
      const patch = (body.patch ?? {}) as Record<string, unknown>
      if (!UUID.test(id) || typeof patch !== "object") return json({ ok: false, error: "bad_request" }, 400)
      const { error } = await supabase.rpc(kind === "office" ? "map_update_office" : "map_update_building", {
        p_id: id,
        p: patch,
      })
      if (error) return fail(error)
      return json({ ok: true })
    }

    case "visit": {
      const payload = (body.payload ?? {}) as Record<string, unknown>
      const { error } = await supabase.rpc("map_log_visit", { p: payload })
      if (error) return fail(error)
      return json({ ok: true })
    }

    case "delete": {
      const id = String(body.id ?? "")
      if (!UUID.test(id)) return json({ ok: false, error: "bad_request" }, 400)
      const { error } = await supabase.rpc("map_delete", { p_kind: kindOf(body.kind), p_id: id })
      if (error) return fail(error)
      return json({ ok: true })
    }

    case "convert": {
      const id = String(body.id ?? "")
      if (!UUID.test(id)) return json({ ok: false, error: "bad_request" }, 400)
      const { data, error } = await supabase.rpc("map_convert_to_prospect", { p_kind: kindOf(body.kind), p_id: id })
      if (error) return fail(error)
      return json(data)
    }

    case "track": {
      // one chunk of a recorded drive, from the outbox (0069)
      const { data, error } = await supabase.rpc("map_track_upload", { p: body })
      if (error) return fail(error)
      return json(data)
    }

    case "contact": {
      // one person on a building or an office, added or edited (0070)
      if (typeof body.id !== "string" || !UUID.test(body.id)) return json({ ok: false, error: "bad_request" }, 400)
      const { data, error } = await supabase.rpc("map_contact_upsert", { p: body })
      if (error) return fail(error)
      return json(data)
    }

    case "contact-delete": {
      const id = String(body.id ?? "")
      if (!UUID.test(id)) return json({ ok: false, error: "bad_request" }, 400)
      const { error } = await supabase.rpc("map_contact_delete", { p_id: id })
      if (error) return fail(error)
      return json({ ok: true })
    }

    case "track-delete": {
      const id = String(body.id ?? "")
      if (!UUID.test(id)) return json({ ok: false, error: "bad_request" }, 400)
      const { error } = await supabase.rpc("map_track_delete", { p_id: id })
      if (error) return fail(error)
      return json({ ok: true })
    }

    case "transcribe": {
      // A manual retry from the review queue.
      const id = String(body.id ?? "")
      if (!UUID.test(id)) return json({ ok: false, error: "bad_request" }, 400)
      const { data, error } = await supabase.rpc("map_detail", { p_kind: "building", p_id: id })
      if (error) return fail(error)
      const path = (data as { row?: { voice_note_path?: string | null } } | null)?.row?.voice_note_path
      if (!path) return json({ ok: false, error: "no_voice_note" }, 404)
      if (!(await provenAdmin())) return json({ ok: false, error: "two_factor_required" }, 401)
      const status = await transcribeVoiceNote(id, path)
      return json({ ok: status === "done", status })
    }

    case "fill-places": {
      // Pins still without a place (captured while the geocoder was down, or
      // imported): up to 40 a press, a little over a second apart, which is
      // the free geocoder's own rule.
      if (!(await provenAdmin())) return json({ ok: false, error: "two_factor_required" }, 401)
      const service = createAdminClient()
      const { data: rows } = await service
        .from("map_buildings")
        .select("id, lat, lng")
        .is("deleted_at", null)
        .is("governorate", null)
        .order("created_at", { ascending: false })
        .limit(40)
      let filled = 0
      for (const r of rows ?? []) {
        if (await fillPlace("building", r.id, r.lat, r.lng)) filled += 1
        if (!process.env.GOOGLE_MAPS_SERVER_KEY) await new Promise((resolve) => setTimeout(resolve, 1100))
      }
      const { count } = await service
        .from("map_buildings")
        .select("id", { count: "exact", head: true })
        .is("deleted_at", null)
        .is("governorate", null)
      return json({ ok: true, filled, remaining: count ?? 0 })
    }

    default:
      return json({ ok: false, error: "not_found" }, 404)
  }
}
