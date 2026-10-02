/**
 * The office documents surface (§8, §15): allowlists shared by the server
 * actions and the card UI, mirroring the enums in 0003 and the reach of the
 * portal visibility helpers in 0006 exactly — never wider.
 */

/** The entities whose detail pages carry an upload surface today. */
export const UPLOAD_ENTITY_TYPES = ["tenant", "unit", "building"] as const
export type UploadEntityType = (typeof UPLOAD_ENTITY_TYPES)[number]

/** public.document_category (0003). */
export const DOCUMENT_CATEGORIES = [
  "contract",
  "id_copy",
  "cheque_image",
  "receipt",
  "invoice",
  "photo",
  // 0058: a plot's kroki (the municipality sketch) and its title deed, the two
  // papers every sale asks for.
  "kroki",
  "title_deed",
  "other",
] as const
export type DocumentCategory = (typeof DOCUMENT_CATEGORIES)[number]

/**
 * Which portal can ever REACH a document on a given entity, straight from
 * app.document_visible_to_tenant / app.document_visible_to_owner (0006). A
 * visibility toggle for an audience the entity cannot reach would set a flag
 * the portals never resolve — honest UI offers only the switches that do
 * something.
 */
export const TENANT_REACHABLE_ENTITY_TYPES: ReadonlySet<string> = new Set([
  "tenant",
  "contract",
  "unit",
  "building",
  "cheque",
  "payment",
  "maintenance",
])

export const OWNER_REACHABLE_ENTITY_TYPES: ReadonlySet<string> = new Set([
  "owner",
  "building",
  "unit",
  "expense",
  "contract",
  "maintenance",
])

/** The detail page a mutation must revalidate, per upload surface. */
export const detailPath = (entityType: UploadEntityType, entityId: string): string =>
  entityType === "tenant"
    ? `/tenants/${entityId}`
    : entityType === "unit"
      ? `/units/${entityId}`
      : `/buildings/${entityId}`

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export const isUuid = (value: string): boolean => UUID_RE.test(value)

/** The one row shape the card renders, serialised by the server pages. */
export type DocumentItem = {
  id: string
  /** The row's own entity_type — a unit page also lists its contracts' files. */
  entityType: string
  fileName: string
  fileSize: number | null
  mimeType: string | null
  category: string
  uploadedAtLabel: string
  uploader: string | null
  /**
   * The uploader's picture, from the SAME `uploaded_by(...)` join that already
   * resolves their name under the caller's own session — one more column on a
   * row the reader could already see, never a new join (§2 RLS honesty). Null
   * when they have not set a photo; the avatar falls back to their initials.
   */
  uploaderAvatarUrl: string | null
  visibleToTenant: boolean
  visibleToOwner: boolean
}
