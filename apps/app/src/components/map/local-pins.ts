"use client"

import {
  isMapStatus,
  PERSON_ROLES,
  type BuildingRow,
  type MapContact,
  type MapDetail,
  type MapStatus,
  type OfficeRow,
  type PersonRole,
  type PinItem,
  type ViewportItem,
  type VisitRow,
} from "@/lib/map/types"

import type { OutboxEntry } from "./outbox"

/**
 * WHAT THE PHONE KNOWS BEFORE THE SERVER DOES. A pin captured without signal,
 * and every edit made to any pin since, wait in the outbox; this reads them
 * back as the pin they will become. So a pin still on the phone opens, takes
 * edits, contacts and photos like any other, and the map draws a moved or
 * deleted pin as it now is.
 *
 * Edits to a pin that has not arrived are never folded into its queued
 * capture: the capture may be on its way at that very moment, and the server
 * writes a capture once and ignores a resend. They queue behind it instead,
 * and the outbox sends strictly in order, so the pin always exists first.
 */

type Body = Record<string, unknown>

const str = (v: unknown): string | null => (typeof v === "string" && v.trim() !== "" ? v.trim() : null)
const num = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) ? v : null)
const bool = (v: unknown): boolean | null => (typeof v === "boolean" ? v : null)

/** The pin an entry is about. A contact's removal names the contact, not its pin. */
export const entryPinId = (e: OutboxEntry): string | null => {
  const b = e.body
  const p = (b.payload ?? {}) as Body
  switch (e.op) {
    case "capture":
      return str(p.id)
    case "visit":
      return str(p.building_id) ?? str(p.office_id)
    case "contact":
      return str(b.building_id) ?? str(b.office_id)
    case "update":
    case "media":
    case "delete":
    case "convert":
      return str(b.id)
    default:
      return null
  }
}

const toContact = (raw: unknown): MapContact | null => {
  if (!raw || typeof raw !== "object") return null
  const c = raw as Body
  const id = str(c.id)
  if (!id) return null
  const role = str(c.role)
  return {
    id,
    name: str(c.name),
    role: role && (PERSON_ROLES as readonly string[]).includes(role) ? (role as PersonRole) : "unknown",
    phone: str(c.phone),
    phone_2: str(c.phone_2),
    email: str(c.email),
    notes: str(c.notes),
  }
}

const reachable = (row: Body, contacts: MapContact[]) =>
  Boolean(str(row.sign_phone) ?? str(row.sign_phone_2) ?? str(row.phone) ?? str(row.phone_2)) ||
  contacts.some((c) => c.phone || c.phone_2 || c.email)

/** The queued capture of a pin still on the phone, if it is one. */
export const queuedCapture = (entries: OutboxEntry[], id: string): OutboxEntry | null =>
  entries.find((e) => e.op === "capture" && !e.failed && entryPinId(e) === id) ?? null

/** The pins still on the phone, where they now stand. */
export const pendingPins = (entries: OutboxEntry[]): PinItem[] => {
  const pins = new Map<string, PinItem>()
  for (const e of entries) {
    if (e.failed) continue
    const id = entryPinId(e)
    if (!id) continue
    if (e.op === "capture") {
      const p = (e.body.payload ?? {}) as Body
      const contacts = Array.isArray(p.contacts) ? p.contacts.map(toContact).filter((c): c is MapContact => c !== null) : []
      pins.set(id, {
        t: e.body.kind === "office" ? "o" : "b",
        id,
        lat: Number(p.lat),
        lng: Number(p.lng),
        s: reachable(p, contacts) ? "not_contacted" : "no_contact_info",
      })
      continue
    }
    const pin = pins.get(id)
    if (!pin) continue
    if (e.op === "delete") pins.delete(id)
    else if (e.op === "update") {
      const patch = (e.body.patch ?? {}) as Body
      const lat = num(patch.lat)
      const lng = num(patch.lng)
      if (lat !== null && lng !== null) pins.set(id, { ...pin, lat, lng })
    }
  }
  return [...pins.values()]
}

