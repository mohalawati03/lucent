import { Building2, type LucideIcon } from "lucide-react"

/**
 * The product catalog. Lucent is a single product — property & rental
 * management — so this holds one entry. Its name/blurb live in the
 * `products` messages namespace under the same key.
 */
export type ProductKey = "property"

export type ProductStatus = "inDevelopment" | "planned"

export const PRODUCTS: {
  key: ProductKey
  icon: LucideIcon
  status: ProductStatus
}[] = [{ key: "property", icon: Building2, status: "inDevelopment" }]

/**
 * Valid values for the lead form's system-of-interest select.
 *
 * FROZEN as a literal on purpose: these are DB-facing values
 * (`leads.system_interest` via the lead schema enum) and stored rows exist
 * against the retired vertical keys, so they must stay valid even though the
 * site no longer offers them. Never derive this list from PRODUCTS, and never
 * rename a key.
 */
export const SYSTEM_INTEREST_KEYS = [
  "property",
  "school",
  "daycare",
  "gym",
  "furniture",
  "dental",
  "training",
  "retail",
  "other",
] as const

export type SystemInterest = (typeof SYSTEM_INTEREST_KEYS)[number]
