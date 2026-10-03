import { privacyAr } from "./privacy.ar"
import { privacyEn } from "./privacy.en"
import { refundAr } from "./refund.ar"
import { refundEn } from "./refund.en"
import { termsAr } from "./terms.ar"
import { termsEn } from "./terms.en"
import type { LegalDoc } from "./types"

const DOCS: Record<LegalDoc["slug"], { en: LegalDoc; ar: LegalDoc }> = {
  privacy: { en: privacyEn, ar: privacyAr },
  terms: { en: termsEn, ar: termsAr },
  "refund-policy": { en: refundEn, ar: refundAr },
}

if (process.env.NODE_ENV !== "production") {
  for (const [slug, docs] of Object.entries(DOCS)) {
    const en = docs.en.sections.map((section) => section.id).join(", ")
    const ar = docs.ar.sections.map((section) => section.id).join(", ")
    if (en !== ar) {
      console.error(
        `[legal] Section ids diverge between locales for "${slug}".\n  en: [${en}]\n  ar: [${ar}]`
      )
    }
  }
}

export function getLegalDoc(slug: LegalDoc["slug"], locale: string): LegalDoc {
  return DOCS[slug][locale === "ar" ? "ar" : "en"]
}