/** The server's pins, with the moves, status changes and deletions still queued. */
export const withQueuedItems = (items: ViewportItem[], entries: OutboxEntry[]): ViewportItem[] => {
  const patches = new Map<string, Body>()
  const gone = new Set<string>()
  for (const e of entries) {
    if (e.failed) continue
    const id = str(e.body.id)
    if (!id) continue
    if (e.op === "update") patches.set(id, { ...patches.get(id), ...((e.body.patch ?? {}) as Body) })
    else if (e.op === "delete") gone.add(id)
  }
  if (patches.size === 0 && gone.size === 0) return items
  const out: ViewportItem[] = []
  for (const it of items) {
    if (it.t === "c") {
      out.push(it)
      continue
    }
    if (gone.has(it.id)) continue
    const p = patches.get(it.id)
    if (!p) {
      out.push(it)
      continue
    }
    const lat = num(p.lat)
    const lng = num(p.lng)
    out.push({
      ...it,
      ...(lat !== null && lng !== null ? { lat, lng } : {}),
      s: isMapStatus(p.status) ? p.status : it.s,
      ...("name" in p ? { n: str(p.name) } : {}),
    })
  }
  return out
}

/** A pin still on the phone, as the detail sheet shows a pin. */
export const localDetail = (capture: OutboxEntry): MapDetail => {
  const p = (capture.body.payload ?? {}) as Body
  const id = String(p.id)
  const at = str(p.captured_at) ?? new Date(capture.createdAt).toISOString()
  const contacts = Array.isArray(p.contacts) ? p.contacts.map(toContact).filter((c): c is MapContact => c !== null) : []
  const status: MapStatus = reachable(p, contacts) ? "not_contacted" : "no_contact_info"
  const common = {
    id,
    lat: Number(p.lat),
    lng: Number(p.lng),
    gps_accuracy_m: num(p.gps_accuracy_m),
    governorate: null,
    wilayat: null,
    area: null,
    address_note: str(p.address_note),
    name: str(p.name),
    status,
    quality: null,
    prospect_id: null,
    next_action: null,
    next_action_date: null,
    notes: str(p.notes),
    photos: [],
    created_at: at,
    updated_at: at,
  }
  // the server writes the same line when the pin arrives
  const pinned: VisitRow = { id: `pinned-${id}`, kind: "drive_by", occurred_at: at, outcome: null, note: "pinned" }
  if (capture.body.kind === "office") {
    const row: OfficeRow = {
      ...common,
      phone: str(p.phone),
      phone_2: str(p.phone_2),
      contact_name: str(p.contact_name),
      business_type: (str(p.business_type) ?? "unknown") as OfficeRow["business_type"],
      buildings_claimed: num(p.buildings_claimed),
    }
    return { kind: "office", row, office: null, visits: [pinned], same_phone: [], contacts, media: {} }
  }
  const row: BuildingRow = {
    ...common,
    kind: (str(p.kind) ?? "unknown") as BuildingRow["kind"],
    offers: (str(p.offers) ?? "unknown") as BuildingRow["offers"],
    has_apartments: bool(p.has_apartments),
    has_shops: bool(p.has_shops),
    has_offices: bool(p.has_offices),
    units_estimate: num(p.units_estimate),
    shops_estimate: num(p.shops_estimate),
    floors: num(p.floors),
    sign_present: bool(p.sign_present),
    sign_phone: str(p.sign_phone),
    sign_phone_2: str(p.sign_phone_2),
    sign_text: str(p.sign_text),
    contact_name: str(p.contact_name),
    contact_role: (str(p.contact_role) ?? null) as BuildingRow["contact_role"],
    managed_by_office_id: null,
    company_name: str(p.company_name),
    cr_number: str(p.cr_number),
    capture_method: (str(p.capture_method) ?? "quick") as BuildingRow["capture_method"],
    voice_note_path: null,
    voice_transcript: null,
    transcript_status: "none",
    needs_review: p.needs_review === true,
  }
  return { kind: "building", row, office: null, visits: [pinned], same_phone: [], contacts, media: {} }
}

