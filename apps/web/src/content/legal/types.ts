export type LegalBlock =
  | { type: "p"; text: string }
  | { type: "list"; items: string[] }
  | { type: "note"; text: string }

export interface LegalSection {
  id: string
  heading: string
  blocks: LegalBlock[]
}

export interface LegalDoc {
  slug: "privacy" | "terms" | "refund-policy"
  title: string
  updated: string
  intro: string
  sections: LegalSection[]
}
