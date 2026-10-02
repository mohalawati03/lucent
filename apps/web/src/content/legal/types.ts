export type LegalBlock =
  | { type: "p"; text: string }
  | { type: "list"; items: string[] }
  | { type: "note"; text: string }

export interface LegalSection {
  id: string
  heading: string
  blocks: LegalBlock[]
}

/**
 * The six policy pages (the Oct 2026 spec §8), each at /legal/<slug>. Text may
 * carry `[words](/path)` for a link to another page of the site, and bare
 * https:// addresses, which render as links.
 */
export const LEGAL_SLUGS = ["terms", "privacy", "refunds", "sla", "acceptable-use", "dpa"] as const
export type LegalSlug = (typeof LEGAL_SLUGS)[number]

export interface LegalDoc {
  slug: LegalSlug
  title: string
  /** ISO date this version was published */
  updated: string
  /** shown beside the date: "2.0" */
  version: string
  intro: string
  sections: LegalSection[]
}