// ── the photos and voice notes still on the phone, shown from the phone ──

const blobUrls = new Map<string, string>()

/** A short-lived address for a queued photo or voice note (kept while it waits). */
export const queuedMediaUrl = (e: OutboxEntry): string | null => {
  if (e.op !== "media" || !e.blob) return null
  let url = blobUrls.get(e.key)
  if (!url) {
    url = URL.createObjectURL(e.blob)
    blobUrls.set(e.key, url)
  }
  return url
}

/**
 * Let go of the addresses whose media has been sent — a minute later, so the
 * sheet can still show the photo while it reads the server's copy.
 */
export const releaseSentMedia = (entries: OutboxEntry[]) => {
  const live = new Set(entries.map((e) => e.key))
  for (const [key, url] of blobUrls) {
    if (live.has(key)) continue
    blobUrls.delete(key)
    setTimeout(() => URL.revokeObjectURL(url), 60_000)
  }
}

/**
 * The sheet's pin with everything still queued for it laid over: edits,
 * contacts added or removed, calls and notes, photos and the voice note.
 */
export const withQueued = (detail: MapDetail, entries: OutboxEntry[]): MapDetail => {
  const id = detail.row.id
  let row: Body = { ...detail.row }
  let contacts = [...detail.contacts]
  const visits = [...detail.visits]
  const photos = [...detail.row.photos]
  const media = { ...detail.media }
  let statusSet = false

  for (const e of entries) {
    if (e.failed) continue
    if (e.op === "contact-delete") {
      contacts = contacts.filter((c) => c.id !== e.body.id)
      continue
    }
    if (entryPinId(e) !== id) continue
    if (e.op === "update") {
      const patch = (e.body.patch ?? {}) as Body
      row = { ...row, ...patch }
      if ("status" in patch) statusSet = true
    } else if (e.op === "contact") {
      const c = toContact(e.body)
      if (c) contacts = contacts.some((x) => x.id === c.id) ? contacts.map((x) => (x.id === c.id ? c : x)) : [...contacts, c]
    } else if (e.op === "visit") {
      const p = (e.body.payload ?? {}) as Body
      const vid = str(p.id)
      if (vid && !visits.some((v) => v.id === vid)) {
        visits.unshift({
          id: vid,
          kind: (str(p.kind) ?? "note") as VisitRow["kind"],
          occurred_at: str(p.occurred_at) ?? new Date(e.createdAt).toISOString(),
          outcome: (str(p.outcome) ?? null) as VisitRow["outcome"],
          note: str(p.note),
        })
      }
    } else if (e.op === "media") {
      const url = queuedMediaUrl(e)
      if (!url) continue
      const key = `local:${String(e.body.mediaId)}`
      media[key] = url
      if (e.body.kind === "voice") {
        if (!row.voice_note_path) row = { ...row, voice_note_path: key }
      } else if (!photos.includes(key)) photos.push(key)
    }
  }

  // the database moves a pin that gains a number to the call list; mirror it
  if (!statusSet && row.status === "no_contact_info" && reachable(row, contacts)) row = { ...row, status: "not_contacted" }

  return { ...detail, row: { ...row, photos }, contacts, visits, media } as MapDetail
}

/** Every queued entry that belongs to a pin, its contacts' removals included. */
export const entriesOfPin = (entries: OutboxEntry[], id: string): OutboxEntry[] => {
  const contactIds = new Set<string>()
  for (const e of entries) {
    if (e.op === "contact" && entryPinId(e) === id && typeof e.body.id === "string") contactIds.add(e.body.id)
    if (e.op === "capture" && entryPinId(e) === id) {
      const p = (e.body.payload ?? {}) as Body
      if (Array.isArray(p.contacts)) for (const c of p.contacts) if (c && typeof (c as Body).id === "string") contactIds.add(String((c as Body).id))
    }
  }
  return entries.filter((e) => entryPinId(e) === id || (e.op === "contact-delete" && contactIds.has(String(e.body.id))))
}
