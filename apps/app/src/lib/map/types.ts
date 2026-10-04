/**
 * THE OMAN BUILDINGS MAP (0067) — the vocabulary the database, the API and the
 * screens share. Pure constants and types: imported by the client map, the
 * route handlers and the review pages alike, so nothing here may touch the
 * server or the DOM.
 */

/** The pipeline, in the order a pin travels it (founder brief §2). */
export const MAP_STATUSES = [
  "no_contact_info",
  "not_contacted",
  "contacted_no_answer",
  "contacted_interested",
  "meeting_booked",
  "client",
  "contacted_refused",
  "not_relevant",
] as const
export type MapStatus = (typeof MAP_STATUSES)[number]

/**
 * One colour per status, the founder's palette. Heather (no number yet —
 * research work) and Dusty (a number, not yet called — call-list work) are the
 * two the map is mostly made of, so they are the two most distinct of the
 * quiet colours; the warm ones are reserved for pins a person has touched.
 */
export const STATUS_COLORS: Record<MapStatus, string> = {
  no_contact_info: "#7E6E86", // Heather
  not_contacted: "#7A8B99", // Dusty
  contacted_no_answer: "#B0904F", // Amber
  contacted_refused: "#A5675C", // Rust
  contacted_interested: "#C8D9E6", // Sky
  meeting_booked: "#2F3B47", // Slate
  client: "#5F8471", // Sage
  not_relevant: "rgba(54, 54, 54, 0.3)", // Charcoal at 30%
}

/** The statuses a person sets after a call (the outcome chips). */
export const CALL_OUTCOMES = ["contacted_no_answer", "contacted_interested", "meeting_booked", "contacted_refused"] as const

export const MAP_QUALITIES = ["hot", "warm", "cold", "unqualified"] as const
export type MapQuality = (typeof MAP_QUALITIES)[number]

export const BUILDING_KINDS = [
  "residential",
  "commercial",
  "mixed",
  "villa_compound",
  "office_building",
  "standalone_shops",
  "under_construction",
  "unknown",
] as const
export type BuildingKind = (typeof BUILDING_KINDS)[number]

/** The four kinds quick capture offers as big icons (brief §3). */
export const QUICK_KINDS = ["residential", "commercial", "mixed", "villa_compound"] as const

export const OFFERS = ["rent", "sale", "both", "unknown"] as const
export type Offers = (typeof OFFERS)[number]

export const CONTACT_ROLES = ["owner", "office", "caretaker", "unknown"] as const
/** A contact on a pin (0070) has a wider set of roles than the sign's single contact. */
export const PERSON_ROLES = ["owner", "office", "agent", "caretaker", "manager", "other", "unknown"] as const
export type PersonRole = (typeof PERSON_ROLES)[number]

export type MapContact = {
  id: string
  name: string | null
  role: PersonRole
  phone: string | null
  phone_2: string | null
  email: string | null
  notes: string | null
}

export const isEmail = (value: string): boolean => /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(value)
export const BUSINESS_TYPES = ["rental", "sales", "both", "unknown"] as const

export const VISIT_KINDS = ["drive_by", "call", "whatsapp", "walk_in", "meeting", "note", "status"] as const
export type VisitKind = (typeof VISIT_KINDS)[number]
export const VISIT_OUTCOMES = ["positive", "neutral", "negative", "no_answer", "closed"] as const

export type CaptureMethod = "voice" | "quick" | "manual" | "import" | "photo"

/** GPS worse than this is flagged and sent to review (brief §1). */
export const POOR_ACCURACY_M = 50
/** Within this, a new pin is ASKED about, never refused (brief §3). */
export const DUPLICATE_RADIUS_M = 25
/** The longest voice note (brief §3). */
export const VOICE_MAX_SECONDS = 30
/**
 * The zoom (256-pixel tiles, Google's numbering) from which the map draws
 * pins rather than clusters. MapLibre numbers its zoom on 512-pixel tiles, one
 * lower for the same scale; the provider converts.
 */
export const PIN_ZOOM = 15

export type MapFilters = {
  status?: MapStatus[]
  quality?: MapQuality[]
  offers?: Offers[]
  kind?: BuildingKind[]
  governorate?: string
  wilayat?: string
  area?: string
  has_shops?: boolean
  has_phone?: boolean
  units_min?: number
  units_max?: number
  needs_review?: boolean
  overdue?: boolean
  offices?: boolean
}

