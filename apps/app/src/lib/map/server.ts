import "server-only"

import type { SupabaseClient } from "@supabase/supabase-js"

import { createAdminClient } from "@/lib/supabase/admin"

import { extractFields } from "./extract"
import { placeKey } from "./geo"
import { MAP_MEDIA_BUCKET } from "./types"

/**
 * The map's server-side work that needs a third party (0067): naming the
 * place a pin was dropped (reverse geocoding) and hearing a voice note
 * (transcription). Both run AFTER the response, from the route handler's
 * after(), so a capture in a moving car returns the moment the pin is saved.
 *
 * Both write through the service-role doors map_set_place and
 * map_set_transcript, which fill EMPTY fields only — the founder's own typing
 * always wins — and both are reached only after the caller's own session has
 * already proven, in the database, that they are Lucent's admin.
 */

// ── where a pin is: governorate, wilayat, area ─────────────────────────────

export type Place = { governorate: string | null; wilayat: string | null; area: string | null; raw: unknown }

/** "محافظة مسقط" → "مسقط", "ولاية بوشر" → "بوشر": the filters group on the bare name. */
const bare = (value: unknown): string | null => {
  if (typeof value !== "string") return null
  const v = value.replace(/^(محافظة|ولاية|نيابة)\s+/, "").trim()
  return v.length > 0 ? v.slice(0, 120) : null
}

/**
 * OpenStreetMap's Nominatim, in Arabic. Free and keyless; its usage policy
 * asks for an identifying User-Agent and at most one request a second, which
 * a person pinning from a car never approaches (the offline queue also spaces
 * its resends). The founder's email is deliberately NOT sent.
 */
const nominatim = async (lat: number, lng: number): Promise<Place | null> => {
  const url = new URL("https://nominatim.openstreetmap.org/reverse")
  url.search = new URLSearchParams({
    format: "jsonv2",
    lat: String(lat),
    lon: String(lng),
    "accept-language": "ar",
    zoom: "17",
    addressdetails: "1",
  }).toString()
  const res = await fetch(url, {
    headers: { "User-Agent": "LucentSuiteAdminMap/1.0 (+https://www.lucentsuite.com)" },
    signal: AbortSignal.timeout(10_000),
  })
  if (!res.ok) return null
  const json = (await res.json()) as { address?: Record<string, string> }
  const a = json.address ?? {}
  if (a.country_code && a.country_code !== "om") {
    return { governorate: bare(a.state ?? a.country), wilayat: bare(a.city ?? a.county ?? a.town), area: bare(a.suburb ?? a.village), raw: a }
  }
  // Oman's wilayats come back under whichever key the local mapping used —
  // province in Muscat, city in Sohar — always spelled "ولاية …".
  const wilayatKeys = ["province", "county", "city", "town", "municipality", "city_district", "state_district"]
  const wilayat =
    wilayatKeys.map((k) => a[k]).find((v) => typeof v === "string" && v.startsWith("ولاية")) ??
    a.province ??
    a.county ??
    a.city ??
    a.town
  const area = a.suburb ?? a.neighbourhood ?? a.quarter ?? a.village ?? a.hamlet ?? a.residential ?? null
  return { governorate: bare(a.state), wilayat: bare(wilayat), area: bare(area), raw: a }
}

/** Google's Geocoding API, when a server key is configured (brief §5: language=ar, region=OM). */
const googleGeocode = async (lat: number, lng: number, key: string): Promise<Place | null> => {
  const url = new URL("https://maps.googleapis.com/maps/api/geocode/json")
  url.search = new URLSearchParams({ latlng: `${lat},${lng}`, language: "ar", region: "OM", key }).toString()
  const res = await fetch(url, { signal: AbortSignal.timeout(10_000) })
  if (!res.ok) return null
  const json = (await res.json()) as {
    status: string
    results?: { address_components: { long_name: string; types: string[] }[] }[]
  }
  if (json.status !== "OK" || !json.results?.length) return null
  const comps = json.results.flatMap((r) => r.address_components)
  const pick = (...types: string[]) => comps.find((c) => types.some((t) => c.types.includes(t)))?.long_name
  return {
    governorate: bare(pick("administrative_area_level_1")),
    wilayat: bare(pick("administrative_area_level_2", "locality")),
    area: bare(pick("sublocality_level_1", "neighborhood", "sublocality", "locality")),
    raw: { provider: "google", components: comps.slice(0, 12) },
  }
}

export const lookupPlace = async (lat: number, lng: number): Promise<Place | null> => {
  const key = process.env.GOOGLE_MAPS_SERVER_KEY
  try {
    return key ? await googleGeocode(lat, lng, key) : await nominatim(lat, lng)
  } catch (error) {
    console.error("[map:place]", (error as Error).message)
    return null
  }
}

