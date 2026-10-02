/**
 * The sales module's small vocabularies (0059–0062), shared by the forms, the
 * server actions and the pages. Each list mirrors a CHECK in the migrations;
 * keep the two the same.
 */

export const BUYER_SOURCES = ["office", "walk_in", "phone", "whatsapp", "website", "referral", "instagram"] as const
export const BUYER_STATUSES = ["active", "won", "lost"] as const
export const ACTIVITY_KINDS = ["call", "viewing", "note", "offer", "outcome"] as const
export const OUTCOMES = ["interested", "not_interested", "follow_up", "offer_made", "bought"] as const
export const AVAILABILITY = ["available", "reserved", "sold"] as const
export const LISTING_STATUSES = ["for_sale", "under_offer", "sold", "withdrawn"] as const

/** The kinds a property for sale may be (units' types without the income sources). */
export const SALE_TYPES = ["apartment", "villa", "land", "shop", "office", "building", "farm", "warehouse", "room"] as const

export type Availability = (typeof AVAILABILITY)[number]