/** A building or office pin, as the viewport hands it back. */
export type PinItem = {
  t: "b" | "o"
  id: string
  lat: number
  lng: number
  s: MapStatus
  k?: BuildingKind | null
  n?: string | null
  sp?: boolean | null
  ph?: boolean
  u?: number | null
  r?: boolean
}

/** A cluster below PIN_ZOOM: a count, a centroid and the status mix. */
export type ClusterItem = {
  t: "c"
  lat: number
  lng: number
  count: number
  phone: number
  offices: number
  units: number
  st: Partial<Record<MapStatus, number>>
}

export type ViewportItem = PinItem | ClusterItem

export type ViewportResponse = {
  mode: "pins" | "clusters"
  items: ViewportItem[]
  truncated?: boolean
}

export type Bounds = { west: number; south: number; east: number; north: number }

export type NearbyPin = { t: "b" | "o"; id: string; name: string | null; status: MapStatus; distance_m: number }

export type CaptureResult = { id: string; created: boolean; nearby: NearbyPin[] }

export type BuildingRow = {
  id: string
  lat: number
  lng: number
  gps_accuracy_m: number | null
  governorate: string | null
  wilayat: string | null
  area: string | null
  address_note: string | null
  name: string | null
  kind: BuildingKind
  offers: Offers
  has_apartments: boolean | null
  has_shops: boolean | null
  has_offices: boolean | null
  units_estimate: number | null
  shops_estimate: number | null
  floors: number | null
  sign_present: boolean | null
  sign_phone: string | null
  sign_phone_2: string | null
  sign_text: string | null
  contact_name: string | null
  contact_role: (typeof CONTACT_ROLES)[number] | null
  managed_by_office_id: string | null
  company_name: string | null
  cr_number: string | null
  status: MapStatus
  quality: MapQuality | null
  prospect_id: string | null
  next_action: string | null
  next_action_date: string | null
  notes: string | null
  capture_method: CaptureMethod
  voice_note_path: string | null
  voice_transcript: string | null
  transcript_status: "none" | "pending" | "done" | "failed" | "unavailable"
  photos: string[]
  needs_review: boolean
  created_at: string
  updated_at: string
}

export type OfficeRow = {
  id: string
  lat: number
  lng: number
  gps_accuracy_m: number | null
  name: string | null
  phone: string | null
  phone_2: string | null
  contact_name: string | null
  governorate: string | null
  wilayat: string | null
  area: string | null
  address_note: string | null
  business_type: (typeof BUSINESS_TYPES)[number]
  buildings_claimed: number | null
  status: MapStatus
  quality: MapQuality | null
  prospect_id: string | null
  next_action: string | null
  next_action_date: string | null
  notes: string | null
  photos: string[]
  created_at: string
  updated_at: string
}

export type VisitRow = {
  id: string
  kind: VisitKind
  occurred_at: string
  outcome: (typeof VISIT_OUTCOMES)[number] | null
  note: string | null
}

export type SamePhonePin = {
  /** a building or, since 0070, an office whose number is on this pin */
  t?: "b" | "o"
  id: string
  name: string | null
  status: MapStatus
  area: string | null
  units: number | null
  lat: number
  lng: number
}

export type MapDetail =
  | {
      kind: "building"
      row: BuildingRow
      office: { id: string; name: string | null; phone: string | null } | null
      visits: VisitRow[]
      same_phone: SamePhonePin[]
      contacts: MapContact[]
      /** Signed URLs for the row's stored media, keyed by path. */
      media: Record<string, string>
    }
  | {
      kind: "office"
      row: OfficeRow
      office: null
      visits: VisitRow[]
      same_phone: SamePhonePin[]
      contacts: MapContact[]
      media: Record<string, string>
    }

export type PlaceRow = { governorate: string | null; wilayat: string | null; area: string | null; pins: number }

/** The bucket 0067 creates. Private: every read is a short-lived signed URL. */
export const MAP_MEDIA_BUCKET = "map-media"

/** Statuses as a lookup, for validating anything that arrives from outside. */
export const isMapStatus = (value: unknown): value is MapStatus =>
  typeof value === "string" && (MAP_STATUSES as readonly string[]).includes(value)