/**
 * File a pin under its place: the cache first (a spot within ~110 m is never
 * asked twice), the geocoder only on a miss. Never throws — a pin without a
 * place is still a pin, and the coverage page can fill it later.
 */
export const fillPlace = async (kind: "building" | "office", id: string, lat: number, lng: number) => {
  const service = createAdminClient()
  const key = placeKey(lat, lng)
  try {
    const { data: cached } = await service
      .from("map_geocode_cache")
      .select("governorate, wilayat, area")
      .eq("key", key)
      .maybeSingle()
    if (cached) {
      await service.rpc("map_set_place", {
        p_kind: kind,
        p_id: id,
        p_key: null,
        p_governorate: cached.governorate,
        p_wilayat: cached.wilayat,
        p_area: cached.area,
        p_raw: null,
      })
      return true
    }
    const place = await lookupPlace(lat, lng)
    if (!place) return false
    const { error } = await service.rpc("map_set_place", {
      p_kind: kind,
      p_id: id,
      p_key: key,
      p_governorate: place.governorate,
      p_wilayat: place.wilayat,
      p_area: place.area,
      p_raw: place.raw ?? null,
    })
    if (error) console.error("[map:place]", error.message)
    return !error
  } catch (error) {
    console.error("[map:place]", (error as Error).message)
    return false
  }
}

// ── what a voice note says ─────────────────────────────────────────────────

/** Vocabulary the model should expect, and the habit of writing numbers as digits. */
const TRANSCRIBE_PROMPT =
  "وصف مبنى في عُمان من السيارة: سكني أو تجاري، للإيجار أو للبيع، عدد الشقق والمحلات والطوابق، " +
  "ورقم الهاتف على اللوحة مثل 99445566 أو 72123456. فيه لوحة، ما فيه لوحة، مكتب عقاري، فلل، تحت الإنشاء."

export const transcriptionConfigured = (): boolean => Boolean(process.env.OPENAI_API_KEY)

const extensionFor = (path: string): string => path.split(".").pop() ?? "webm"

/**
 * Download the stored voice note, transcribe it (Arabic, Omani dialect —
 * gpt-4o-transcribe unless OPENAI_TRANSCRIBE_MODEL says otherwise), read the
 * fields out of it, and file both. With no key configured the note is marked
 * 'unavailable' and waits, as audio, in the review queue.
 */
export const transcribeVoiceNote = async (buildingId: string, path: string): Promise<"done" | "failed" | "unavailable"> => {
  const service = createAdminClient()
  const setStatus = (status: "failed" | "unavailable") =>
    service.rpc("map_set_transcript", { p_id: buildingId, p_transcript: null, p_fields: {}, p_status: status })

  const key = process.env.OPENAI_API_KEY
  if (!key) {
    await setStatus("unavailable")
    return "unavailable"
  }

  try {
    const { data: blob, error } = await service.storage.from(MAP_MEDIA_BUCKET).download(path)
    if (error || !blob) throw new Error(error?.message ?? "voice note missing")

    const form = new FormData()
    form.append("file", new File([blob], `voice.${extensionFor(path)}`, { type: blob.type || "audio/webm" }))
    form.append("model", process.env.OPENAI_TRANSCRIBE_MODEL || "gpt-4o-transcribe")
    form.append("language", "ar")
    form.append("prompt", TRANSCRIBE_PROMPT)
    form.append("response_format", "json")

    const res = await fetch("https://api.openai.com/v1/audio/transcriptions", {
      method: "POST",
      headers: { Authorization: `Bearer ${key}` },
      body: form,
      signal: AbortSignal.timeout(50_000),
    })
    if (!res.ok) throw new Error(`transcription ${res.status}: ${(await res.text()).slice(0, 200)}`)
    const { text } = (await res.json()) as { text?: string }
    const transcript = (text ?? "").trim()

    const { error: saveError } = await service.rpc("map_set_transcript", {
      p_id: buildingId,
      p_transcript: transcript,
      p_fields: extractFields(transcript),
      p_status: "done",
    })
    if (saveError) throw new Error(saveError.message)
    return "done"
  } catch (error) {
    console.error("[map:transcribe]", (error as Error).message)
    await setStatus("failed")
    return "failed"
  }
}

/** Short-lived signed URLs for a pin's stored media, under the CALLER's session. */
export const signMapMedia = async (supabase: SupabaseClient, paths: string[]): Promise<Record<string, string>> => {
  const unique = [...new Set(paths.filter(Boolean))]
  if (unique.length === 0) return {}
  const { data } = await supabase.storage.from(MAP_MEDIA_BUCKET).createSignedUrls(unique, 60 * 30)
  const out: Record<string, string> = {}
  data?.forEach((row, i) => {
    if (row.signedUrl && !row.error) out[unique[i]] = row.signedUrl
  })
  return out
}
