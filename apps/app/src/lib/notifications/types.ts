/**
 * The notification vocabulary (§8.13). These string values are the `type` column
 * on public.notifications and the keys of a user's notification_email_prefs jsonb,
 * so they are the one contract the migration, the digest and the settings UI all
 * agree on. Adding a trigger means adding a value here and a row in the sweep.
 */
export const NOTIFICATION_TYPES = [
  "cheque_due",
  "cheque_bounced",
  "contract_expiring",
  "unit_vacant",
  "maintenance_raised",
  "payment_received",
  "cr_expiring",
  "licence_expiring",
  "permit_expiring",
  // 0061: a visitor asked about a listing on the office's public site.
  "listing_enquiry",
  // 0062: a developer moved a unit on their availability grid.
  "availability_changed",
  // 0064: the owner's active units fell into a dearer bracket; the next 1st's
  // count will raise the per-unit rate.
  "billing_rate_rise",
  // 0066: the ramp-up offer ends within 30 / 14 / 3 days.
  "billing_ramp_ending",
] as const

export type NotificationType = (typeof NOTIFICATION_TYPES)[number]

/** Per-user email switches, keyed by type. A missing key reads as "on" (opt-out). */
export type EmailPrefs = Partial<Record<NotificationType, boolean>>

/**
 * Every trigger is emailed unless the user has explicitly turned it off, so an
 * absent key (the default '{}') means "send". The digest and the settings toggles
 * both read the switch through this one function.
 */
export const emailEnabled = (prefs: EmailPrefs | null | undefined, type: string): boolean =>
  (prefs?.[type as NotificationType] ?? true) === true

/** A notification row as the centre and the digest read it (the client-safe columns). */
export type NotificationRow = {
  id: string
  type: string
  title_en: string
  title_ar: string
  body_en: string | null
  body_ar: string | null
  entity_type: string | null
  entity_id: string | null
  read_at: string | null
  created_at: string
}

/**
 * Where a notification clicks through to. Kept beside the vocabulary so the
 * centre and any future surface route the same way. Unknown types fall back to
 * the dashboard rather than a dead link.
 */
export const entityHref = (entityType: string | null, entityId: string | null): string => {
  if (!entityId) return "/"
  switch (entityType) {
    case "cheque":
      return `/cheques/${entityId}`
    case "contract":
      return `/contracts/${entityId}`
    case "unit":
      return `/units/${entityId}`
    case "maintenance":
      return `/maintenance/${entityId}`
    case "payment":
      return `/payments/${entityId}`
    case "tenant":
      return `/tenants/${entityId}`
    case "buyer":
      return `/buyers/${entityId}`
    // 0064: Lucent's billing of the office — the owner's Subscription tab
    case "organization":
      return "/settings/subscription"
    default:
      return "/"
  }
}
